import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";

import {
  applyRuntimeOverrides,
  loadConfigFromEnv,
} from "../../platform/config/automation-config";
import {
  defaultRuntimeScheduleConfig,
  normalizeRuntimeScheduleConfig,
  RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
  RUNTIME_SCHEDULE_SETTINGS_KEY,
  RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY,
  RUNTIME_SUB2API_ERROR_SCHEDULE_CURSOR_SETTINGS_KEY,
  RuntimeScheduleConfig,
  RuntimeScheduleCursor,
  RuntimeSettingsService,
} from "../configuration/runtime-settings.service";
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
    private readonly settings: RuntimeSettingsService,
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
    if (!config.enabled && !config.sub2apiErrorMonitorEnabled && !config.smsInventoryMonitorEnabled) {
      return;
    }

    if (config.sub2apiErrorMonitorEnabled) {
      const dispatched = await this.processSub2ApiErrorMonitor(now, config);
      if (dispatched) {
        return;
      }
    }

    if (config.smsInventoryMonitorEnabled) {
      const dispatched = await this.processSmsInventoryMonitor(now, config);
      if (dispatched) {
        return;
      }
    }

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

    if (slot.mode === "random") {
      await this.processRandomScheduleSlot(now, slot, cursor);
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

  private async processSub2ApiErrorMonitor(now: Date, config: RuntimeScheduleConfig): Promise<boolean> {
    if (!isWithinScheduleWindow(now, config)) {
      return false;
    }

    const cursor = await this.settings.getJson<RuntimeScheduleCursor>(
      RUNTIME_SUB2API_ERROR_SCHEDULE_CURSOR_SETTINGS_KEY,
      {
        lastSlotKey: "",
        lastCheckedAt: "",
        pendingSlotKey: "",
        scheduledAt: "",
        nextAdvanceMs: 0,
        skippedReason: "",
        updatedAt: "",
      },
    );
    const lastCheckedAt = parseScheduleDate(cursor.lastCheckedAt);
    const intervalMs = Math.max(1, Math.round(Number(config.sub2apiErrorMonitorEveryMinutes || 10))) * 60_000;
    if (lastCheckedAt && now.getTime() - lastCheckedAt.getTime() < intervalMs) {
      return false;
    }

    const activeOrPending = await this.jobs.countActiveOrPendingJobs();
    if (activeOrPending > 0) {
      await this.settings.setJson(RUNTIME_SUB2API_ERROR_SCHEDULE_CURSOR_SETTINGS_KEY, {
        ...cursor,
        lastCheckedAt: cursor.lastCheckedAt || "",
        updatedAt: now.toISOString(),
        skippedReason: "active-or-pending-jobs",
      });
      return false;
    }

    const requestedCount = config.mode === "random" ? 1 : Math.max(1, Math.round(Number(config.count || 1)));
    const accounts = typeof this.jobs.listSub2ApiErrorRecoveryAccounts === "function"
      ? await this.jobs.listSub2ApiErrorRecoveryAccounts(requestedCount)
      : [];
    if (accounts.length === 0) {
      await this.settings.setJson(RUNTIME_SUB2API_ERROR_SCHEDULE_CURSOR_SETTINGS_KEY, {
        ...cursor,
        lastCheckedAt: now.toISOString(),
        pendingSlotKey: "",
        scheduledAt: now.toISOString(),
        nextAdvanceMs: cursor.nextAdvanceMs ?? 0,
        updatedAt: now.toISOString(),
        skippedReason: "sub2api-error-empty",
      });
      return false;
    }

    const jobPayloads = accounts.map(account => ({
      oauthOnly: true,
      mailboxSource: "sub2api-error" as const,
      sub2apiAccountId: account.id,
      sub2apiAccountEmail: account.email,
    }));
    await this.jobs.createBatch({
      name: `Sub2API-Recovery-${formatLocalSlotKey(now)}`,
      mode: config.mode === "sequential" || config.mode === "random" ? "sequential" : config.count > 1 ? "parallel" : "sequential",
      count: jobPayloads.length,
      payload: {
        oauthOnly: true,
        mailboxSource: "sub2api-error",
      },
      jobPayloads,
      worker: await this.jobs.getWorkerSnapshot(),
    });

    await this.settings.setJson(RUNTIME_SUB2API_ERROR_SCHEDULE_CURSOR_SETTINGS_KEY, {
      ...cursor,
      lastCheckedAt: now.toISOString(),
      pendingSlotKey: "",
      scheduledAt: now.toISOString(),
      nextAdvanceMs: 0,
      updatedAt: now.toISOString(),
      skippedReason: "",
    });
    return true;
  }

  private async processSmsInventoryMonitor(now: Date, config: RuntimeScheduleConfig): Promise<boolean> {
    if (!isWithinScheduleWindow(now, config)) {
      return false;
    }

    const cursor = await this.settings.getJson<RuntimeScheduleCursor>(
      RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY,
      {
        lastSlotKey: "",
        lastCheckedAt: "",
        pendingSlotKey: "",
        scheduledAt: "",
        nextAdvanceMs: 0,
        skippedReason: "",
        updatedAt: "",
      },
    );
    const lastCheckedAt = parseScheduleDate(cursor.lastCheckedAt);
    const intervalMs = Math.max(2, Math.round(Number(config.smsInventoryMonitorIntervalSeconds || 2))) * 1000;
    if (lastCheckedAt && now.getTime() - lastCheckedAt.getTime() < intervalMs) {
      return false;
    }

    const activeOrPending = await this.jobs.countActiveOrPendingJobs();
    if (activeOrPending > 0) {
      await this.settings.setJson(RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY, {
        ...cursor,
        lastCheckedAt: cursor.lastCheckedAt || "",
        updatedAt: now.toISOString(),
        skippedReason: "active-or-pending-jobs",
      });
      return false;
    }

    const slotKey = formatLocalSlotKey(now);
    const completionTarget = await this.resolveScheduleCompletionTarget(1);
    let reservedBatch: Awaited<ReturnType<JobsService["createSmsActivationReservedBatch"]>>;
    try {
      reservedBatch = await this.jobs.createSmsActivationReservedBatch({
        slotKey,
        worker: await this.jobs.getWorkerSnapshot(),
        ...(completionTarget ? { completionTarget } : {}),
      });
    } catch (error) {
      const errorText = formatScheduleError(error);
      if (isMailboxPoolEmptyScheduleError(errorText)) {
        await this.disableSmsInventoryMonitorForMailboxPoolEmpty(config, cursor, now, errorText);
        return true;
      }
      await this.settings.setJson(RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY, {
        ...cursor,
        lastCheckedAt: now.toISOString(),
        pendingSlotKey: "",
        scheduledAt: now.toISOString(),
        nextAdvanceMs: cursor.nextAdvanceMs ?? 0,
        updatedAt: now.toISOString(),
        skippedReason: `sms-activation-reserve-failed: ${errorText}`,
      });
      return false;
    }

    await this.settings.setJson(RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY, {
      ...cursor,
      lastSlotKey: slotKey,
      lastCheckedAt: now.toISOString(),
      pendingSlotKey: "",
      scheduledAt: now.toISOString(),
      nextAdvanceMs: 0,
      updatedAt: now.toISOString(),
      skippedReason: "",
      reservedActivationId: reservedBatch.reservation.activationId,
      reservedProvider: reservedBatch.reservation.provider,
    });
    return true;
  }

  private async disableSmsInventoryMonitorForMailboxPoolEmpty(
    config: RuntimeScheduleConfig,
    cursor: RuntimeScheduleCursor,
    now: Date,
    sourceError: string,
  ): Promise<void> {
    const updatedAt = now.toISOString();
    await this.settings.setJson(RUNTIME_SCHEDULE_SETTINGS_KEY, {
      ...config,
      enabled: false,
      smsInventoryMonitorEnabled: false,
    });

    const scheduleCursor = await this.settings.getJson<RuntimeScheduleCursor>(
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
      ...scheduleCursor,
      pendingSlotKey: "",
      nextAdvanceMs: 0,
      skippedReason: "mailbox-pool-empty",
      updatedAt,
    });

    await this.settings.setJson(RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY, {
      ...cursor,
      lastCheckedAt: updatedAt,
      pendingSlotKey: "",
      scheduledAt: updatedAt,
      nextAdvanceMs: cursor.nextAdvanceMs ?? 0,
      updatedAt,
      skippedReason: "mailbox-pool-empty",
      sourceError,
    });
  }

  private async processRandomScheduleSlot(
    now: Date,
    slot: ResolvedScheduleSlot,
    cursor: RuntimeScheduleCursor,
  ): Promise<void> {
    const dispatchedCount = cursor.pendingSlotKey === slot.slotKey
      ? clampScheduleCount(cursor.randomDispatchedCount, 0, slot.count)
      : 0;
    let scheduledAt = parseScheduleDate(cursor.pendingSlotKey === slot.slotKey ? cursor.scheduledAt : "");

    if (!scheduledAt) {
      scheduledAt = pickRandomScheduledRuntimeAt(slot, dispatchedCount, slot.count, cursor.nextAdvanceMs);
      await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
        lastSlotKey: cursor.lastSlotKey || "",
        pendingSlotKey: slot.slotKey,
        scheduledAt: scheduledAt.toISOString(),
        randomDispatchedCount: dispatchedCount,
        nextAdvanceMs: cursor.nextAdvanceMs ?? 0,
        updatedAt: now.toISOString(),
        skippedReason: "",
      });
    }

    if (now.getTime() < scheduledAt.getTime()) {
      return;
    }

    const activeJobs = await this.jobs.listActiveJobs(10);
    if (activeJobs.length > 0) {
      await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
        lastSlotKey: cursor.lastSlotKey || "",
        pendingSlotKey: slot.slotKey,
        scheduledAt: scheduledAt.toISOString(),
        randomDispatchedCount: dispatchedCount,
        nextAdvanceMs: cursor.nextAdvanceMs ?? 0,
        updatedAt: now.toISOString(),
        skippedReason: "active-jobs",
      });
      return;
    }

    const nextDispatchedCount = dispatchedCount + 1;
    const completionTarget = await this.resolveScheduleCompletionTarget(1);
    await this.jobs.createBatch({
      name: formatScheduleBatchName(slot, nextDispatchedCount),
      mode: "sequential",
      count: 1,
      worker: await this.jobs.getWorkerSnapshot(),
      ...(completionTarget ? { completionTarget } : {}),
    });

    if (nextDispatchedCount >= slot.count) {
      await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
        lastSlotKey: slot.slotKey,
        pendingSlotKey: "",
        scheduledAt: scheduledAt.toISOString(),
        randomDispatchedCount: nextDispatchedCount,
        nextAdvanceMs: 0,
        updatedAt: now.toISOString(),
        skippedReason: "",
      });
      return;
    }

    const nextScheduledAt = pickRandomScheduledRuntimeAt(slot, nextDispatchedCount, slot.count);
    await this.settings.setJson(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, {
      lastSlotKey: cursor.lastSlotKey || "",
      pendingSlotKey: slot.slotKey,
      scheduledAt: nextScheduledAt.toISOString(),
      randomDispatchedCount: nextDispatchedCount,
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
  settings: RuntimeSettingsService,
  now: Date,
  slot: ResolvedScheduleSlot,
  cursor: RuntimeScheduleCursor,
  cursorKey = RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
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
  await settings.setJson(cursorKey, {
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

function pickRandomScheduledRuntimeAt(
  slot: ResolvedScheduleSlot,
  runIndex: number,
  runCount: number,
  advanceMs = 0,
): Date {
  const count = Math.max(1, Math.round(Number(runCount || 1)));
  const index = clampScheduleCount(runIndex, 0, count - 1);
  const slotStart = slot.start.getTime();
  const slotEnd = slot.end.getTime();
  const slotDuration = Math.max(0, slotEnd - slotStart);
  const segmentStart = slotStart + Math.floor(slotDuration * index / count);
  const segmentEnd = index >= count - 1
    ? slotEnd
    : slotStart + Math.floor(slotDuration * (index + 1) / count);
  const latestTriggerAt = Math.max(segmentStart, segmentEnd - MIN_SCHEDULE_GAP_MS);
  const availableRange = latestTriggerAt - segmentStart;
  if (availableRange <= 0) {
    return new Date(segmentStart);
  }
  const offset = Math.floor(Math.random() * (availableRange + 1));
  const scheduledAt = segmentStart + offset - Math.max(0, Math.round(Number(advanceMs || 0)));
  return new Date(Math.max(segmentStart, scheduledAt));
}

function parseScheduleDate(value: unknown): Date | null {
  const parsed = new Date(String(value || ""));
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function formatScheduleError(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return String(error || "unknown error");
}

function isMailboxPoolEmptyScheduleError(errorText: unknown): boolean {
  const detail = String(errorText || "").trim();
  return detail.includes("MailPool 邮箱池已耗尽") || detail.includes("邮箱池已空，请补充账号");
}

function clampScheduleCount(value: unknown, min: number, max: number): number {
  const parsed = Math.round(Number(value ?? min));
  if (!Number.isFinite(parsed)) {
    return min;
  }
  return Math.min(max, Math.max(min, parsed));
}

function formatScheduleBatchName(slot: ResolvedScheduleSlot, runIndex: number): string {
  if (slot.mode === "random" && slot.count > 1) {
    return `Schedule-${slot.slotKey}-${runIndex}/${slot.count}`;
  }
  return `Schedule-${slot.slotKey}`;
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
