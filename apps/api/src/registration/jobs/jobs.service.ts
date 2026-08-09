import fs from "fs";
import path from "path";
import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { hostname } from "os";
import { and, asc, desc, eq, inArray, lt, notInArray, sql } from "drizzle-orm";

import { AutomationService } from "../automation/automation.service";
import { createRunId, isDebugBrowserAlive } from "../automation/browser.utils";
import { SmsProviderService, type ReservedSmsActivation } from "../automation/sms-provider.service";
import {
  getSmsInventoryAvailability as resolveSmsInventoryAvailability,
  type SmsInventoryAvailability,
} from "../automation/sms/inventory";
import {
  defaultRuntimeScheduleConfig,
  normalizeRuntimeScheduleConfig,
  providerScopedSettingKey,
  RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY,
  RUNTIME_SCHEDULE_SETTINGS_KEY,
  RuntimeProviderScope,
  RuntimeSettingsService,
} from "../configuration/runtime-settings.service";
import type {
  AccountSnapshot,
  AutomationConfig,
  AutomationCredentialType,
  AutomationRunResult,
  AutomationSource,
  BrowserInfo,
  JobPayload,
  LoggerEntry,
} from "../automation/automation.types";
import {
  applyRuntimeOverrides,
  loadConfigFromEnv,
  normalizeProviderFlow,
  normalizeProviderId,
} from "../../platform/config/automation-config";
import type { AutomationSourceMode } from "../automation/sources/types";
import { classifyAutomationError, mergeErrorInfoIntoResult } from "../../platform/logging/automation-error-info";
import { buildFrontendLogEntries } from "../../platform/logging/logger.service";
import { DrizzleService } from "../../platform/persistence/sqlite/drizzle.service";
import { accounts, jobBatches, jobs, runSyncRecords, runs, smsActivationBindings } from "../../platform/persistence/sqlite/schema";
import { ensureRetainedRuntimeDirectory } from "../../platform/runtime/runtime-directory-retention";
import { resolveRuntimeArtifactDirectory } from "../../platform/runtime/runtime-artifact-path";
import { nowIso } from "../../platform/time/datetime";
import { CprImportService } from "../../integrations/cpr/cpr-import.service";
import { NodeProxyService } from "../../integrations/node-proxy/node-proxy.service";
import { Sub2ApiService, type Sub2ApiUploadResult } from "../../integrations/sub2api/sub2api.service";
import type { NodeProxySelection } from "../../integrations/node-proxy/node-proxy.service";
import { ProviderRegistryService } from "../providers/provider-registry.service";
import { RegistrationResourcesService } from "../resources/registration-resources.service";
import {
  appendRunLogEvent,
  appendSequencedRunEvent,
  syncRunLogEvents,
  type RunEventType,
} from "../runs/run-events";

const ACTIVE_JOB_STATUSES = ["starting", "running"] as const;
const ACTIVE_JOB_STATUS_VALUES = [...ACTIVE_JOB_STATUSES];
const STARTING_JOB_TIMEOUT_MS = 180_000;
const RUNNING_RECONCILE_GRACE_MS = 15_000;
const RUN_ARTIFACT_ACTIVITY_GRACE_MS = 10_000;
const WORKER_HEARTBEAT_STALE_MS = 30_000;
const RUNTIME_TRANSITION_TIMEOUT_MS = 15_000;
const RUNTIME_TRANSITION_POLL_MS = 300;
const STALE_BROWSER_ERROR = "浏览器进程已退出，运行状态已回收";
const STALE_START_ERROR = "浏览器未成功启动，任务状态已回收";
const PERSISTENCE_ERROR_PREFIX = "任务结果持久化失败";
const RUN_LOG_SUMMARY_LIMIT = 20;
const MAILBOX_POOL_EXHAUSTED_ERROR = "MailPool 邮箱池已耗尽";
const MAILBOX_POOL_EMPTY_WARNING = "邮箱池已空，请补充账号";
const SMS_PROVIDER_NO_BALANCE_WARNING = "SMS 余额不足，已停止任务和定时任务";
const DEFAULT_WORKER_RUNTIME_SNAPSHOT = {
  intervalMs: 0,
} as const;
const RUNTIME_INSTANCE_ID = String(process.env.RUNTIME_INSTANCE_ID || "").trim()
  || `${hostname()}:${process.pid}:${randomUUID()}`;

export type WorkerRuntimeSnapshot = {
  intervalMs: number;
};

type JobRow = typeof jobs.$inferSelect;
type JobBatchRow = typeof jobBatches.$inferSelect;
type JobsDb = DrizzleService["db"];
type JobsTransaction = Parameters<Parameters<JobsDb["transaction"]>[0]>[0];
type PersistDb = JobsDb | JobsTransaction;

export type SmsActivationReservedBatchResult = {
  batch: JobBatchRow | null;
  reservation: ReservedSmsActivation;
};

export type ApiJobRecord = JobRow & {
  errorCode: string | null;
  errorCategory: string | null;
  retryable: boolean | null;
};

type JobPayloadWithConfig = JobPayload & {
  __config?: {
    worker?: WorkerRuntimeSnapshot;
    completionTarget?: BatchCompletionTarget;
  };
};

type BatchCompletionTarget = {
  kind: "jobs" | "sms-bindings";
  count: number;
};

type OpenAiDeliveryOutcome = {
  provider: "sub2api" | "cpr";
  status: string;
  message: string;
};

@Injectable()
export class JobsService {
  constructor(
    private readonly drizzle: DrizzleService,
    private readonly automation: AutomationService,
    private readonly sub2api: Sub2ApiService,
    private readonly settings: RuntimeSettingsService,
    private readonly providers: ProviderRegistryService,
    private readonly nodeProxy?: NodeProxyService,
    private readonly resources?: RegistrationResourcesService,
    private readonly smsProvider?: SmsProviderService,
    private readonly cpr?: CprImportService,
  ) {}

  async listJobs(options: { limit?: number; status?: string } = {}): Promise<ApiJobRecord[]> {
    const limit = Math.max(1, Number(options.limit || 50) || 50);
    const statuses = String(options.status || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);

    if (statuses.length > 0) {
      const rows = await this.drizzle.db
        .select()
        .from(jobs)
        .where(inArray(jobs.status, statuses))
        .orderBy(desc(jobs.createdAt))
        .limit(limit);
      return rows.map((job) => hydrateJobForApi(job));
    }

    const rows = await this.drizzle.db.select().from(jobs).orderBy(desc(jobs.createdAt)).limit(limit);
    return rows.map((job) => hydrateJobForApi(job));
  }

  async listBatches(limit = 50): Promise<JobBatchRow[]> {
    return this.drizzle.db.select().from(jobBatches).orderBy(desc(jobBatches.createdAt)).limit(limit);
  }

  async isBatchIncomplete(batchId: string): Promise<boolean> {
    const [batch] = await this.drizzle.db
      .select({
        totalCount: jobBatches.totalCount,
        completedCount: jobBatches.completedCount,
        status: jobBatches.status,
      })
      .from(jobBatches)
      .where(eq(jobBatches.id, batchId))
      .limit(1);
    if (!batch) {
      return false;
    }
    return batch.status !== "completed" || Number(batch.completedCount || 0) < Number(batch.totalCount || 0);
  }

  async listActiveJobs(limit = 50): Promise<ApiJobRecord[]> {
    const rows = await this.drizzle.db
      .select()
      .from(jobs)
      .where(inArray(jobs.status, ACTIVE_JOB_STATUS_VALUES))
      .orderBy(desc(jobs.createdAt))
      .limit(limit);
    return rows.map((job) => hydrateJobForApi(job));
  }

  async countActiveOrPendingJobs(): Promise<number> {
    const [{ count }] = await this.drizzle.db
      .select({ count: sql<number>`count(*)` })
      .from(jobs)
      .where(sql`${jobs.status} in ('pending', 'starting', 'running')`);
    return Number(count || 0);
  }

  async listDashboardActiveJobs(limit = 20): Promise<Array<{
    id: string;
    status: string;
    runId: string | null;
    createdAt: string;
  }>> {
    const rows = await this.drizzle.db
      .select({
        id: jobs.id,
        status: jobs.status,
        runId: jobs.runId,
        createdAt: jobs.createdAt,
      })
      .from(jobs)
      .where(inArray(jobs.status, ACTIVE_JOB_STATUS_VALUES))
      .orderBy(desc(jobs.createdAt))
      .limit(limit);

    return rows.map((job) => ({
      id: String(job.id),
      status: String(job.status),
      runId: job.runId ? String(job.runId) : null,
      createdAt: String(job.createdAt),
    }));
  }

  async getJob(id: string): Promise<ApiJobRecord | null> {
    const [job] = await this.drizzle.db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    return job ? hydrateJobForApi(job) : null;
  }

  async getBatch(id: string): Promise<JobBatchRow | null> {
    const [batch] = await this.drizzle.db.select().from(jobBatches).where(eq(jobBatches.id, id)).limit(1);
    return batch ?? null;
  }

  async createJob(payload: JobPayload): Promise<ApiJobRecord | null> {
    const now = nowIso();
    const id = randomUUID();
    await this.drizzle.db.insert(jobs).values({
      id,
      batchId: null,
      sequenceIndex: null,
      mode: payload.oauthOnly ? "oauth-only" : "run",
      status: "pending",
      payloadJson: JSON.stringify(payload),
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    });
    return this.getJob(id);
  }

  async createBatch(params: {
    name: string;
    mode: "sequential" | "parallel";
    count: number;
    payload?: JobPayload;
    jobPayloads?: JobPayload[];
    worker?: WorkerRuntimeSnapshot;
    completionTarget?: BatchCompletionTarget;
  }): Promise<JobBatchRow | null> {
    const payload = params.payload ?? {};
    const jobPayloads = params.jobPayloads?.length
      ? params.jobPayloads
      : Array.from({ length: params.count }).map(() => payload);
    const count = jobPayloads.length;
    const now = nowIso();
    const id = randomUUID();
    const payloadTemplate = attachPayloadConfig(payload, {
      worker: params.worker,
      completionTarget: params.completionTarget,
    });
    await this.drizzle.db.insert(jobBatches).values({
      id,
      name: params.name,
      mode: params.mode,
      totalCount: params.completionTarget?.count ?? count,
      completedCount: 0,
      status: "pending",
      payloadTemplateJson: JSON.stringify(payloadTemplate),
      createdAt: now,
      updatedAt: now,
    });

    const jobRows = jobPayloads.map((jobPayload, index) => ({
      id: randomUUID(),
      batchId: id,
      sequenceIndex: params.mode === "sequential" ? index + 1 : null,
      mode: jobPayload.oauthOnly ? "oauth-only" : "run",
      status: "pending",
      payloadJson: JSON.stringify(jobPayload),
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    }));

    if (jobRows.length > 0) {
      await this.drizzle.db.insert(jobs).values(jobRows);
    }

    return this.getBatch(id);
  }

