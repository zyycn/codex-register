import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";

import {
  applyRuntimeOverrides,
  loadConfigFromEnv,
} from "../common/automation-config";
import {
  defaultRuntimeScheduleConfig,
  normalizeRuntimeScheduleConfig,
  RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
  RUNTIME_SCHEDULE_SETTINGS_KEY,
  RuntimeScheduleConfig,
  RuntimeScheduleCursor,
  SettingsService,
} from "../settings/settings.service";
import { ApiJobRecord, JobsService } from "./jobs.service";

const MIN_SCHEDULE_GAP_MS = 5 * 60_000;
const SCHEDULE_ADVANCE_PER_TASK_MS = 3 * 60_000;
const CONTINUOUS_SCHEDULE_FINISH_GAP_MS = 10_000;

@Injectable()
export class JobWorkerService implements OnModuleInit, OnModuleDestroy {
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private inFlight = 0;
  private ticking = false;
  private lastTickAt = 0;

  constructor(
    private readonly jobs: JobsService,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.running = true;
    this.timer = setInterval(() => {
      this.tick().catch(() => {});
    }, 1000);
  }

  onModuleDestroy(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (!this.running) {
      return;
    }

    if (this.ticking) {
      return;
    }

    this.ticking = true;
    try {
      await this.jobs.reconcileRuntimeState();
      await this.processScheduledRuntime(new Date());

      const { intervalMs } = await this.jobs.getWorkerSnapshot();
      if (intervalMs > 0) {
        const now = Date.now();
        if (now - this.lastTickAt < intervalMs) {
          return;
        }
        this.lastTickAt = now;
      }
      if (this.inFlight > 0) {
        return;
      }
      const activeJobs = await this.jobs.listActiveJobs(1);
      if (activeJobs.length > 0) {
        return;
      }
      const job = await this.jobs.claimNextJob();
      if (job) {
        this.inFlight += 1;
        this.execute(job)
          .catch((error) => {
            console.error("job execution failed", {
              jobId: job?.id,
              error,
            });
          })
          .finally(() => {
            this.inFlight -= 1;
          });
      }
    } finally {
      this.ticking = false;
    }
  }

