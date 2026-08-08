// @env browser
import { computed, onMounted, onUnmounted, shallowRef } from "vue";
import {
  createDashboardStream,
  getDashboardSnapshot,
  isActiveJobStatus,
  startTakeover,
  stopRuntime,
} from "@/api/dashboard";
import { withAuthToken } from "@/lib/auth-url";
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
  const configNotice = shallowRef<RuntimeNotice | null>(null);
  const updatingWorker = shallowRef(false);
  const jobs = shallowRef<RuntimeJob[]>([]);
  const runs = shallowRef<RuntimeRun[]>([]);
  const runStats = shallowRef<RuntimeStats>({
    total: 0,
    completed: 0,
    failed: 0,
    running: 0,
  });
  const liveLogs = shallowRef<RuntimeLogEntry[]>([]);
  const logFilter = shallowRef<RuntimeLogFilter>("all");
  const pendingRunAction = shallowRef<"stop" | null>(null);
  const previewOpen = shallowRef(false);
  const activePreview = shallowRef<RuntimeRun | null>(null);
  const takeoverPending = shallowRef(false);
  const previewRevision = shallowRef(Date.now());

  let configNoticeTimer: ReturnType<typeof setTimeout> | null = null;
  let previewRefreshTimer: ReturnType<typeof setInterval> | null = null;
  let dashboardStream: EventSource | null = null;
  let snapshotController: AbortController | null = null;
  let takeoverStartPromise: Promise<boolean> | null = null;
  let disposed = false;

  const maxRetainedLogs = 200;
  const previewRefreshIntervalMs = 2000;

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
    if (pendingRunAction.value === "stop")
      return "停止中";
    if (activeRuns.value.length > 0)
      return "运行中";
    if (jobs.value.some(job => job.status === "starting"))
      return "启动中";
    return "空闲";
  });

  const hasControllableJobs = computed<boolean>(() =>
    activeRuntimeCount.value > 0 || jobs.value.some(job => isActiveJobStatus(String(job?.status || ""))),
  );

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

  async function stopWorker(): Promise<void> {
    if (pendingRunAction.value)
      return;
    pendingRunAction.value = "stop";
    updatingWorker.value = true;
    try {
      liveLogs.value = [];
      const result = await stopRuntime();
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
    worker?: { intervalMs?: number };
    jobs?: RuntimeJob[];
    runs?: RuntimeRun[];
    stats?: RuntimeStats;
    logs?: RuntimeLogEntry[];
  }): void {
    jobs.value = Array.isArray(snapshot.jobs) ? snapshot.jobs : [];
    runs.value = Array.isArray(snapshot.runs) ? snapshot.runs : [];
    runStats.value = snapshot.stats || runStats.value;
    liveLogs.value = Array.isArray(snapshot.logs)
      ? snapshot.logs.slice(-maxRetainedLogs)
      : [];

    if (activePreview.value) {
      const updatedPreview = runs.value.find(run => (
        run.id === activePreview.value?.id
        && String(run.status || "") === "running"
      ));
      if (updatedPreview) {
        activePreview.value = updatedPreview;
      } else {
        closePreview();
      }
    }
  }

  async function loadRuntimeSnapshot(): Promise<void> {
    snapshotController?.abort();
    const controller = new AbortController();
    snapshotController = controller;
    try {
      const snapshot = await getDashboardSnapshot(controller.signal);
      applySnapshot(snapshot);
    }
    catch (error) {
      if (!isAbortError(error))
        showConfigNotice("warning", "运行态同步失败", "控制台暂未拿到最新状态，已保留上次结果。");
    }
    finally {
      if (snapshotController === controller) {
        snapshotController = null;
      }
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

  function previewImageUrl(run: RuntimeRun): string {
    return withAuthToken(
      `/api/runs/${encodeURIComponent(run.id)}/preview?revision=${previewRevision.value}`,
    );
  }

  function refreshPreviewImages(): void {
    if (document.hidden || activeRuns.value.length === 0) {
      return;
    }
    previewRevision.value = Date.now();
  }

  function handleVisibilityChange(): void {
    if (!document.hidden) {
      refreshPreviewImages();
    }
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
    disposed = false;
    await loadRuntimeSnapshot();
    if (disposed) {
      return;
    }
    connectDashboardStream();
    previewRefreshTimer = setInterval(refreshPreviewImages, previewRefreshIntervalMs);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  });

  onUnmounted(() => {
    disposed = true;
    snapshotController?.abort();
    dashboardStream?.close();
    dashboardStream = null;
    if (previewRefreshTimer) {
      clearInterval(previewRefreshTimer);
      previewRefreshTimer = null;
    }
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    hideConfigNotice();
  });

  return {
    activePreview,
    activeRuntimeCount,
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
    previewImageUrl,
    setLogFilter,
    stopWorker,
    successCount,
    takeoverPending,
    updatingWorker,
  };
}

function isPreviewEligible(run: RuntimeRun): boolean {
  const startUrl = String(run?.startUrl || "");
  if (!startUrl)
    return true;
  const lowered = startUrl.toLowerCase();
  if (lowered.startsWith("about:"))
    return false;
  if (lowered.includes("localhost:5174") || lowered.includes("localhost:1455"))
    return false;
  return true;
}

function runtimeRunSortKey(run: RuntimeRun): string {
  return String(run.startedAt || run.id);
}

function runtimeRunFinishedKey(run: RuntimeRun): string {
  return String(run.finishedAt || run.startedAt || run.id);
}