  async getSmsInventoryAvailability(): Promise<SmsInventoryAvailability> {
    let provider = "unknown";
    try {
      const config = await this.resolveAutomationConfig();
      provider = String(config.sms.provider || "none").trim().toLowerCase() || "none";
      return await resolveSmsInventoryAvailability(config);
    } catch (error) {
      return {
        provider,
        checked: false,
        available: false,
        availableCount: 0,
        price: null,
        source: "",
        reason: `sms-inventory-check-failed: ${formatError(error)}`,
      };
    }
  }

  async createSmsActivationReservedBatch(params: {
    slotKey: string;
    payload?: JobPayload;
    worker?: WorkerRuntimeSnapshot;
    completionTarget?: BatchCompletionTarget;
  }): Promise<SmsActivationReservedBatchResult> {
    if (!this.smsProvider) {
      throw new Error("SMS provider service 不可用，无法抢号触发任务");
    }

    const config = await this.resolveAutomationConfig(params.payload?.providerId);
    await this.ensureSmsTriggerAccountPoolAvailable(config);
    const reservation = await this.smsProvider.reserveActivation(config);
    const providerLabel = normalizeProviderLabel(reservation.provider);
    try {
      const batch = await this.createBatch({
        name: `SmsActivation-${providerLabel}-${params.slotKey}`,
        mode: "sequential",
        count: 1,
        payload: {
          ...params.payload,
          smsActivationReservation: {
            reservationId: reservation.reservationId,
            provider: reservation.provider,
            activationId: reservation.activationId,
            phoneNumber: reservation.phoneNumber,
            isNewActivation: reservation.isNewActivation,
            requestedAnotherSms: reservation.requestedAnotherSms,
            round: reservation.round,
          },
        },
        worker: params.worker,
        completionTarget: params.completionTarget,
      });
      return { batch, reservation };
    } catch (error) {
      await this.smsProvider.cancelActivationReservation(
        reservation.reservationId,
        "sms-reservation-batch-create-failed",
      ).catch(() => undefined);
      throw error;
    }
  }

  private async ensureSmsTriggerAccountPoolAvailable(config: AutomationConfig): Promise<void> {
    const provider = String(config.mail.provider || "").trim();
    if (!isMailboxPoolProvider(provider)) {
      return;
    }
    if (!this.resources) {
      throw new Error(MAILBOX_POOL_EMPTY_WARNING);
    }

    const available = await this.resources.hasAvailableMailboxPoolAccount(provider, config.providerId);
    if (!available) {
      throw new Error(MAILBOX_POOL_EMPTY_WARNING);
    }
  }

  async startRuntime(params: {
    count: number;
    intervalMs?: number;
  }): Promise<{
    ok: boolean;
    batch: JobBatchRow | null;
    worker: WorkerRuntimeSnapshot;
    activeJobs: ApiJobRecord[];
    reachedActive: boolean;
  }> {
    const worker = normalizeWorkerRuntimeSnapshot({
      intervalMs: params.intervalMs,
    });
    const batch = await this.createBatch({
      name: `Batch-${Date.now()}`,
      mode: "sequential",
      count: Math.max(1, Math.round(Number(params.count || 1))),
      worker,
    });

    const reachedActive = await this.waitForActiveJobs(true);
    const activeJobs = await this.listActiveJobs();
    return {
      ok: reachedActive,
      batch,
      worker,
      activeJobs,
      reachedActive,
    };
  }

  async getWorkerSnapshot(): Promise<WorkerRuntimeSnapshot> {
    const pendingOrActiveJobs = await this.drizzle.db
      .select({
        batchId: jobs.batchId,
        createdAt: jobs.createdAt,
      })
      .from(jobs)
      .where(sql`${jobs.status} in ('pending', 'starting', 'running')`)
      .orderBy(desc(jobs.createdAt))
      .limit(100);

    const batchIds = Array.from(
      new Set(
        pendingOrActiveJobs
          .map(job => String(job.batchId || "").trim())
          .filter(Boolean),
      ),
    );
    if (batchIds.length === 0) {
      return { ...DEFAULT_WORKER_RUNTIME_SNAPSHOT };
    }

    const batches = await this.drizzle.db
      .select({
        id: jobBatches.id,
        payloadTemplateJson: jobBatches.payloadTemplateJson,
      })
      .from(jobBatches)
      .where(inArray(jobBatches.id, batchIds));
    const batchMap = new Map(batches.map(batch => [String(batch.id), batch]));

    for (const job of pendingOrActiveJobs) {
      const batchId = String(job.batchId || "").trim();
      if (!batchId) {
        continue;
      }
      const batch = batchMap.get(batchId);
      const worker = parseWorkerRuntimeSnapshot(batch?.payloadTemplateJson);
      if (worker) {
        return worker;
      }
    }

    return { ...DEFAULT_WORKER_RUNTIME_SNAPSHOT };
  }

  async requeueJob(id: string): Promise<ApiJobRecord | null> {
    const job = await this.getJob(id);
    if (!job) {
      return null;
    }

    await this.drizzle.db
      .update(jobs)
      .set({
        status: "pending",
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
        workerInstanceId: null,
        heartbeatAt: null,
      })
      .where(eq(jobs.id, id));

    return this.getJob(id);
  }

  async claimNextJob(): Promise<ApiJobRecord | null> {
    const pendingJobs = await this.drizzle.db
      .select()
      .from(jobs)
      .where(eq(jobs.status, "pending"))
      .orderBy(asc(jobs.createdAt))
      .limit(50);

    for (const job of pendingJobs) {
      if (job.batchId) {
        const [batch] = await this.drizzle.db
          .select()
          .from(jobBatches)
          .where(eq(jobBatches.id, job.batchId))
          .limit(1);
        if (!batch) {
          continue;
        }
        if (batch.mode === "sequential") {
          const [{ count: running }] = await this.drizzle.db
            .select({ count: sql<number>`count(*)` })
            .from(jobs)
            .where(and(eq(jobs.batchId, job.batchId), inArray(jobs.status, ACTIVE_JOB_STATUS_VALUES)));
          if (running > 0) {
            continue;
          }

          if (job.sequenceIndex) {
            const [{ count: earlier }] = await this.drizzle.db
              .select({ count: sql<number>`count(*)` })
              .from(jobs)
              .where(
                and(
                  eq(jobs.batchId, job.batchId),
                  lt(jobs.sequenceIndex, job.sequenceIndex),
                  notInArray(jobs.status, ["completed", "failed"]),
                ),
              );
            if (earlier > 0) {
              continue;
            }
          }
        }
      }

      const now = nowIso();
      const updated = await this.drizzle.db
        .update(jobs)
        .set({
          status: "starting",
          startedAt: now,
          workerInstanceId: RUNTIME_INSTANCE_ID,
          heartbeatAt: now,
        })
        .where(and(eq(jobs.id, job.id), eq(jobs.status, "pending")))
        .run();
      if (updated.changes === 1) {
        if (job.batchId) {
          await this.drizzle.db
            .update(jobBatches)
            .set({ status: "running", updatedAt: now })
            .where(and(eq(jobBatches.id, job.batchId), eq(jobBatches.status, "pending")));
        }
        return this.getJob(job.id);
      }
    }

    return null;
  }

  async heartbeatOwnedJobs(jobIds: Iterable<string>): Promise<void> {
    const ids = Array.from(new Set(Array.from(jobIds, id => String(id || "").trim()).filter(Boolean)));
    if (ids.length === 0) {
      return;
    }

    await this.drizzle.db
      .update(jobs)
      .set({ heartbeatAt: nowIso() })
      .where(and(
        inArray(jobs.id, ids),
        eq(jobs.workerInstanceId, RUNTIME_INSTANCE_ID),
        inArray(jobs.status, ACTIVE_JOB_STATUS_VALUES),
      ))
      .run();
  }