  async processScheduledRuntime(now = new Date()): Promise<void> {
    const config = normalizeRuntimeScheduleConfig(
      await this.settings.getJson<RuntimeScheduleConfig>(
        RUNTIME_SCHEDULE_SETTINGS_KEY,
        defaultRuntimeScheduleConfig(),
      ),
    );
    if (!config.enabled) {
      return;
    }

    if (config.mode === "continuous") {
      await this.processContinuousRuntime(now, config);
      return;
    }

    const slot = resolveScheduleSlot(now, config);
    if (!slot) {
      return;
    }

    const cursor = await this.settings.getJson<RuntimeScheduleCursor>(
      RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
      {
        lastSlotKey: "",
        pendingSlotKey: "",
        scheduledAt: "",
        nextAdvanceMs: 0,
        skippedReason: "",
        updatedAt: "",
      },
    );
    if (cursor.lastSlotKey === slot.slotKey) {
      return;
    }

    const { scheduledAt, cursorUpdated } = await ensureScheduledRuntimeAt(
      this.settings,
      now,
      slot,
      cursor,
    );
    if (cursorUpdated) {
      cursor.pendingSlotKey = slot.slotKey;
      cursor.scheduledAt = scheduledAt.toISOString();
      cursor.updatedAt = now.toISOString();
      cursor.skippedReason = "";
    }

    if (now.getTime() < scheduledAt.getTime()) {
      return;
    }

    const activeJobs = await this.jobs.listActiveJobs(10);
    if (activeJobs.length > 0) {
      await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
        lastSlotKey: slot.slotKey,
        pendingSlotKey: "",
        scheduledAt: scheduledAt.toISOString(),
        nextAdvanceMs: cursor.nextAdvanceMs ?? 0,
        updatedAt: now.toISOString(),
        skippedReason: "active-jobs",
      });
      return;
    }

    const completionTarget = await this.resolveScheduleCompletionTarget(slot.count);
    await this.jobs.createBatch({
      name: `Schedule-${slot.slotKey}`,
      mode: slot.mode === "sequential" ? "sequential" : slot.count > 1 ? "parallel" : "sequential",
      count: slot.count,
      worker: await this.jobs.getWorkerSnapshot(),
      ...(completionTarget ? { completionTarget } : {}),
    });

    await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
      lastSlotKey: slot.slotKey,
      pendingSlotKey: "",
      scheduledAt: scheduledAt.toISOString(),
      nextAdvanceMs: 0,
      updatedAt: now.toISOString(),
      skippedReason: "",
    });
  }

  private async processContinuousRuntime(now: Date, config: RuntimeScheduleConfig): Promise<void> {
    if (!isWithinScheduleWindow(now, config)) {
      return;
    }

    const cursor = await this.settings.getJson<RuntimeScheduleCursor>(
      RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
      {
        lastSlotKey: "",
        pendingSlotKey: "",
        scheduledAt: "",
        nextAdvanceMs: 0,
        skippedReason: "",
        updatedAt: "",
      },
    );
    const lastFinishedAt = new Date(String(cursor.lastContinuousFinishedAt || ""));
    if (
      Number.isFinite(lastFinishedAt.getTime())
      && now.getTime() - lastFinishedAt.getTime() < CONTINUOUS_SCHEDULE_FINISH_GAP_MS
    ) {
      await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
        ...cursor,
        lastSlotKey: "",
        pendingSlotKey: "",
        scheduledAt: now.toISOString(),
        nextAdvanceMs: 0,
        updatedAt: now.toISOString(),
        skippedReason: "continuous-finish-gap",
      });
      return;
    }

    const activeOrPending = await this.jobs.countActiveOrPendingJobs();
    if (activeOrPending > 0) {
      await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
        ...cursor,
        lastSlotKey: "",
        pendingSlotKey: "",
        scheduledAt: now.toISOString(),
        nextAdvanceMs: 0,
        updatedAt: now.toISOString(),
        skippedReason: "active-or-pending-jobs",
      });
      return;
    }

    const completionTarget = await this.resolveScheduleCompletionTarget(config.count);
    await this.jobs.createBatch({
      name: `Continuous-${formatLocalSlotKey(now)}`,
      mode: config.count > 1 ? "parallel" : "sequential",
      count: config.count,
      worker: await this.jobs.getWorkerSnapshot(),
      ...(completionTarget ? { completionTarget } : {}),
    });

    await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
      ...cursor,
      lastSlotKey: "",
      pendingSlotKey: "",
      scheduledAt: now.toISOString(),
      nextAdvanceMs: 0,
      updatedAt: now.toISOString(),
      skippedReason: "",
    });
  }

  private async execute(job: ApiJobRecord): Promise<void> {
    const result = await this.jobs.executeJob(job);
    try {
      if (result.status === "completed") {
        await this.jobs.completeJob(job, result);
        await this.adjustScheduleAfterJob(job, result.status);
        return;
      }
      if (result.status === "warning") {
        await this.jobs.warnJob(job, result);
        await this.adjustScheduleAfterJob(job, result.status);
        return;
      }
      await this.jobs.failJob(job, result);
      await this.adjustScheduleAfterJob(job, result.status);
    } catch (error) {
      try {
        await this.jobs.failJobPersistence(job, result, error);
        await this.adjustScheduleAfterJob(job, "failed");
      } catch (persistError) {
        console.error("job persistence fallback failed", {
          jobId: job?.id,
          error,
          persistError,
        });
      }
    }
  }

  private async adjustScheduleAfterJob(job: ApiJobRecord, status: "completed" | "failed" | "warning"): Promise<void> {
    if (!job.batchId) {
      return;
    }
    const config = normalizeRuntimeScheduleConfig(
      await this.settings.getJson<RuntimeScheduleConfig>(
        RUNTIME_SCHEDULE_SETTINGS_KEY,
        defaultRuntimeScheduleConfig(),
      ),
    );
    if (!config.enabled) {
      return;
    }
    if (config.mode === "continuous") {
      const cursor = await this.settings.getJson<RuntimeScheduleCursor>(
        RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
        {
          lastSlotKey: "",
          pendingSlotKey: "",
          scheduledAt: "",
          nextAdvanceMs: 0,
          skippedReason: "",
          updatedAt: "",
        },
      );
      const now = new Date().toISOString();
      await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
        ...cursor,
        nextAdvanceMs: 0,
        lastContinuousFinishedAt: now,
        updatedAt: now,
        skippedReason: "",
      });
      return;
    }
    const shouldAdvance = status !== "completed" || await this.jobs.isBatchIncomplete(job.batchId);
    if (!shouldAdvance) {
      return;
    }
    const cursor = await this.settings.getJson<RuntimeScheduleCursor>(
      RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
      {
        lastSlotKey: "",
        pendingSlotKey: "",
        scheduledAt: "",
        nextAdvanceMs: 0,
        skippedReason: "",
        updatedAt: "",
      },
    );
    await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
      ...cursor,
      nextAdvanceMs: Math.max(0, Math.round(Number(config.count || 1))) * SCHEDULE_ADVANCE_PER_TASK_MS,
      updatedAt: new Date().toISOString(),
      skippedReason: status === "completed" ? "batch-incomplete" : "batch-failed",
    });
  }

  private async resolveScheduleCompletionTarget(count: number): Promise<{ kind: "sms-bindings"; count: number } | undefined> {
    if (typeof this.settings.ensureRuntimeOverrides !== "function") {
      return undefined;
    }
    const overrides = await this.settings.ensureRuntimeOverrides().catch(() => null);
    const config = applyRuntimeOverrides(loadConfigFromEnv(), overrides ?? undefined);
    if (config.sms.provider !== "herosms") {
      return undefined;
    }
    return {
      kind: "sms-bindings",
      count: Math.max(1, Math.round(Number(count || 1))),
    };
  }
}

