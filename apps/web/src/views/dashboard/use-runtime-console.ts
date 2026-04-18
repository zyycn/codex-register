// @env browser
import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  createDashboardStream,
  getDashboardSnapshot,
  isActiveJobStatus,
  startTakeover,
  startRuntime,
  stopRuntime,
} from "@/api/dashboard";
import { isAbortError } from "@/lib/request";
import type {
  RuntimeJob,
  RuntimeLogEntry,
  RuntimeLogFilter,
  RuntimeNotice,
  RuntimeRun,
  RuntimeStats,
} from "./types";

export function useRuntimeConsole() {
  const configNotice = ref<RuntimeNotice | null>(null);
  const batchCount = ref(1);
  const workerConcurrency = ref(1);
  const lastWorkerConcurrency = ref(1);
  const workerIntervalSec = ref(0);
  const updatingWorker = ref(false);
  const jobs = ref<RuntimeJob[]>([]);
  const runs = ref<RuntimeRun[]>([]);
  const runStats = ref<RuntimeStats>({
    total: 0,
    completed: 0,
    failed: 0,
    running: 0,
  });
  const liveLogs = ref<RuntimeLogEntry[]>([]);
  const logFilter = ref<RuntimeLogFilter>("all");
  const pendingRunAction = ref<"start" | "stop" | null>(null);
  const previewOpen = ref(false);
  const activePreview = ref<RuntimeRun | null>(null);
  const takeoverPending = ref(false);

  let configNoticeTimer: ReturnType<typeof setTimeout> | null = null;
  let dashboardStream: EventSource | null = null;
  let takeoverStartPromise: Promise<boolean> | null = null;

  const activeRuns = computed<RuntimeRun[]>(() =>
    runs.value
      .filter(run => String(run?.status || "") === "running")
      .sort((a, b) => runtimeRunSortKey(b).localeCompare(runtimeRunSortKey(a))),
  );

  const activeRuntimeCount = computed<number>(() => {
    const activeJobsCount = jobs.value.filter(job => isActiveJobStatus(String(job?.status || ""))).length;
    return Math.max(activeRuns.value.length, activeJobsCount);
  });

  const browserStatus = computed<string>(() => {
    if (pendingRunAction.value === "start")
      return "启动中";
    if (pendingRunAction.value === "stop")
      return "停止中";
    if (activeRuns.value.length > 0)
      return "运行中";
    if (jobs.value.some(job => job.status === "starting"))
      return "启动中";
    if (workerConcurrency.value === 0)
      return "已暂停";
    return "空闲";
  });

  const hasControllableJobs = computed<boolean>(() =>
    activeRuntimeCount.value > 0 || jobs.value.some(job => isActiveJobStatus(String(job?.status || ""))),
  );

  const runActionPending = computed<boolean>(() => pendingRunAction.value !== null);
  const successCount = computed<number>(() => runStats.value.completed);
  const latestRun = computed<RuntimeRun | null>(() =>
    runs.value
      .slice()
      .sort((a, b) => runtimeRunFinishedKey(b).localeCompare(runtimeRunFinishedKey(a)))[0] || null,
  );

  const previews = computed<RuntimeRun[]>(() =>
    activeRuns.value
      .filter(run => isPreviewEligible(run))
      .sort((a, b) => runtimeRunSortKey(b).localeCompare(runtimeRunSortKey(a)))
      .slice(0, 4),
  );

  const logs = computed<RuntimeLogEntry[]>(() => {
    const filtered = liveLogs.value.filter((entry) => {
      if (logFilter.value === "all")
        return true;
      return entry?.level === logFilter.value;
    });
    return filtered.slice(-100).reverse();
  });

  function hideConfigNotice(): void {
    configNotice.value = null;
    if (configNoticeTimer) {
      clearTimeout(configNoticeTimer);
      configNoticeTimer = null;
    }
  }

  function showConfigNotice(
    variant: RuntimeNotice["variant"],
    title: string,
    message: string,
  ): void {
    hideConfigNotice();
    configNotice.value = { variant, title, message };
    configNoticeTimer = setTimeout(() => {
      configNotice.value = null;
      configNoticeTimer = null;
    }, 3800);
  }

  async function startRun(): Promise<void> {
    if (runActionPending.value)
      return;
    pendingRunAction.value = "start";
    updatingWorker.value = true;
    try {
      const count = Math.max(1, Math.round(Number(batchCount.value || 1)));
      const nextConcurrency = Math.max(1, Math.round(Number(workerConcurrency.value || lastWorkerConcurrency.value || 1)));
      const result = await startRuntime({
        count,
        concurrency: nextConcurrency,
        intervalMs: Math.max(0, Math.round(Number(workerIntervalSec.value || 0) * 1000)),
      });
      workerConcurrency.value = Number(result?.worker?.concurrency ?? nextConcurrency) || nextConcurrency;
      lastWorkerConcurrency.value = workerConcurrency.value;
      const intervalMs = Number(result?.worker?.intervalMs ?? 0) || 0;
      workerIntervalSec.value = intervalMs > 0 ? Math.round(intervalMs / 1000) : 0;
      await loadRuntimeSnapshot();
      if (!result?.reachedActive)
        showConfigNotice("warning", "启动确认超时", "后端已提交启动，但还没确认进入运行态，请检查 worker 或稍后刷新。");
    }
    catch {
      await loadRuntimeSnapshot();
      showConfigNotice("error", "启动失败", "任务或 worker 未能成功启动，界面已重新同步。");
    }
    finally {
      pendingRunAction.value = null;
      updatingWorker.value = false;
    }
  }

  async function stopWorker(): Promise<void> {
    if (runActionPending.value)
      return;
    pendingRunAction.value = "stop";
    updatingWorker.value = true;
    try {
      liveLogs.value = [];
      const result = await stopRuntime();
      if (workerConcurrency.value > 0)
        lastWorkerConcurrency.value = workerConcurrency.value;
      workerConcurrency.value = Number(result?.worker?.concurrency ?? 0) || 0;
      const intervalMs = Number(result?.worker?.intervalMs ?? 0) || 0;
      workerIntervalSec.value = intervalMs > 0 ? Math.round(intervalMs / 1000) : 0;
      await loadRuntimeSnapshot();
      if (!result?.reachedIdle)
        showConfigNotice("warning", "停止确认超时", "后端已发送停止指令，但仍检测到活跃任务，请稍后再看。");
    }
    catch {
      await loadRuntimeSnapshot();
      showConfigNotice("error", "停止失败", "停止指令未完整生效，界面已重新同步。");
    }
    finally {
      pendingRunAction.value = null;
      updatingWorker.value = false;
    }
  }

  function applySnapshot(snapshot: {
    worker?: { concurrency?: number; intervalMs?: number };
    jobs?: RuntimeJob[];
    runs?: RuntimeRun[];
    stats?: RuntimeStats;
    logs?: RuntimeLogEntry[];
  }): void {
    if (snapshot.worker) {
      workerConcurrency.value = Number(snapshot.worker.concurrency ?? workerConcurrency.value) || workerConcurrency.value;
      if (workerConcurrency.value > 0) {
        lastWorkerConcurrency.value = workerConcurrency.value;
      }
      const intervalMs = Number(snapshot.worker.intervalMs ?? 0) || 0;
      workerIntervalSec.value = intervalMs > 0 ? Math.round(intervalMs / 1000) : 0;
    }

    jobs.value = Array.isArray(snapshot.jobs) ? snapshot.jobs : [];
    runs.value = Array.isArray(snapshot.runs) ? snapshot.runs : [];
    runStats.value = snapshot.stats || runStats.value;
    liveLogs.value = Array.isArray(snapshot.logs) ? snapshot.logs : [];
  }

  async function loadRuntimeSnapshot(): Promise<void> {
    try {
      const snapshot = await getDashboardSnapshot();
      applySnapshot(snapshot);
    }
    catch (error) {
      if (!isAbortError(error))
        showConfigNotice("warning", "运行态同步失败", "控制台暂未拿到最新状态，已保留上次结果。");
    }
  }

  function connectDashboardStream(): void {
    dashboardStream?.close();
    const stream = createDashboardStream();
    dashboardStream = stream;

    stream.addEventListener("snapshot", (event) => {
      const message = event as MessageEvent<string>;
      try {
        applySnapshot(JSON.parse(String(message.data || "{}")));
      }
      catch {
        // Ignore malformed stream payloads.
      }
    });

    stream.onerror = () => {
      // EventSource reconnects automatically. Keep the last good snapshot on screen.
    };
  }

  function setLogFilter(next: RuntimeLogFilter): void {
    logFilter.value = next;
  }

  function previewStreamUrl(run: RuntimeRun): string {
    return `/api/runs/${run.id}/stream`;
  }

  function openPreview(preview: RuntimeRun): void {
    activePreview.value = preview;
    previewOpen.value = true;
  }

  function closePreview(): void {
    previewOpen.value = false;
    activePreview.value = null;
  }

  async function ensureTakeoverReady(): Promise<boolean> {
    if (takeoverStartPromise) {
      return takeoverStartPromise;
    }

    takeoverPending.value = true;
    takeoverStartPromise = startTakeover()
      .then(() => true)
      .catch(() => {
        showConfigNotice("error", "接管不可用", "接管服务还没就绪，启动失败或端口不可达，请稍后重试。");
        return false;
      })
      .finally(() => {
        takeoverPending.value = false;
        takeoverStartPromise = null;
      });

    return takeoverStartPromise;
  }

  onMounted(async () => {
    await loadRuntimeSnapshot();
    connectDashboardStream();
  });

  onUnmounted(() => {
    dashboardStream?.close();
    hideConfigNotice();
  });

  return {
    activePreview,
    activeRuntimeCount,
    batchCount,
    browserStatus,
    closePreview,
    configNotice,
    ensureTakeoverReady,
    hideConfigNotice,
    hasControllableJobs,
    latestRun,
    logFilter,
    logs,
    openPreview,
    pendingRunAction,
    previewOpen,
    previews,
    previewStreamUrl,
    runActionPending,
    setLogFilter,
    startRun,
    stopWorker,
    successCount,
    takeoverPending,
    updatingWorker,
    workerConcurrency,
    workerIntervalSec,
  };
}

function isPreviewEligible(run: RuntimeRun): boolean {
  const startUrl = String(run?.startUrl || "");
  if (!startUrl)
    return true;
  const lowered = startUrl.toLowerCase();
  if (lowered.startsWith("about:"))
    return false;
  if (lowered.includes("localhost:5173") || lowered.includes("localhost:1455"))
    return false;
  return true;
}

function runtimeRunSortKey(run: RuntimeRun): string {
  return String(run.startedAt || run.id);
}

function runtimeRunFinishedKey(run: RuntimeRun): string {
  return String(run.finishedAt || run.startedAt || run.id);
}