  async executeJob(job: Pick<JobRow, "id" | "mode" | "payloadJson">): Promise<AutomationRunResult> {
    const payload = parsePayload(job.payloadJson);
    const config = await this.resolveAutomationConfig(payload.providerId);
    const explicitStartUrl = String(payload.startUrl || "").trim();
    let activeRunId = "";
    if (payload.providerId) {
      config.providerId = normalizeProviderId(payload.providerId);
    }
    if (payload.providerFlow) {
      config.providerFlow = normalizeProviderFlow(payload.providerFlow);
    }
    if (payload.oauthMailboxOnly) {
      config.mail.provider = "oauth-mailpool";
    }
    if (explicitStartUrl) {
      config.startUrl = explicitStartUrl;
    }
    const requestedMode: AutomationSourceMode = job.mode === "oauth-only" || payload.oauthOnly ? "oauth-only" : "run";
    let preflightRun: { runId: string; artifactsDir: string; startedAt: string } | undefined;
    try {
      const resolvedProvider = this.providers.resolve(config);
      const sourceDriver = resolvedProvider.driver;
      const defaultStartUrl = String(sourceDriver.defaultStartUrl || "").trim();
      config.startUrl = explicitStartUrl || defaultStartUrl;
      const sourceMode = sourceDriver.resolveJobMode?.(payload, config, requestedMode) ?? requestedMode;
      const oauthOnly = sourceMode === "oauth-only";
      if (sourceDriver.supportsJobPayload?.(payload, sourceMode) === false) {
        return this.buildFailedResult(
          job,
          new Error(`Provider ${resolvedProvider.manifest.id} 不支持该任务类型: flow=${resolvedProvider.flow.id}, mode=${sourceMode}`),
          config,
        );
      }
      const currentRun = await this.createStartingRun(job.id, config);
      preflightRun = currentRun;
      activeRunId = currentRun.runId;
      appendRunLogEvent(this.drizzle.db, currentRun.runId, {
        timestamp: currentRun.startedAt,
        level: "info",
        emoji: "▶️",
        message: "运行准备开始",
        meta: {
          jobId: job.id,
          mode: oauthOnly ? "oauth-only" : "run",
          startUrl: config.startUrl,
        },
      }, -1);
      await appendSequencedRunEvent(this.drizzle.db, {
        runId: currentRun.runId,
        eventType: "status",
        timestamp: currentRun.startedAt,
        level: "info",
        emoji: "▶️",
        message: "运行准备开始",
        meta: {
          jobId: job.id,
          mode: oauthOnly ? "oauth-only" : "run",
          startUrl: config.startUrl,
        },
      });
      let selectedProxy: (NodeProxySelection & { mode: "new" | "reuse" }) | null = null;
      const logSelectedProxy = async (
        selection: NodeProxySelection | null,
        mode: "new" | "reuse",
        binding: "run" | "phone",
      ) => {
        if (!selection) {
          return;
        }
        selectedProxy = {
          ...selection,
          mode,
        };
        const proxySwitchedAt = nowIso();
        const proxySelectors = Array.isArray(selection.selectors) && selection.selectors.length > 0
          ? selection.selectors.join(", ")
          : selection.selector;
        const proxyModeText = binding === "phone"
          ? mode === "reuse" ? "手机号绑定节点已恢复" : "手机号已绑定新节点"
          : mode === "reuse" ? "本次运行绑定节点已恢复" : "本次运行已绑定新节点";
        const proxyMessage = `${proxyModeText} [${proxySelectors}]: ${selection.node} (${selection.delayMs}ms，可用 ${selection.availableNodes}/${selection.testedNodes})`;
        appendRunLogEvent(this.drizzle.db, currentRun.runId, {
          timestamp: proxySwitchedAt,
          level: "info",
          emoji: "🌐",
          message: proxyMessage,
          meta: selectedProxy ?? {},
        }, -2);
        await appendSequencedRunEvent(this.drizzle.db, {
          runId: currentRun.runId,
          eventType: "status",
          timestamp: proxySwitchedAt,
          level: "info",
          emoji: "🌐",
          message: proxyMessage,
          meta: selectedProxy ?? {},
        });
      };
      const logNodeProxyFailure = async (
        error: unknown,
        meta: Record<string, unknown> = {},
        blocking = false,
      ) => {
        const timestamp = nowIso();
        const message = blocking
          ? "Provider 要求代理，节点切换失败，任务已阻断"
          : "节点代理切换失败，跳过本轮代理切换继续任务";
        const eventMeta = {
          message: formatError(error),
          ...meta,
        };
        appendRunLogEvent(this.drizzle.db, currentRun.runId, {
          timestamp,
          level: "warn",
          emoji: "⚠️",
          message,
          meta: eventMeta,
        }, -3);
        await appendSequencedRunEvent(this.drizzle.db, {
          runId: currentRun.runId,
          eventType: "status",
          timestamp,
          level: "warn",
          emoji: "⚠️",
          message,
          meta: eventMeta,
        });
      };
      const proxyRequired = resolvedProvider.manifest.capabilities.proxyPolicy === "required";
      if (proxyRequired && !this.nodeProxy) {
        throw new Error(`Provider ${resolvedProvider.manifest.id} 要求节点代理，但代理服务未装配`);
      }
      if (this.nodeProxy && (proxyRequired || oauthOnly || config.sms.provider === "none")) {
        try {
          const selection = await this.nodeProxy.activateRandomNode(config.providerId);
          if (proxyRequired && !selection) {
            throw new Error("节点代理未启用或没有可选择节点");
          }
          await logSelectedProxy(selection, "new", "run");
        } catch (error) {
          await logNodeProxyFailure(error, {
            phase: "pre_start",
            smsProvider: config.sms.provider,
            providerId: resolvedProvider.manifest.id,
          }, proxyRequired);
          if (proxyRequired) {
            throw error;
          }
        }
      }
      const result = await this.automation.runOnce({
        config,
        oauthOnly,
        sourceAccountId: payload.sourceAccountId,
        smsActivationReservationId: payload.smsActivationReservation?.reservationId,
        runId: currentRun.runId,
        artifactsDir: currentRun.artifactsDir,
        onStart: async (meta) => {
          activeRunId = meta.runId;
          await this.upsertRunningRun(job.id, meta);
          await syncRunLogEvents(this.drizzle.db, meta.runId, meta.logs);
          await appendSequencedRunEvent(this.drizzle.db, {
            runId: meta.runId,
            eventType: "status",
            timestamp: meta.startedAt,
            level: "info",
            emoji: "▶️",
            message: "运行开始",
            meta: {
              jobId: job.id,
              mode: meta.mode,
              email: meta.email,
              finalUrl: meta.finalUrl,
              nodeProxy: selectedProxy,
            },
          });
          await appendSequencedRunEvent(this.drizzle.db, {
            runId: meta.runId,
            eventType: "browser",
            timestamp: meta.startedAt,
            level: "success",
            emoji: "🧭",
            message: "浏览器已连接",
            meta: {
              lifecycleState: meta.browser.lifecycleState ?? "open",
              debugPort: meta.browser.debugPort ?? null,
              browserVersion: meta.browser.browserVersion ?? "",
            },
          });
        },
        onBrowserStateChange: async (meta) => {
          await this.updateRunBrowserState(meta.runId, meta.browser);
          await appendSequencedRunEvent(this.drizzle.db, {
            runId: meta.runId,
            eventType: "browser",
            timestamp: meta.changedAt,
            level: meta.browser.lifecycleState === "closed" ? "warn" : "info",
            emoji: meta.browser.lifecycleState === "closed" ? "⚠️" : "🧭",
            message: meta.browser.lifecycleState === "closed" ? "浏览器已关闭" : "浏览器状态变更",
            meta: {
              lifecycleState: meta.browser.lifecycleState ?? null,
              reason: meta.reason ?? meta.browser.closeReason ?? null,
              debugPort: meta.browser.debugPort ?? null,
            },
          });
        },
        onLog: async ({ entry, index }) => {
          if (!activeRunId) {
            return;
          }
          appendRunLogEvent(this.drizzle.db, activeRunId, entry, index);
          const stepEvent = deriveStepEventFromLogEntry(entry);
          if (stepEvent) {
            await appendSequencedRunEvent(this.drizzle.db, {
              runId: activeRunId,
              eventType: "step",
              timestamp: entry.timestamp,
              level: entry.level,
              emoji: stepEvent.emoji,
              message: stepEvent.message,
              meta: stepEvent.meta,
            });
          }
        },
        onEvent: async (event) => {
          await appendSequencedRunEvent(this.drizzle.db, {
            runId: event.runId,
            eventType: normalizeRunEventType(event.eventType),
            timestamp: event.timestamp,
            level: event.level,
            emoji: event.emoji,
            message: event.message,
            meta: event.meta,
          });
        },
        onSmsActivationReady: async (activation) => {
          if (!this.nodeProxy) {
            return null;
          }
          const existingNode = String(activation.existingNodeProxy || "").trim();
          try {
            if (existingNode && await this.nodeProxy.isNodeSelected(existingNode, config.providerId)) {
              const restored = await this.nodeProxy.activateNode(existingNode, config.providerId);
              await logSelectedProxy(restored, "reuse", "phone");
              return restored ? { ...restored, mode: "reuse" } : null;
            }

            const next = await this.nodeProxy.activateRandomNode(config.providerId);
            if (next) {
              await activation.setNodeProxy(next.node);
              await logSelectedProxy(next, "new", "phone");
              return { ...next, mode: "new" };
            }
          } catch (error) {
            await logNodeProxyFailure(error, {
              phase: "sms_activation_ready",
              provider: activation.provider,
              activationId: activation.activationId,
              isNewActivation: activation.isNewActivation,
              requestedAnotherSms: activation.requestedAnotherSms,
              round: activation.round,
              existingNodeProxy: existingNode || null,
            });
          }
          return null;
        },
      });
      await syncRunLogEvents(this.drizzle.db, result.runId, result.logs ?? []);
      return result;
    } catch (error) {
      return this.buildFailedResult(job, error, config, preflightRun);
    }
  }

  async stopActiveJobs(): Promise<{ stoppedRuns: number; stoppedJobs: number }> {
    const stoppedRuns = await this.automation.stopAllActiveRuns("manual-stop");
    const now = nowIso();
    const { runningRunIds, stoppedJobs } = await this.failOpenRuntimeRecords("任务已停止", now);

    for (const runId of runningRunIds) {
      await appendSequencedRunEvent(this.drizzle.db, {
        runId,
        eventType: "status",
        timestamp: now,
        level: "warn",
        emoji: "🛑",
        message: "运行已手动停止",
        meta: {
          reason: "manual-stop",
        },
      });
    }
    return { stoppedRuns, stoppedJobs };
  }

  async stopRuntime(): Promise<{
    ok: boolean;
    stoppedRuns: number;
    stoppedJobs: number;
    activeJobs: ApiJobRecord[];
    worker: WorkerRuntimeSnapshot;
    reachedIdle: boolean;
  }> {
    const worker = await this.getWorkerSnapshot();
    const result = await this.stopActiveJobs();
    const reachedIdle = await this.waitForActiveJobs(false);
    const activeJobs = await this.listActiveJobs();
    return {
      ok: reachedIdle,
      ...result,
      activeJobs,
      worker: {
        intervalMs: worker.intervalMs,
      },
      reachedIdle,
    };
  }

  async completeJob(
    job: Pick<JobRow, "id" | "batchId"> & Partial<Pick<JobRow, "payloadJson">>,
    result: AutomationRunResult,
  ): Promise<void> {
    await this.confirmSmsBindingSuccess(result);
    let sourceAccountId = "";
    if (result.sourceCredentialSnapshot) {
      const saved = await this.providers.saveCredential(result.sourceCredentialSnapshot);
      sourceAccountId = saved.sourceAccountId;
    }
    this.drizzle.db.transaction((tx) => {
      tx
        .update(jobs)
        .set({
          status: "completed",
          finishedAt: result.finishedAt,
          runId: result.runId,
          artifactsDir: result.artifactsDir,
          finalUrl: result.finalUrl,
          errorText: null,
        })
        .where(eq(jobs.id, job.id))
        .run();

      if (result.accountSnapshot) {
        this.upsertAccount(result.accountSnapshot, result, tx);
      }
      this.upsertRun(job.id, result, tx);

      if (job.batchId) {
        this.updateBatchProgress(job.batchId, tx);
      }
    });
    await syncRunLogEvents(this.drizzle.db, result.runId, result.logs ?? []);
    await appendSequencedRunEvent(this.drizzle.db, {
      runId: result.runId,
      eventType: "status",
      timestamp: result.finishedAt,
      level: "success",
      emoji: "✅",
      message: "运行完成",
      meta: {
        status: result.status,
        finalUrl: result.finalUrl ?? null,
        email: result.email,
      },
    });

    await this.tryDeliverProviderCredential(job.payloadJson, result, sourceAccountId);

    const sub2ApiStatus = await this.tryUploadSub2ApiAccount(result);
    if (sub2ApiStatus) {
      await this.persistUploadOutcome(result, sub2ApiStatus);
    }
    const cprImportStatus = await this.tryImportCprAccount(result);
    if (cprImportStatus) {
      await this.persistUploadOutcome(result, cprImportStatus);
    }
    if (job.batchId) {
      await this.replenishSmsBindingBatch(job.batchId);
    }
    await syncRunLogEvents(this.drizzle.db, result.runId, result.logs ?? []);
  }