type ResolvedScheduleSlot = {
  slotKey: string;
  count: number;
  mode: "random" | "sequential";
  start: Date;
  end: Date;
};

function resolveScheduleSlot(now: Date, config: RuntimeScheduleConfig): ResolvedScheduleSlot | null {
  const intervalMinutes = config.unit === "hours"
    ? Math.max(1, config.every) * 60
    : Math.max(1, config.every);
  const window = resolveScheduleWindow(now, config.windowStart, config.windowEnd);
  if (!window) {
    return null;
  }
  if (now < window.start || now >= window.end) {
    return null;
  }

  const slotIndex = Math.floor((now.getTime() - window.start.getTime()) / (intervalMinutes * 60_000));
  if (slotIndex < 0) {
    return null;
  }

  const slotTime = new Date(window.start.getTime() + slotIndex * intervalMinutes * 60_000);
  const nextSlotTime = new Date(slotTime.getTime() + intervalMinutes * 60_000);
  const slotEnd = new Date(Math.min(nextSlotTime.getTime(), window.end.getTime()));
  return {
    slotKey: formatLocalSlotKey(slotTime),
    count: Math.max(1, Math.round(Number(config.count || 1))),
    mode: config.mode === "sequential" ? "sequential" : "random",
    start: slotTime,
    end: slotEnd,
  };
}

function isWithinScheduleWindow(now: Date, config: RuntimeScheduleConfig): boolean {
  const window = resolveScheduleWindow(now, config.windowStart, config.windowEnd);
  return Boolean(window && now >= window.start && now < window.end);
}

async function ensureScheduledRuntimeAt(
  settings: SettingsService,
  now: Date,
  slot: ResolvedScheduleSlot,
  cursor: RuntimeScheduleCursor,
): Promise<{ scheduledAt: Date; cursorUpdated: boolean }> {
  if (cursor.pendingSlotKey === slot.slotKey) {
    const persisted = new Date(String(cursor.scheduledAt || ""));
    if (Number.isFinite(persisted.getTime())) {
      return {
        scheduledAt: persisted,
        cursorUpdated: false,
      };
    }
  }

  const scheduledAt = pickScheduledRuntimeAt(slot, cursor.nextAdvanceMs);
  await settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
    lastSlotKey: cursor.lastSlotKey || "",
    pendingSlotKey: slot.slotKey,
    scheduledAt: scheduledAt.toISOString(),
    nextAdvanceMs: cursor.nextAdvanceMs ?? 0,
    updatedAt: now.toISOString(),
    skippedReason: "",
  });
  return {
    scheduledAt,
    cursorUpdated: true,
  };
}

function pickScheduledRuntimeAt(slot: ResolvedScheduleSlot, advanceMs = 0): Date {
  const latestTriggerAt = Math.max(slot.start.getTime(), slot.end.getTime() - MIN_SCHEDULE_GAP_MS);
  const availableRange = latestTriggerAt - slot.start.getTime();
  if (availableRange <= 0) {
    return new Date(slot.start.getTime());
  }
  const offset = Math.floor(Math.random() * (availableRange + 1));
  const scheduledAt = slot.start.getTime() + offset - Math.max(0, Math.round(Number(advanceMs || 0)));
  return new Date(Math.max(slot.start.getTime(), scheduledAt));
}

function resolveScheduleWindow(now: Date, windowStart: string, windowEnd: string): { start: Date; end: Date } | null {
  const startMinutes = parseClockMinutes(windowStart);
  const endMinutes = parseClockMinutes(windowEnd);

  if (startMinutes === null && endMinutes === null) {
    return {
      start: buildLocalDate(now, 0, 0),
      end: buildLocalDate(now, 24 * 60, 0),
    };
  }

  if (startMinutes !== null && endMinutes !== null && startMinutes > endMinutes) {
    const todayStart = buildLocalDate(now, startMinutes, 0);
    const todayEnd = buildLocalDate(now, endMinutes, 0);
    if (now >= todayStart) {
      return {
        start: todayStart,
        end: buildLocalDate(now, endMinutes, 1),
      };
    }
    return {
      start: buildLocalDate(now, startMinutes, -1),
      end: todayEnd,
    };
  }

  return {
    start: buildLocalDate(now, startMinutes ?? 0, 0),
    end: buildLocalDate(now, endMinutes ?? 24 * 60, 0),
  };
}

function buildLocalDate(now: Date, minutesOfDay: number, dayOffset: number): Date {
  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setHours(0, 0, 0, 0);
  next.setDate(next.getDate() + dayOffset);
  next.setMinutes(minutesOfDay);
  return next;
}

function parseClockMinutes(value: string): number | null {
  const normalized = String(value || "").trim();
  const match = normalized.match(/^(\d{2}):(\d{2})$/);
  if (!match) {
    return null;
  }
  const hours = Number.parseInt(match[1], 10);
  const minutes = Number.parseInt(match[2], 10);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }
  return hours * 60 + minutes;
}

function formatLocalSlotKey(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  const hours = String(value.getHours()).padStart(2, "0");
  const minutes = String(value.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}