  async warnJob(job: Pick<JobRow, "id" | "batchId">, result: AutomationRunResult): Promise<void> {
    const persistedErrorText = result.error ?? "";
    this.drizzle.db.transaction((tx) => {
      tx
        .update(jobs)
        .set({
          status: "completed",
          finishedAt: result.finishedAt,
          runId: result.runId,
          artifactsDir: result.artifactsDir,
          finalUrl: result.finalUrl,
          errorText: persistedErrorText,
        })
        .where(eq(jobs.id, job.id))
        .run();

      this.upsertRun(job.id, result, tx);

      if (job.batchId) {
        this.updateBatchProgress(job.batchId, tx);
      }
    });
    await syncRunLogEvents(this.drizzle.db, result.runId, result.logs ?? []);
    await appendSequencedRunEvent(this.drizzle.db, {
      runId: result.runId,
      eventType: "status",
      timestamp: result.finishedAt,
      level: "warn",
      emoji: "⚠️",
      message: "运行警告结束",
      meta: {
        status: result.status,
        error: result.error ?? null,
        finalUrl: result.finalUrl ?? null,
        email: result.email,
      },
    });

    if (job.batchId) {
      await this.replenishSmsBindingBatch(job.batchId);
    }
    await syncRunLogEvents(this.drizzle.db, result.runId, result.logs ?? []);
  }

  async failJob(
    job: Pick<JobRow, "id" | "batchId"> & Partial<Pick<JobRow, "payloadJson">>,
    result: AutomationRunResult,
  ): Promise<void> {
    const mailboxPoolExhausted = isMailboxPoolExhausted(result.error);
    const smsProviderNoBalance = isSmsProviderNoBalance(result.error);
    const providerId = providerScopeFromPayload(job.payloadJson);
    const persistedResult = mailboxPoolExhausted ? buildMailboxPoolEmptyWarningResult(result) : result;
    const persistedErrorText = persistedResult.error ?? "";
    this.drizzle.db.transaction((tx) => {
      tx
        .update(jobs)
        .set({
          status: "failed",
          finishedAt: result.finishedAt,
          runId: result.runId,
          artifactsDir: result.artifactsDir,
          finalUrl: result.finalUrl,
          errorText: persistedErrorText,
        })
        .where(eq(jobs.id, job.id))
        .run();

      this.upsertRun(job.id, persistedResult, tx);

      if (job.batchId) {
        this.updateBatchProgress(job.batchId, tx);
      }
    });
    await syncRunLogEvents(this.drizzle.db, persistedResult.runId, persistedResult.logs ?? []);
    await appendSequencedRunEvent(this.drizzle.db, {
      runId: persistedResult.runId,
      eventType: "status",
      timestamp: persistedResult.finishedAt,
      level: mailboxPoolExhausted ? "warn" : "error",
      emoji: mailboxPoolExhausted ? "📭" : "❌",
      message: mailboxPoolExhausted ? MAILBOX_POOL_EMPTY_WARNING : "运行失败",
      meta: {
        status: persistedResult.status,
        error: persistedResult.error ?? null,
        finalUrl: persistedResult.finalUrl ?? null,
      },
    });
    await this.pauseRuntimeForTerminalMailboxIssue(result.error, {
      runId: persistedResult.runId,
      providerId,
    });
    if (smsProviderNoBalance) {
      await this.pauseRuntimeForSmsProviderNoBalance(result.error, persistedResult.runId, providerId);
    }
    if (job.batchId && !smsProviderNoBalance) {
      await this.replenishSmsBindingBatch(job.batchId);
    }
  }

  async failJobPersistence(job: Pick<JobRow, "id" | "batchId">, result: AutomationRunResult, error: unknown): Promise<void> {
    const finishedAt = nowIso();
    const message = `${PERSISTENCE_ERROR_PREFIX}: ${formatError(error)}`;
    const failedResult = {
      ...result,
      status: "failed" as const,
      finishedAt,
      result: mergeErrorInfoIntoResult(result.result, message) ?? undefined,
      error: message,
    };

    this.drizzle.db.transaction((tx) => {
      tx
        .update(jobs)
        .set({
          status: "failed",
          finishedAt,
          runId: failedResult.runId,
          artifactsDir: failedResult.artifactsDir,
          finalUrl: failedResult.finalUrl,
          errorText: message,
        })
        .where(eq(jobs.id, job.id))
        .run();

      this.upsertRun(job.id, failedResult, tx);

      if (job.batchId) {
        this.updateBatchProgress(job.batchId, tx);
      }
    });
    await syncRunLogEvents(this.drizzle.db, failedResult.runId, failedResult.logs ?? []);
    await appendSequencedRunEvent(this.drizzle.db, {
      runId: failedResult.runId,
      eventType: "status",
      timestamp: failedResult.finishedAt,
      level: "error",
      emoji: "❌",
      message: "运行持久化失败",
      meta: {
        status: failedResult.status,
        error: message,
      },
    });
    if (job.batchId) {
      await this.replenishSmsBindingBatch(job.batchId);
    }
  }

  private async pauseRuntimeForTerminalMailboxIssue(
    errorText: string | null | undefined,
    options: { runId?: string; providerId?: RuntimeProviderScope } = {},
  ): Promise<void> {
    const detail = String(errorText || "").trim();
    const providerId = options.providerId ?? "openai";
    if (isMailboxPoolExhausted(detail)) {
      await this.pauseRuntimeForMailboxPoolExhausted(detail, providerId);
      return;
    }
    if (isMailProviderConfigInvalid(detail)) {
      await this.pauseRuntimeForMailProviderConfigInvalid(detail, options.runId, providerId);
      return;
    }
  }

  private async pauseRuntimeForMailboxPoolExhausted(
    detail: string,
    providerId: RuntimeProviderScope,
  ): Promise<void> {
    await this.automation.stopAllActiveRuns("mailpool-exhausted");

    const now = nowIso();
    await this.disableRuntimeScheduleForMailboxPoolEmpty(now, providerId);
    const { runningRunIds } = await this.failOpenRuntimeRecords(MAILBOX_POOL_EMPTY_WARNING, now, {
      runStatus: "warning",
    });

    for (const runId of runningRunIds) {
      await appendSequencedRunEvent(this.drizzle.db, {
        runId,
        eventType: "status",
        timestamp: now,
        level: "warn",
        emoji: "📭",
        message: MAILBOX_POOL_EMPTY_WARNING,
        meta: {
          reason: "mailpool-exhausted",
          error: MAILBOX_POOL_EMPTY_WARNING,
          sourceError: detail,
        },
      });
    }
  }

  private async pauseRuntimeForMailProviderConfigInvalid(
    detail: string,
    currentRunId: string | undefined,
    providerId: RuntimeProviderScope,
  ): Promise<void> {
    const now = nowIso();
    await this.disableRuntimeScheduleForTerminalMailboxIssue("mail-provider-config-invalid", now, providerId);
    const { runningRunIds } = await this.failOpenRuntimeRecords(detail, now);

    const targetRunIds = Array.from(new Set([
      ...runningRunIds,
      String(currentRunId || "").trim(),
    ].filter(Boolean)));

    for (const runId of targetRunIds) {
      await appendSequencedRunEvent(this.drizzle.db, {
        runId,
        eventType: "status",
        timestamp: now,
        level: "error",
        emoji: "🧩",
        message: "邮箱通道配置错误，已暂停定时任务",
        meta: {
          reason: "mail-provider-config-invalid",
          error: detail,
        },
      });
    }
  }

  private async pauseRuntimeForSmsProviderNoBalance(
    detail: string | null | undefined,
    currentRunId: string | undefined,
    providerId: RuntimeProviderScope,
  ): Promise<void> {
    await this.automation.stopAllActiveRuns("sms-provider-no-balance");

    const now = nowIso();
    await this.disableRuntimeScheduleForTerminalIssue("sms-provider-no-balance", now, providerId);
    const { runningRunIds } = await this.failOpenRuntimeRecords(SMS_PROVIDER_NO_BALANCE_WARNING, now);

    const targetRunIds = Array.from(new Set([
      ...runningRunIds,
      String(currentRunId || "").trim(),
    ].filter(Boolean)));

    for (const runId of targetRunIds) {
      await appendSequencedRunEvent(this.drizzle.db, {
        runId,
        eventType: "status",
        timestamp: now,
        level: "error",
        emoji: "💸",
        message: SMS_PROVIDER_NO_BALANCE_WARNING,
        meta: {
          reason: "sms-provider-no-balance",
          error: SMS_PROVIDER_NO_BALANCE_WARNING,
          sourceError: detail,
        },
      });
    }
  }

  private async disableRuntimeScheduleForTerminalMailboxIssue(
    skippedReason: "mailbox-pool-empty" | "mail-provider-config-invalid",
    updatedAt: string,
    providerId: RuntimeProviderScope,
  ): Promise<void> {
    await this.disableRuntimeScheduleForTerminalIssue(skippedReason, updatedAt, providerId);
  }

  private async disableRuntimeScheduleForTerminalIssue(
    skippedReason: "mailbox-pool-empty" | "mail-provider-config-invalid" | "sms-provider-no-balance",
    updatedAt: string,
    providerId: RuntimeProviderScope,
  ): Promise<void> {
    const scheduleKey = providerScopedSettingKey(RUNTIME_SCHEDULE_SETTINGS_KEY, providerId);
    const cursorKey = providerScopedSettingKey(RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY, providerId);
    const fallback = {
      ...defaultRuntimeScheduleConfig(),
      providerId,
      providerFlow: providerId === "openai" ? "codex-oauth" as const : "oauth-only" as const,
    };
    const schedule = normalizeRuntimeScheduleConfig(
      await this.settings.getJson(
        scheduleKey,
        fallback,
      ),
    );
    if (schedule.enabled) {
      await this.settings.setJson(scheduleKey, {
        ...schedule,
        enabled: false,
      });
    }
    const cursor = await this.settings.getJson(
      cursorKey,
      {
        lastSlotKey: "",
        pendingSlotKey: "",
        scheduledAt: "",
        nextAdvanceMs: 0,
        skippedReason: "",
        updatedAt: "",
      },
    );
    await this.settings.setJson(cursorKey, {
      ...cursor,
      pendingSlotKey: "",
      nextAdvanceMs: 0,
      skippedReason,
      updatedAt,
    });
  }

  private async disableRuntimeScheduleForMailboxPoolEmpty(
    updatedAt: string,
    providerId: RuntimeProviderScope,
  ): Promise<void> {
    await this.disableRuntimeScheduleForTerminalMailboxIssue("mailbox-pool-empty", updatedAt, providerId);
  }

  private async failOpenRuntimeRecords(
    errorText: string,
    finishedAt: string,
    options: { runStatus?: "failed" | "warning" } = {},
  ): Promise<{ runningRunIds: string[]; stoppedJobs: number }> {
    await this.cancelSmsActivationReservationsForOpenJobs("open-runtime-records-failed");

    const runningRunRows = await this.drizzle.db
      .select({ id: runs.id })
      .from(runs)
      .where(eq(runs.status, "running"));

    const stoppedJobs = await this.drizzle.db
      .update(jobs)
      .set({
        status: "failed",
        finishedAt,
        errorText,
      })
      .where(sql`${jobs.status} in ('pending', 'starting', 'running')`)
      .run();

    await this.drizzle.db
      .update(runs)
      .set({
        status: options.runStatus ?? "failed",
        finishedAt,
        errorText,
      })
      .where(eq(runs.status, "running"))
      .run();

    await this.drizzle.db
      .update(jobBatches)
      .set({
        status: "failed",
        updatedAt: finishedAt,
      })
      .where(sql`${jobBatches.status} in ('pending', 'running')`)
      .run();

    return {
      runningRunIds: runningRunRows.map(run => run.id),
      stoppedJobs: extractAffectedRows(stoppedJobs),
    };
  }

  private upsertRun(jobId: string, result: AutomationRunResult, db: PersistDb = this.drizzle.db): void {
    const mergedBrowser = this.getMergedBrowserInfo(result.runId, result.browser);
    const runValues = {
      jobId,
      status: result.status,
      startedAt: result.startedAt,
      finishedAt: result.finishedAt,
      email: result.email,
      finalUrl: result.finalUrl ?? null,
      artifactsDir: result.artifactsDir,
      browserJson: serializeBrowserSummary(mergedBrowser),
      resultJson: serializeResultSummary(result.result),
      errorText: result.error ?? null,
      logsJson: serializeLogSummary(result.logs),
    };
    const updated = db
      .update(runs)
      .set(runValues)
      .where(eq(runs.id, result.runId))
      .run();
    if (updated.changes > 0) {
      db
        .update(jobs)
        .set({ runId: result.runId })
        .where(eq(jobs.id, jobId))
        .run();
      return;
    }
    db
      .insert(runs)
      .values({
        id: result.runId,
        ...runValues,
      })
      .onConflictDoUpdate({
        target: runs.id,
        set: runValues,
      })
      .run();

    db
      .update(jobs)
      .set({ runId: result.runId })
      .where(eq(jobs.id, jobId))
      .run();
  }

  private async upsertRunningRun(
    jobId: string,
    meta: {
      runId: string;
      artifactsDir: string;
      email: string;
      browser: BrowserInfo;
      startedAt: string;
      finalUrl: string;
      mode: "run" | "oauth-only";
      logs: LoggerEntry[];
    },
  ): Promise<void> {
    const mergedBrowser = this.getMergedBrowserInfo(meta.runId, meta.browser);
    const runValues = {
      jobId,
      status: "running" as const,
      startedAt: meta.startedAt,
      finishedAt: meta.startedAt,
      email: meta.email,
      finalUrl: meta.finalUrl ?? null,
      artifactsDir: meta.artifactsDir,
      browserJson: serializeBrowserSummary(mergedBrowser),
      resultJson: null,
      errorText: null,
      logsJson: serializeLogSummary(meta.logs),
    };
    await this.drizzle.db
      .insert(runs)
      .values({
        id: meta.runId,
        ...runValues,
      })
      .onConflictDoUpdate({
        target: runs.id,
        set: runValues,
      });

    await this.drizzle.db
      .update(jobs)
      .set({
        status: "running",
        runId: meta.runId,
        artifactsDir: meta.artifactsDir,
      })
      .where(and(eq(jobs.id, jobId), inArray(jobs.status, ACTIVE_JOB_STATUS_VALUES)))
      .run();
  }

  private async createStartingRun(
    jobId: string,
    config: AutomationConfig,
  ): Promise<{ runId: string; artifactsDir: string; startedAt: string }> {
    const runId = createRunId();
    const startedAt = nowIso();
    const artifactsDir = path.join(config.package.artifactsDir, runId);
    ensureRetainedRuntimeDirectory(config.package.artifactsDir, artifactsDir);
    const browser = buildPendingBrowserSummary(config);
    await this.drizzle.db
      .insert(runs)
      .values({
        id: runId,
        jobId,
        status: "running",
        startedAt,
        finishedAt: startedAt,
        email: "",
        finalUrl: config.startUrl || null,
        artifactsDir,
        browserJson: serializeBrowserSummary(browser),
        resultJson: null,
        errorText: null,
        logsJson: "[]",
      })
      .onConflictDoUpdate({
        target: runs.id,
        set: {
          jobId,
          status: "running",
          startedAt,
          finishedAt: startedAt,
          email: "",
          finalUrl: config.startUrl || null,
          artifactsDir,
          browserJson: serializeBrowserSummary(browser),
          resultJson: null,
          errorText: null,
          logsJson: "[]",
        },
      });

    await this.drizzle.db
      .update(jobs)
      .set({
        status: "running",
        runId,
        artifactsDir,
      })
      .where(and(eq(jobs.id, jobId), inArray(jobs.status, ACTIVE_JOB_STATUS_VALUES)))
      .run();

    return { runId, artifactsDir, startedAt };
  }

  private async updateRunBrowserState(runId: string, browser: BrowserInfo): Promise<void> {
    const [run] = await this.drizzle.db
      .select({ browserJson: runs.browserJson })
      .from(runs)
      .where(eq(runs.id, runId))
      .limit(1);

    if (!run) {
      return;
    }

    const mergedBrowser = mergeBrowserInfo(parseBrowserInfo(run.browserJson), browser);
    await this.drizzle.db
      .update(runs)
      .set({ browserJson: serializeBrowserSummary(mergedBrowser) })
      .where(eq(runs.id, runId));
  }

  async reconcileRuntimeState(executingJobIdsInput: Iterable<string> = []): Promise<void> {
    const executingJobIds = new Set(Array.from(
      executingJobIdsInput,
      id => String(id || "").trim(),
    ).filter(Boolean));
    await this.reconcileStaleStartingJobs(executingJobIds);
    await this.reconcileStaleRunningRuns(executingJobIds);
  }

  private async reconcileStaleStartingJobs(executingJobIds: ReadonlySet<string>): Promise<void> {
    const startingJobs = await this.drizzle.db
      .select()
      .from(jobs)
      .where(eq(jobs.status, "starting"));
    const now = Date.now();

    for (const job of startingJobs) {
      if (executingJobIds.has(job.id) || hasFreshWorkerHeartbeat(job.workerInstanceId, job.heartbeatAt, now)) {
        continue;
      }
      const startedAt = Date.parse(String(job.startedAt || ""));
      if (!Number.isFinite(startedAt) || now - startedAt < STARTING_JOB_TIMEOUT_MS) {
        continue;
      }
      await this.failStaleJob(job, STALE_START_ERROR);
    }
  }

  private async reconcileStaleRunningRuns(executingJobIds: ReadonlySet<string>): Promise<void> {
    const runningRuns = await this.drizzle.db
      .select({
        run: runs,
        workerInstanceId: jobs.workerInstanceId,
        heartbeatAt: jobs.heartbeatAt,
      })
      .from(runs)
      .leftJoin(jobs, eq(runs.jobId, jobs.id))
      .where(eq(runs.status, "running"));
    const activeRunIds = new Set(this.automation.getActiveRunIds());
    const now = Date.now();

    for (const candidate of runningRuns) {
      const run = candidate.run;
      if (activeRunIds.has(run.id)) {
        continue;
      }
      if (run.jobId && executingJobIds.has(run.jobId)) {
        continue;
      }
      if (hasFreshWorkerHeartbeat(candidate.workerInstanceId, candidate.heartbeatAt, now)) {
        continue;
      }

      const startedAt = Date.parse(String(run.startedAt || ""));
      if (Number.isFinite(startedAt) && now - startedAt < RUNNING_RECONCILE_GRACE_MS) {
        continue;
      }
      if (hasRecentRunArtifactActivity(run.artifactsDir, now)) {
        continue;
      }

      const browser = parseBrowserInfo(run.browserJson);
      if (isPreBrowserRun(browser)) {
        if (!Number.isFinite(startedAt) || now - startedAt < STARTING_JOB_TIMEOUT_MS) {
          continue;
        }
        await this.failStaleRun(run, browser, STALE_START_ERROR, "reconciled-pre-browser-timeout");
        continue;
      }
      const debugPort = Number(browser.debugPort || 0);
      if (debugPort > 0 && await isDebugBrowserAlive(debugPort)) {
        continue;
      }

      await this.failStaleRun(run, browser, STALE_BROWSER_ERROR, "reconciled-missing-browser");
    }
  }

  private async waitForActiveJobs(expectedActive: boolean): Promise<boolean> {
    const deadline = Date.now() + RUNTIME_TRANSITION_TIMEOUT_MS;

    while (Date.now() < deadline) {
      const activeJobs = await this.listActiveJobs();
      const isActive = activeJobs.length > 0;
      if (expectedActive ? isActive : !isActive) {
        return true;
      }
      await delay(RUNTIME_TRANSITION_POLL_MS);
    }

    const activeJobs = await this.listActiveJobs();
    return expectedActive ? activeJobs.length > 0 : activeJobs.length === 0;
  }

  private async failStaleRun(
    run: typeof runs.$inferSelect,
    browser: Partial<BrowserInfo>,
    errorText = STALE_BROWSER_ERROR,
    closeReason = "reconciled-missing-browser",
  ): Promise<void> {
    const now = nowIso();
    const mergedBrowser = mergeBrowserInfo(browser, {
      lifecycleState: "closed",
      closedAt: now,
      closeReason,
    });

    await this.drizzle.db
      .update(runs)
      .set({
        status: "failed",
        finishedAt: now,
        errorText,
        browserJson: serializeBrowserSummary(mergedBrowser),
      })
      .where(eq(runs.id, run.id));
    await appendSequencedRunEvent(this.drizzle.db, {
      runId: run.id,
      eventType: "browser",
      timestamp: now,
      level: "warn",
      emoji: "⚠️",
      message: "浏览器状态已回收",
      meta: {
        lifecycleState: "closed",
        reason: closeReason,
      },
    });
    await appendSequencedRunEvent(this.drizzle.db, {
      runId: run.id,
      eventType: "status",
      timestamp: now,
      level: "error",
      emoji: "❌",
      message: "运行因浏览器失联被回收",
      meta: {
        error: errorText,
      },
    });

    if (!run.jobId) {
      return;
    }

    const [job] = await this.drizzle.db.select().from(jobs).where(eq(jobs.id, run.jobId)).limit(1);
    if (!job) {
      return;
    }
    await this.failStaleJob(job, errorText, now);
  }

  private async failStaleJob(job: JobRow, errorText: string, finishedAt = nowIso()): Promise<void> {
    await this.cancelSmsActivationReservationFromPayload(job.payloadJson, "stale-job");

    await this.drizzle.db
      .update(jobs)
      .set({
        status: "failed",
        finishedAt,
        errorText,
      })
      .where(and(eq(jobs.id, job.id), inArray(jobs.status, ACTIVE_JOB_STATUS_VALUES)));

    if (!job.batchId) {
      return;
    }

    const pendingBatchJobs = await this.drizzle.db
      .select({ payloadJson: jobs.payloadJson })
      .from(jobs)
      .where(and(eq(jobs.batchId, job.batchId), eq(jobs.status, "pending")));
    for (const pendingJob of pendingBatchJobs) {
      await this.cancelSmsActivationReservationFromPayload(pendingJob.payloadJson, "stale-batch");
    }

    await this.drizzle.db
      .update(jobs)
      .set({
        status: "failed",
        finishedAt,
        errorText,
      })
      .where(and(eq(jobs.batchId, job.batchId), eq(jobs.status, "pending")));

    await this.drizzle.db
      .update(jobBatches)
      .set({
        status: "failed",
        updatedAt: finishedAt,
      })
      .where(eq(jobBatches.id, job.batchId));
  }

  private async cancelSmsActivationReservationsForOpenJobs(reason: string): Promise<void> {
    if (!this.smsProvider) {
      return;
    }
    const openJobs = await this.drizzle.db
      .select({ payloadJson: jobs.payloadJson })
      .from(jobs)
      .where(sql`${jobs.status} in ('pending', 'starting', 'running')`);
    for (const job of openJobs) {
      await this.cancelSmsActivationReservationFromPayload(job.payloadJson, reason);
    }
  }

  private async cancelSmsActivationReservationFromPayload(payloadJson: string | null | undefined, reason: string): Promise<void> {
    if (!this.smsProvider || !payloadJson) {
      return;
    }
    const reservationId = String(parsePayload(payloadJson).smsActivationReservation?.reservationId || "").trim();
    if (!reservationId) {
      return;
    }
    await this.smsProvider.cancelActivationReservation(reservationId, reason).catch(() => undefined);
  }

  private getMergedBrowserInfo(runId: string, browser: BrowserInfo): BrowserInfo {
    const run = this.drizzle.db
      .select({ browserJson: runs.browserJson })
      .from(runs)
      .where(eq(runs.id, runId))
      .limit(1)
      .get();
    return mergeBrowserInfo(parseBrowserInfo(run?.browserJson), browser);
  }

  private upsertAccount(
    record: AccountSnapshot,
    result: AutomationRunResult,
    db: PersistDb = this.drizzle.db,
  ): void {
    const now = nowIso();
    const source = normalizeAccountSource(record);
    const credentialType = normalizeAccountCredentialType(record, source);
    const refreshTokenPresent = Boolean(record.result.refreshTokenPresent);
    const baseValues = {
      runId: result.runId,
      email: record.input.email,
      password: source === "grok" ? "" : record.input.password,
      name: record.input.name,
      birthdate: record.input.birthdate,
      finalUrl: record.result.finalUrl,
      source,
      sourceAccountId: record.sourceAccountId || null,
      credentialType,
      credentialPresent: Boolean(record.result.credentialPresent ?? refreshTokenPresent),
      refreshTokenPresent,
      status: result.status,
      logsJson: serializeLogSummary(result.logs),
      errorText: result.error ?? null,
    };

    db
      .insert(accounts)
      .values({
        id: record.id,
        ...baseValues,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: accounts.id,
        set: {
          ...baseValues,
          updatedAt: now,
        },
      })
      .run();
  }

  private async tryImportCprAccount(
    result: AutomationRunResult,
  ): Promise<OpenAiDeliveryOutcome | null> {
    if (result.sourceCredentialSnapshot?.source && result.sourceCredentialSnapshot.source !== "openai") {
      return null;
    }
    if (result.accountSnapshot && !isOpenAiAccountSource(normalizeAccountSource(result.accountSnapshot))) {
      return null;
    }
    if (!this.cpr) {
      return null;
    }

    const rawConfig = await this.resolveAutomationConfig("openai").catch(() => null);
    if (!rawConfig) {
      return null;
    }

    const cprConfig = this.cpr.resolveConfig(rawConfig as unknown as Record<string, unknown>);
    const sourceCredential = result.sourceCredentialSnapshot;
    const importResult = sourceCredential?.kind === "agent-identity"
      ? await this.cpr.importOpenAiAgentIdentity({
        credential: toAgentIdentityDeliverySnapshot(result),
        config: cprConfig,
      })
      : result.tokenSnapshot
        ? await this.cpr.importOpenAiOAuth({
          credential: {
            accessToken: result.tokenSnapshot.accessToken,
            refreshToken: result.tokenSnapshot.refreshToken,
            idToken: result.tokenSnapshot.idToken,
            accountId: result.tokenSnapshot.accountId,
            email: result.tokenSnapshot.email,
          },
          config: cprConfig,
        })
        : null;
    if (!importResult) {
      return null;
    }

    if (!importResult.attempted) {
      return null;
    }

    const message = importResult.message;
    const status = importResult.syncStatus ?? (importResult.ok ? "uploaded" : "failed");
    this.appendRunLog(result, {
      level: importResult.ok ? "success" : "warn",
      emoji: importResult.ok ? "✅" : "⚠️",
      message: importResult.ok ? "CPR 导入成功" : "CPR 导入失败",
      meta: {
        credentialType: importResult.credentialKind,
        message,
        status,
      },
    });

    return { provider: "cpr", status, message };
  }

  private async tryDeliverProviderCredential(
    payloadJson: string | null | undefined,
    result: AutomationRunResult,
    sourceAccountId: string,
  ): Promise<void> {
    const snapshot = result.sourceCredentialSnapshot;
    const deliveryPolicy = parsePayload(String(payloadJson || "")).deliveryPolicy;
    if (
      !snapshot
      || snapshot.source !== "grok"
      || !sourceAccountId
      || (deliveryPolicy !== "sub2api" && deliveryPolicy !== "cpr")
    ) {
      return;
    }

    const targetLabel = deliveryPolicy === "cpr" ? "CPR" : "Sub2API";
    try {
      const delivery = await this.providers.deliverCredential({
        snapshot,
        sourceAccountId,
        target: deliveryPolicy,
      });
      this.appendRunLog(result, {
        level: delivery.ok ? "success" : "warn",
        emoji: delivery.ok ? "✅" : "⚠️",
        message: delivery.ok ? `${targetLabel} 交付成功` : `${targetLabel} 交付失败`,
        meta: {
          count: delivery.count,
          message: delivery.message,
          provider: "grok",
        },
      });
    } catch (error) {
      this.appendRunLog(result, {
        level: "warn",
        emoji: "⚠️",
        message: `${targetLabel} 交付失败`,
        meta: {
          message: formatError(error),
          provider: "grok",
        },
      });
    }
    await this.drizzle.db
      .update(runs)
      .set({ logsJson: serializeLogSummary(result.logs) })
      .where(eq(runs.id, result.runId));
  }

  private async tryUploadSub2ApiAccount(
    result: AutomationRunResult,
  ): Promise<OpenAiDeliveryOutcome | null> {
    const account = result.accountSnapshot;
    if (!account || !isOpenAiAccountSource(normalizeAccountSource(account))) {
      return null;
    }

    const rawConfig = await this.resolveAutomationConfig("openai").catch(() => null);
    if (!rawConfig) {
      return null;
    }
    const config = this.sub2api.resolveConfig({ ...rawConfig });
    if (!config.enabled) {
      return null;
    }
    let uploadResult: Sub2ApiUploadResult;
    if (result.sourceCredentialSnapshot?.kind === "agent-identity") {
      const payload = result.sourceCredentialSnapshot.payload;
      uploadResult = await this.sub2api.uploadAgentIdentityAccount({
        credential: {
          agentRuntimeId: String(payload.agentRuntimeId || "").trim(),
          agentPrivateKey: String(payload.agentPrivateKey || "").trim(),
          accountId: String(payload.accountId || result.sourceCredentialSnapshot.sourceAccountId || "").trim(),
          chatgptUserId: String(payload.chatgptUserId || "").trim(),
          email: String(payload.email || result.sourceCredentialSnapshot.email || result.email || "").trim(),
          planType: String(payload.planType || "free").trim() || "free",
          chatgptAccountIsFedramp: Boolean(payload.chatgptAccountIsFedramp),
          taskId: String(payload.taskId || "").trim(),
        },
        config,
      });
    } else if (result.tokenSnapshot) {
      uploadResult = await this.sub2api.uploadAccount({
        token: {
          accessToken: result.tokenSnapshot.accessToken,
          refreshToken: result.tokenSnapshot.refreshToken,
          idToken: result.tokenSnapshot.idToken,
          accountId: result.tokenSnapshot.accountId,
          email: result.tokenSnapshot.email,
        },
        config,
      });
    } else {
      return null;
    }

    if (!uploadResult.attempted) {
      return null;
    }
    const status = uploadResult.syncStatus ?? (uploadResult.ok ? "uploaded" : "failed");
    this.appendRunLog(result, {
      level: uploadResult.ok ? "success" : "warn",
      emoji: uploadResult.ok ? "✅" : "⚠️",
      message: uploadResult.ok ? "Sub2API 交付成功" : "Sub2API 交付失败",
      meta: {
        credentialType: account.credentialType,
        message: uploadResult.message,
        status,
      },
    });
    return {
      provider: "sub2api",
      status,
      message: uploadResult.message,
    };
  }

  private async confirmSmsBindingSuccess(result: AutomationRunResult): Promise<boolean> {
    const broker = result.identity?.smsActivationBroker;
    const account = result.accountSnapshot;
    const credentialPresent = Boolean(
      result.tokenSnapshot?.refreshToken
      || (
        result.sourceCredentialSnapshot?.kind === "agent-identity"
        && account?.result.credentialPresent
      ),
    );
    if (!broker || !account || !credentialPresent) {
      return false;
    }
    if (!result.smsBindingAttempted) {
      this.appendRunLog(result, {
        level: "info",
        emoji: "ℹ️",
        message: "SMS activation 本轮未发生手机号验证，跳过绑定计数",
        meta: {
          runId: result.runId,
          email: result.email,
        },
      });
      return false;
    }

    try {
      const confirmed = await broker.confirmAccountSuccess({
        runId: result.runId,
        email: result.email,
        accountId: result.tokenSnapshot?.accountId || account.sourceAccountId || account.id,
        tokenPresent: credentialPresent,
      });
      if (!confirmed) {
        this.appendRunLog(result, {
          level: "info",
          emoji: "ℹ️",
          message: "SMS activation 本轮未发生手机号验证，跳过绑定计数",
          meta: {
            runId: result.runId,
            email: result.email,
          },
        });
      }
      return confirmed;
    } catch (error) {
      this.appendRunLog(result, {
        level: "warn",
        emoji: "⚠️",
        message: "SMS activation 绑定确认失败",
        meta: {
          message: error instanceof Error ? error.message : String(error),
        },
      });
      return false;
    }
  }

  private appendRunLog(result: AutomationRunResult, entry: Omit<LoggerEntry, "timestamp">): void {
    const logEntry = {
      timestamp: nowIso(),
      level: entry.level,
      emoji: entry.emoji,
      message: entry.message,
      meta: entry.meta ?? {},
    };
    if (!Array.isArray(result.logs)) {
      result.logs = [];
    }
    result.logs.push(logEntry);
  }

  private updateBatchProgress(batchId: string, db: PersistDb = this.drizzle.db): void {
    const target = this.getBatchCompletionTarget(batchId, db);
    const total = target?.count ?? (db.select({ count: sql<number>`count(*)` }).from(jobs).where(eq(jobs.batchId, batchId)).get()?.count ?? 0);
    const completed = target?.kind === "sms-bindings"
      ? this.countCompletedSmsBindingsForBatch(batchId, db)
      : (db
          .select({ count: sql<number>`count(*)` })
          .from(jobs)
          .where(and(eq(jobs.batchId, batchId), eq(jobs.status, "completed")))
          .get()?.count ?? 0);

    const activeOrPending = db
      .select({ count: sql<number>`count(*)` })
      .from(jobs)
      .where(and(
        eq(jobs.batchId, batchId),
        sql`${jobs.status} in ('pending', 'starting', 'running')`,
      ))
      .get()?.count ?? 0;
    const status = completed >= total
      ? "completed"
      : target?.kind === "sms-bindings" || activeOrPending > 0
        ? "running"
        : "failed";
    db
      .update(jobBatches)
      .set({
        totalCount: total,
        completedCount: completed,
        status,
        updatedAt: nowIso(),
      })
      .where(eq(jobBatches.id, batchId))
      .run();
  }

  private async replenishSmsBindingBatch(batchId: string): Promise<void> {
    const target = this.getBatchCompletionTarget(batchId);
    if (target?.kind !== "sms-bindings") {
      return;
    }
    const completed = this.countCompletedSmsBindingsForBatch(batchId);
    const activeOrPending = this.drizzle.db
      .select({ count: sql<number>`count(*)` })
      .from(jobs)
      .where(and(
        eq(jobs.batchId, batchId),
        sql`${jobs.status} in ('pending', 'starting', 'running')`,
      ))
      .get()?.count ?? 0;
    if (completed >= target.count || activeOrPending > 0) {
      this.updateBatchProgress(batchId);
      return;
    }

    const batch = await this.getBatch(batchId);
    if (!batch || batch.status === "failed") {
      return;
    }
    await this.appendReplacementJob(batch);
    this.updateBatchProgress(batchId);
  }

  private async appendReplacementJob(batch: JobBatchRow): Promise<void> {
    const now = nowIso();
    const payload = parsePayload(batch.payloadTemplateJson);
    const {
      __config: _config,
      smsActivationReservation: _smsActivationReservation,
      ...jobPayload
    } = payload;
    const maxSequence = this.drizzle.db
      .select({ max: sql<number>`max(${jobs.sequenceIndex})` })
      .from(jobs)
      .where(eq(jobs.batchId, batch.id))
      .get()?.max ?? 0;
    await this.drizzle.db.insert(jobs).values({
      id: randomUUID(),
      batchId: batch.id,
      sequenceIndex: batch.mode === "sequential" ? Number(maxSequence || 0) + 1 : null,
      mode: jobPayload.oauthOnly ? "oauth-only" : "run",
      status: "pending",
      payloadJson: JSON.stringify(jobPayload),
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    });
  }

  private getBatchCompletionTarget(batchId: string, db: PersistDb = this.drizzle.db): BatchCompletionTarget | null {
    const row = db
      .select({ payloadTemplateJson: jobBatches.payloadTemplateJson })
      .from(jobBatches)
      .where(eq(jobBatches.id, batchId))
      .get();
    return parseBatchCompletionTarget(row?.payloadTemplateJson);
  }

  private countCompletedSmsBindingsForBatch(batchId: string, db: PersistDb = this.drizzle.db): number {
    const row = db
      .select({ count: sql<number>`count(*)` })
      .from(smsActivationBindings)
      .innerJoin(jobs, eq(smsActivationBindings.runId, jobs.runId))
      .where(and(
        eq(jobs.batchId, batchId),
        eq(smsActivationBindings.status, "completed"),
        eq(smsActivationBindings.tokenPresent, true),
      ))
      .get();
    return Number(row?.count || 0);
  }

  private async persistUploadOutcome(
    result: AutomationRunResult,
    outcome: OpenAiDeliveryOutcome,
  ): Promise<void> {
    await this.drizzle.db
      .update(runs)
      .set({
        logsJson: serializeLogSummary(result.logs),
      })
      .where(eq(runs.id, result.runId));

    if (!result.accountSnapshot) {
      return;
    }

    const now = nowIso();
    const accountId = result.accountSnapshot.id;
    await this.drizzle.db
      .insert(runSyncRecords)
      .values({
        id: randomUUID(),
        runId: result.runId,
        accountId,
        provider: outcome.provider,
        status: outcome.status,
        message: outcome.message,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [runSyncRecords.accountId, runSyncRecords.provider],
        set: {
          runId: result.runId,
          status: outcome.status,
          message: outcome.message,
          updatedAt: now,
        },
      });

    if (outcome.provider === "sub2api") {
      await this.drizzle.db
        .update(accounts)
        .set({
          sub2apiStatus: outcome.status,
          sub2apiMessage: outcome.message,
          sub2apiUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(accounts.id, accountId));
    }

    const providerLabel = outcome.provider === "sub2api" ? "Sub2API" : "CPR";
    await appendSequencedRunEvent(this.drizzle.db, {
      runId: result.runId,
      eventType: "integration",
      timestamp: now,
      level: isSuccessfulSub2ApiStatus(outcome.status) ? "success" : "warn",
      emoji: isSuccessfulSub2ApiStatus(outcome.status) ? "🔗" : "⚠️",
      message: `${providerLabel} ${isSuccessfulSub2ApiStatus(outcome.status) ? "同步成功" : "同步失败"}`,
      meta: {
        provider: outcome.provider,
        status: outcome.status,
        message: outcome.message,
        accountId,
      },
    });
  }

  private buildFailedResult(
    job: Pick<JobRow, "id">,
    error: unknown,
    config: AutomationConfig,
    preflightRun?: { runId: string; artifactsDir: string; startedAt: string },
  ): AutomationRunResult {
    const now = nowIso();
    const message = formatError(error);
    return {
      runId: preflightRun?.runId ?? job.id,
      status: "failed",
      startedAt: preflightRun?.startedAt ?? now,
      finishedAt: now,
      artifactsDir: preflightRun?.artifactsDir ?? "",
      finalUrl: "",
      email: "",
      browser: buildPendingBrowserSummary(config),
      logs: [],
      result: mergeErrorInfoIntoResult({}, message) ?? undefined,
      error: message,
    };
  }

  private async resolveAutomationConfig(providerId?: string): Promise<AutomationConfig> {
    const config = loadConfigFromEnv();
    const normalizedProviderId = providerId ? normalizeProviderId(providerId) : config.providerId;
    const overrides = await this.settings.ensureProviderRuntimeOverrides(normalizedProviderId as "grok" | "openai");
    return applyRuntimeOverrides(config, overrides);
  }
}

function isSuccessfulSub2ApiStatus(status: string): boolean {
  return status === "success" || status === "uploaded" || status === "updated";
}

function serializeLogSummary(logs: LoggerEntry[] | null | undefined): string {
  const summary = buildFrontendLogEntries(logs, RUN_LOG_SUMMARY_LIMIT);
  if (!summary.length) {
    return "[]";
  }
  return JSON.stringify(summary);
}

function hasRecentRunArtifactActivity(artifactsDir: string | null | undefined, nowMs: number): boolean {
  const baseDir = resolveRuntimeArtifactDirectory(artifactsDir);
  if (!baseDir) {
    return false;
  }

  for (const fileName of ["run.json", "live.png"]) {
    const filePath = path.join(baseDir, fileName);
    if (!fs.existsSync(filePath)) {
      continue;
    }
    const stat = fs.statSync(filePath, { throwIfNoEntry: false });
    if (!stat) {
      continue;
    }
    if (nowMs - stat.mtimeMs < RUN_ARTIFACT_ACTIVITY_GRACE_MS) {
      return true;
    }
  }

  return false;
}

function hasFreshWorkerHeartbeat(
  workerInstanceId: string | null | undefined,
  heartbeatAt: string | null | undefined,
  nowMs: number,
): boolean {
  if (!String(workerInstanceId || "").trim()) {
    return false;
  }
  const heartbeatMs = Date.parse(String(heartbeatAt || ""));
  return Number.isFinite(heartbeatMs) && nowMs - heartbeatMs < WORKER_HEARTBEAT_STALE_MS;
}

function serializeResultSummary(result: Record<string, unknown> | undefined): string | null {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return null;
  }

  const errorInfo = readObject(result.errorInfo);
  const steps = Array.isArray(result.steps)
    ? result.steps
        .map((step) => summarizeStepResult(step))
        .filter((step): step is Record<string, unknown> => step !== null)
    : [];
  const accountCompletion = summarizeAccountCompletionResult(result.accountCompletion);
  const summary = {
    ...(typeof result.finalUrl === "string" ? { finalUrl: result.finalUrl } : {}),
    ...(errorInfo ? { errorInfo } : {}),
    ...(steps.length ? { steps } : {}),
    ...(accountCompletion ? { accountCompletion } : {}),
  };

  return Object.keys(summary).length ? JSON.stringify(summary) : null;
}

function serializeBrowserSummary(browser: BrowserInfo | Partial<BrowserInfo> | null | undefined): string {
  const source = browser && typeof browser === "object" ? browser : {};
  const summary = {
    ...(typeof source.provider === "string" ? { provider: source.provider } : {}),
    ...(typeof source.debugPort === "number" && Number.isFinite(source.debugPort)
      ? { debugPort: source.debugPort }
      : {}),
    ...(typeof source.lifecycleState === "string" ? { lifecycleState: source.lifecycleState } : {}),
    ...(typeof source.openedAt === "string" ? { openedAt: source.openedAt } : {}),
    ...(typeof source.closedAt === "string" ? { closedAt: source.closedAt } : {}),
    ...(typeof source.closeReason === "string" ? { closeReason: source.closeReason } : {}),
  };

  return JSON.stringify(summary);
}

function buildPendingBrowserSummary(config: AutomationConfig): BrowserInfo {
  return {
    provider: "cloakbrowser",
    profile: config.browser.profile,
    requestedExecutablePath: config.browser.path,
    actualExecutablePath: config.browser.path,
    browserVersion: "",
    headless: false,
    fingerprintSeedUsed: config.browser.fingerprintSeed,
    lifecycleState: "open",
  };
}

function summarizeStepResult(step: unknown): Record<string, unknown> | null {
  const source = readObject(step);
  if (!source) {
    return null;
  }
  const summary = {
    ...(typeof source.name === "string" ? { name: source.name } : {}),
    ...(typeof source.skipped === "boolean" ? { skipped: source.skipped } : {}),
  };
  return Object.keys(summary).length ? summary : null;
}

function summarizeAccountCompletionResult(value: unknown): Record<string, unknown> | null {
  const source = readObject(value);
  if (!source) {
    return null;
  }

  const aboutYou = readObject(source.aboutYou);
  const oauth = readObject(source.oauth);
  const summary = {
    ...(aboutYou
      ? {
          aboutYou: {
            skipped: Boolean(aboutYou.skipped ?? false),
            reason: typeof aboutYou.reason === "string" ? aboutYou.reason : undefined,
            url: typeof aboutYou.url === "string" ? aboutYou.url : undefined,
            continueUrl: typeof aboutYou.continueUrl === "string" ? aboutYou.continueUrl : undefined,
          },
        }
      : {}),
    ...(oauth
      ? {
          oauth: {
            callbackUrl: typeof oauth.callbackUrl === "string" ? oauth.callbackUrl : undefined,
          },
        }
      : {}),
  };

  return Object.keys(summary).length ? summary : null;
}

function readObject<T extends Record<string, unknown> = Record<string, unknown>>(value: unknown): T | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as T
    : null;
}

function hydrateJobForApi(job: JobRow): ApiJobRecord {
  const errorInfo = classifyAutomationError(job?.errorText ?? null);
  return {
    ...job,
    errorCode: errorInfo?.code ?? null,
    errorCategory: errorInfo?.category ?? null,
    retryable: errorInfo?.retryable ?? null,
  };
}

function deriveStepEventFromLogEntry(entry: LoggerEntry): {
  emoji: string;
  message: string;
  meta: Record<string, unknown>;
} | null {
  const message = String(entry.message || "");
  const meta = entry.meta ?? {};

  const startedMatch = message.match(/^开始步骤\s+\d+\/\d+:\s+(.+)$/);
  if (startedMatch) {
    return {
      emoji: "🪜",
      message: `步骤开始: ${startedMatch[1]}`,
      meta: {
        ...meta,
        step: startedMatch[1],
        status: "started",
      },
    };
  }

  const completedMatch = message.match(/^步骤完成:\s+(.+)$/);
  if (completedMatch) {
    return {
      emoji: "✅",
      message: `步骤完成: ${completedMatch[1]}`,
      meta: {
        ...meta,
        step: completedMatch[1],
        status: "completed",
      },
    };
  }

  const skippedMatch = message.match(/^步骤跳过:\s+(.+)$/);
  if (skippedMatch) {
    return {
      emoji: "⏭️",
      message: `步骤跳过: ${skippedMatch[1]}`,
      meta: {
        ...meta,
        step: skippedMatch[1],
        status: "skipped",
      },
    };
  }

  if (message === "步骤执行失败，准备重试") {
    return {
      emoji: "🔁",
      message: `步骤重试: ${String(meta.step || "")}`.trim(),
      meta: {
        ...meta,
        status: "retrying",
      },
    };
  }

  const oauthStateMatch = message.match(/^OAuth 页面状态:\s+(.+)$/);
  if (oauthStateMatch) {
    return {
      emoji: "🧭",
      message: `OAuth 状态: ${oauthStateMatch[1]}`,
      meta: {
        ...meta,
        step: oauthStateMatch[1],
        status: "state",
      },
    };
  }

  const signupStateMatch = message.match(/^Signup 页面状态:\s+(.+)$/);
  if (signupStateMatch) {
    return {
      emoji: "🧭",
      message: `Signup 状态: ${signupStateMatch[1]}`,
      meta: {
        ...meta,
        step: signupStateMatch[1],
        status: "state",
        flow: "signup",
      },
    };
  }

  return null;
}

function normalizeRunEventType(value: string): RunEventType {
  const normalized = String(value || "").trim().toLowerCase();
  if ([
    "log",
    "browser",
    "status",
    "step",
    "artifact",
    "page",
    "integration",
    "network",
  ].includes(normalized)) {
    return normalized as RunEventType;
  }
  return "log";
}

function attachPayloadConfig(
  payload: JobPayload,
  config: { worker?: WorkerRuntimeSnapshot; completionTarget?: BatchCompletionTarget },
): JobPayloadWithConfig {
  const completionTarget = normalizeBatchCompletionTarget(config.completionTarget);
  if (!config.worker && !completionTarget) {
    return payload;
  }
  return {
    ...payload,
    __config: {
      ...(config.worker ? { worker: normalizeWorkerRuntimeSnapshot(config.worker) } : {}),
      ...(completionTarget ? { completionTarget } : {}),
    },
  };
}

function parseWorkerRuntimeSnapshot(raw: string | null | undefined): WorkerRuntimeSnapshot | null {
  const payload = parsePayload(String(raw || ""));
  const worker = readObject(payload.__config)?.worker;
  if (!worker || typeof worker !== "object") {
    return null;
  }

  return normalizeWorkerRuntimeSnapshot(readObject<Partial<WorkerRuntimeSnapshot>>(worker) ?? {});
}

function parseBatchCompletionTarget(raw: string | null | undefined): BatchCompletionTarget | null {
  const payload = parsePayload(String(raw || ""));
  return normalizeBatchCompletionTarget(readObject(payload.__config)?.completionTarget);
}

function normalizeBatchCompletionTarget(value: unknown): BatchCompletionTarget | null {
  const raw = readObject<Partial<BatchCompletionTarget>>(value);
  if (!raw || raw.kind !== "sms-bindings") {
    return null;
  }
  const count = Math.max(1, Math.round(Number(raw.count || 0) || 0));
  return { kind: "sms-bindings", count };
}

function normalizeWorkerRuntimeSnapshot(value: Partial<WorkerRuntimeSnapshot>): WorkerRuntimeSnapshot {
  return {
    intervalMs: Math.max(
      0,
      Math.round(Number(value.intervalMs ?? DEFAULT_WORKER_RUNTIME_SNAPSHOT.intervalMs) || DEFAULT_WORKER_RUNTIME_SNAPSHOT.intervalMs),
    ),
  };
}

function isMailboxPoolExhausted(errorText: unknown): boolean {
  const detail = String(errorText || "").trim();
  return detail.includes(MAILBOX_POOL_EXHAUSTED_ERROR) || detail.includes(MAILBOX_POOL_EMPTY_WARNING);
}

function isMailboxPoolProvider(provider: string): boolean {
  return provider === "mailpool" || provider === "oauth-mailpool";
}

function isMailProviderConfigInvalid(errorText: unknown): boolean {
  const detail = String(errorText || "").trim();
  return detail.includes("MailPool 配置不完整") || detail.includes("CFWorker 配置不完整");
}

function isSmsProviderNoBalance(errorText: unknown): boolean {
  return classifyAutomationError(errorText)?.code === "sms_provider_no_balance";
}

function buildMailboxPoolEmptyWarningResult(result: AutomationRunResult): AutomationRunResult {
  return {
    ...result,
    status: "warning",
    error: MAILBOX_POOL_EMPTY_WARNING,
    result: mergeErrorInfoIntoResult(result.result, MAILBOX_POOL_EMPTY_WARNING) ?? result.result,
  };
}

function normalizeAccountSource(record: Pick<AccountSnapshot, "source">): AutomationSource {
  const source = String(record.source || "").trim();
  if (source === "openai") {
    return "openai";
  }
  if (source === "grok") {
    return "grok";
  }
  throw new Error(`Unsupported account source: ${source}`);
}

function normalizeAccountCredentialType(
  record: Pick<AccountSnapshot, "credentialType">,
  source: AutomationSource,
): AutomationCredentialType {
  if (source === "grok") {
    return String(record.credentialType || "").trim() === "grok_sso_cookie"
      ? "grok_sso_cookie"
      : "grok_oauth";
  }
  return String(record.credentialType || "").trim() === "agent_identity"
    ? "agent_identity"
    : "oauth_refresh_token";
}

function isOpenAiAccountSource(source: AutomationSource): boolean {
  return source === "openai";
}

function toAgentIdentityDeliverySnapshot(result: AutomationRunResult) {
  const snapshot = result.sourceCredentialSnapshot;
  const payload = snapshot?.payload ?? {};
  return {
    agentRuntimeId: String(payload.agentRuntimeId || "").trim(),
    agentPrivateKey: String(payload.agentPrivateKey || "").trim(),
    accountId: String(payload.accountId || snapshot?.sourceAccountId || "").trim(),
    chatgptUserId: String(payload.chatgptUserId || "").trim(),
    email: String(payload.email || snapshot?.email || result.email || "").trim(),
    planType: String(payload.planType || "free").trim() || "free",
    chatgptAccountIsFedramp: Boolean(payload.chatgptAccountIsFedramp),
    taskId: String(payload.taskId || "").trim(),
  };
}

function parsePayload(raw: string): JobPayloadWithConfig {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch (error) {
    return {};
  }
}

function providerScopeFromPayload(raw: string | null | undefined): RuntimeProviderScope {
  return parsePayload(String(raw || "")).providerId === "grok" ? "grok" : "openai";
}

function parseBrowserInfo(raw: string | null | undefined): Partial<BrowserInfo> {
  if (!raw) {
    return {};
  }
  try {
    return readObject<Partial<BrowserInfo>>(JSON.parse(raw)) ?? {};
  } catch (error) {
    return {};
  }
}

function isPreBrowserRun(browser: Partial<BrowserInfo>): boolean {
  return !browser.openedAt && !browser.debugPort;
}

function mergeBrowserInfo(existing: Partial<BrowserInfo>, next: Partial<BrowserInfo>): BrowserInfo {
  const merged = {
    ...compactDefined(existing),
    ...compactDefined(next),
  };
  if (existing?.lifecycleState === "closed" && next?.lifecycleState !== "closed") {
    merged.lifecycleState = "closed";
    if (existing.closedAt) {
      merged.closedAt = existing.closedAt;
    }
    if (existing.closeReason) {
      merged.closeReason = existing.closeReason;
    }
  }
  return merged as BrowserInfo;
}

function compactDefined<T extends object>(value: T | null | undefined): Partial<T> {
  if (!value) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).filter(([, next]) => next !== undefined),
  ) as Partial<T>;
}

function normalizeProviderLabel(value: unknown): string {
  return String(value || "unknown").replace(/[^a-z0-9-]/gi, "-") || "unknown";
}

function formatError(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return String(error || "unknown error");
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

function extractAffectedRows(result: { changes?: number } | number | null | undefined): number {
  if (typeof result === "number") {
    return result;
  }
  if (result && typeof result.changes === "number") {
    return result.changes;
  }
  return 0;
}
