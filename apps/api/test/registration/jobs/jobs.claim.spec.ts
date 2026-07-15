import fs from "fs";
import os from "os";
import path from "path";
import { asc, eq } from "drizzle-orm";

import { JobsService } from "../../../src/registration/jobs/jobs.service";
import * as browserUtils from "../../../src/registration/automation/browser.utils";
import * as schema from "../../../src/platform/persistence/sqlite/schema";
import { createInMemoryDb } from "../../../src/platform/persistence/sqlite/sqlite";
import { listRunLogEntries } from "../../../src/registration/runs/run-events";

const createDb = () => {
  return createInMemoryDb();
};

const createProviderRegistry = () => {
  const resolveDriver = (config: any) => ({
    resolveJobMode: (_payload: unknown, _config: unknown, requestedMode: string) => requestedMode,
    supportsJobPayload: (payload: any) => !(
      config.providerId === "grok"
      && payload.mailboxSource === "sub2api-error"
    ),
  });

  return {
    resolve: jest.fn((config: any) => ({
      driver: resolveDriver(config),
      manifest: {
        id: config.providerId || "openai",
        capabilities: {
          proxyPolicy: "optional",
        },
      },
      flow: {
        id: config.providerFlow || "full",
      },
    })),
    resolveDriver: jest.fn(resolveDriver),
    saveCredential: jest.fn().mockResolvedValue({ sourceAccountId: "account-1" }),
  };
};

const createJobsService = (params: {
  drizzle?: object;
  automation?: object;
  sub2api?: object;
  settings?: object;
  nodeProxy?: object;
  resources?: object;
  smsProvider?: object;
  providers?: object;
} = {}) => {
  return new JobsService(
    (params.drizzle ?? { db: {} }) as ConstructorParameters<typeof JobsService>[0],
    (params.automation ?? {}) as ConstructorParameters<typeof JobsService>[1],
    (params.sub2api ?? {}) as ConstructorParameters<typeof JobsService>[2],
    (params.settings ?? {}) as ConstructorParameters<typeof JobsService>[3],
    (params.providers ?? createProviderRegistry()) as ConstructorParameters<typeof JobsService>[4],
    params.nodeProxy as ConstructorParameters<typeof JobsService>[5],
    params.resources as ConstructorParameters<typeof JobsService>[6],
    params.smsProvider as ConstructorParameters<typeof JobsService>[7],
  );
};

describe("JobsService.claimNextJob", () => {
  it("applies the resolved driver default start URL when the job has no explicit URL", async () => {
    const previousStartUrl = process.env.START_URL;
    process.env.START_URL = "https://chatgpt.com";
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => ({
        runId: options.runId,
        status: "completed",
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        artifactsDir: options.artifactsDir,
        finalUrl: options.config.startUrl,
        email: "",
        browser: {},
        logs: [],
      })),
    };
    const providers = createProviderRegistry();
    providers.resolve.mockImplementation((config: any) => ({
      driver: {
        defaultStartUrl: "https://provider.example/start",
        resolveJobMode: (_payload: unknown, _config: unknown, requestedMode: string) => requestedMode,
        supportsJobPayload: () => true,
      },
      manifest: {
        id: config.providerId,
        capabilities: { proxyPolicy: "optional" },
      },
      flow: { id: config.providerFlow },
    }));
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      providers,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) },
    });

    try {
      await service.executeJob({
        id: "job-driver-default-url",
        mode: "run",
        payloadJson: "{}",
      });

      expect(automation.runOnce).toHaveBeenCalledWith(expect.objectContaining({
        config: expect.objectContaining({
          startUrl: "https://provider.example/start",
        }),
      }));
    } finally {
      if (previousStartUrl === undefined) {
        delete process.env.START_URL;
      } else {
        process.env.START_URL = previousStartUrl;
      }
      sqlite.close();
    }
  });

  it("lists only matching jobs when a status filter is provided", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values([
      {
        id: "j-running",
        batchId: null,
        sequenceIndex: null,
        mode: "run",
        status: "running",
        payloadJson: "{}",
        createdAt: "2024-01-01T00:00:02Z",
        startedAt: now,
        finishedAt: null,
        runId: "r1",
        artifactsDir: null,
        finalUrl: null,
        errorText: "浏览器进程已退出，运行状态已回收",
      },
      {
        id: "j-pending",
        batchId: null,
        sequenceIndex: null,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: "2024-01-01T00:00:01Z",
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    const service = createJobsService({ drizzle: { db } });
    const runningJobs = await service.listJobs({ status: "running" });
    const allJobs = await service.listJobs();

    expect(runningJobs.map((job) => job.id)).toEqual(["j-running"]);
    expect(allJobs.map((job) => job.id)).toEqual(["j-running", "j-pending"]);
    expect(runningJobs[0]?.errorCode).toBe("browser_disconnected");
    expect(runningJobs[0]?.errorCategory).toBe("runtime");

    sqlite.close();
  });

  it("enforces sequential batch order", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    await db.insert(schema.jobBatches).values({
      id: "b1",
      name: "batch",
      mode: "sequential",
      totalCount: 2,
      completedCount: 0,
      status: "pending",
      payloadTemplateJson: "{}",
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.jobs).values([
      {
        id: "j1",
        batchId: "b1",
        sequenceIndex: 1,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: "2024-01-01T00:00:00Z",
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j2",
        batchId: "b1",
        sequenceIndex: 2,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: "2024-01-01T00:00:01Z",
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    const service = createJobsService({ drizzle: { db } });
    const first = await service.claimNextJob();
    expect(first?.id).toBe("j1");

    const second = await service.claimNextJob();
    expect(second).toBeNull();

    await db.update(schema.jobs).set({ status: "completed" }).where(eq(schema.jobs.id, "j1"));

    const third = await service.claimNextJob();
    expect(third?.id).toBe("j2");

    sqlite.close();
  });

  it("creates Sub2API recovery jobs as oauth-only with the selected remote account", async () => {
    const { sqlite, db } = createDb();
    const service = createJobsService({ drizzle: { db } });

    const job = await service.createJob({
      oauthOnly: true,
      mailboxSource: "sub2api-error",
      sub2apiAccountId: 42,
    } as any);

    expect(job?.mode).toBe("oauth-only");
    const [row] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, job!.id));
    expect(JSON.parse(row!.payloadJson)).toEqual(expect.objectContaining({
      oauthOnly: true,
      mailboxSource: "sub2api-error",
      sub2apiAccountId: 42,
    }));

    sqlite.close();
  });

  it("does not list Sub2API recovery accounts when the active source is Grok", async () => {
    const resources = {
      listSub2ApiErrorRecoveryAccounts: jest.fn(),
    };
    const sub2api = {
      resolveConfig: jest.fn().mockReturnValue({
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      }),
    };
    const settings = {
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        providerId: "grok",
        providerFlow: "oauth-only",
      }),
    };
    const service = createJobsService({
      sub2api,
      settings,
      resources,
    });

    await expect(service.listSub2ApiErrorRecoveryAccounts(3)).resolves.toEqual([]);
    expect(resources.listSub2ApiErrorRecoveryAccounts).not.toHaveBeenCalled();
  });

  it("fails fast before launching automation when Grok receives an OpenAI recovery payload", async () => {
    const { sqlite, db } = createDb();
    const automation = {
      runOnce: jest.fn(),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      sub2api: {
        resolveConfig: jest.fn().mockReturnValue({
          apiUrl: "https://sub2api.example.com",
          apiKey: "secret",
        }),
      },
      settings: {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({
          providerId: "grok",
          providerFlow: "full",
        }),
      },
    });

    const result = await service.executeJob({
      id: "job-grok-recovery",
      mode: "oauth-only",
      payloadJson: JSON.stringify({
        oauthOnly: true,
        mailboxSource: "sub2api-error",
        sub2apiAccountId: 42,
      }),
    });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("Provider grok 不支持该任务类型: flow=full, mode=oauth-only");
    expect(automation.runOnce).not.toHaveBeenCalled();

    sqlite.close();
  });

  it("does not force Grok jobs into oauth-only mode because of OpenAI mailbox providers", async () => {
    const { sqlite, db } = createDb();
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => {
        await options.onStart({
          runId: options.runId,
          artifactsDir: options.artifactsDir,
          email: "grok@example.com",
          browser: {},
          startedAt: new Date().toISOString(),
          finalUrl: "https://grok.com/",
          mode: options.oauthOnly ? "oauth-only" : "run",
          logs: [],
        });
        return {
          runId: options.runId,
          status: "completed",
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          artifactsDir: options.artifactsDir,
          finalUrl: "https://grok.com/",
          email: "grok@example.com",
          browser: {},
          logs: [],
          tokenSnapshot: null,
          accountSnapshot: null,
        };
      }),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({
          providerId: "grok",
          providerFlow: "oauth-only",
          mail: {
            provider: "oauth-mailpool",
          },
        }),
      },
    });

    const result = await service.executeJob({
      id: "job-grok-oauth-mailpool",
      mode: "run",
      payloadJson: "{}",
    });

    expect(result.status).toBe("completed");
    expect(automation.runOnce).toHaveBeenCalledTimes(1);
    expect(automation.runOnce.mock.calls[0][0].oauthOnly).toBe(false);

    sqlite.close();
  });

  it("claims exactly one job at a time from a three-job sequential batch", async () => {
    const { sqlite, db } = createDb();
    const service = createJobsService({ drizzle: { db } });

    const batch = await service.createBatch({
      name: "Schedule-2026-04-15T09:18",
      mode: "sequential",
      count: 3,
      worker: { intervalMs: 0 },
    });

    const first = await service.claimNextJob();
    const second = await service.claimNextJob();
    expect(first?.sequenceIndex).toBe(1);
    expect(second).toBeNull();

    await db.update(schema.jobs).set({ status: "completed" }).where(eq(schema.jobs.id, first?.id || ""));
    const third = await service.claimNextJob();
    expect(third?.sequenceIndex).toBe(2);

    await db.update(schema.jobs).set({ status: "completed" }).where(eq(schema.jobs.id, third?.id || ""));
    const fourth = await service.claimNextJob();
    expect(fourth?.sequenceIndex).toBe(3);

    const batchJobs = await db
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.batchId, batch?.id || ""))
      .orderBy(asc(schema.jobs.sequenceIndex));
    expect(batchJobs.map(job => job.sequenceIndex)).toEqual([1, 2, 3]);

    sqlite.close();
  });

  it("creates an SMS-reserved monitor batch only after a number is reserved", async () => {
    const { sqlite, db } = createDb();
    const smsProvider = {
      reserveActivation: jest.fn().mockResolvedValue({
        reservationId: "reservation-1",
        provider: "smsbower",
        activationId: "act-1",
        phoneNumber: "573181231372",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        createdAt: "2026-04-15T01:18:00.000Z",
      }),
      cancelActivationReservation: jest.fn(),
    };
    const service = createJobsService({
      drizzle: { db },
      settings: {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({
          sms: {
            provider: "smsbower",
            smsBowerApiKey: "key-1",
          },
        }),
      },
      resources: {
        hasAvailableMailboxPoolAccount: jest.fn().mockResolvedValue(true),
      },
      smsProvider,
    });

    const result = await service.createSmsActivationReservedBatch({
      slotKey: "2026-04-15T09:18",
      worker: { intervalMs: 0 },
    });

    expect(result.reservation.activationId).toBe("act-1");
    expect(smsProvider.reserveActivation).toHaveBeenCalledTimes(1);
    expect(smsProvider.cancelActivationReservation).not.toHaveBeenCalled();

    const [batch] = await db.select().from(schema.jobBatches);
    expect(batch.name).toBe("SmsActivation-smsbower-2026-04-15T09:18");
    expect(batch.totalCount).toBe(1);

    const [job] = await db.select().from(schema.jobs);
    expect(JSON.parse(job.payloadJson)).toEqual({
      smsActivationReservation: {
        reservationId: "reservation-1",
        provider: "smsbower",
        activationId: "act-1",
        phoneNumber: "573181231372",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
      },
    });

    sqlite.close();
  });

  it("does not reserve an SMS activation when the account pool is empty", async () => {
    const { sqlite, db } = createDb();
    const smsProvider = {
      reserveActivation: jest.fn(),
      cancelActivationReservation: jest.fn(),
    };
    const resources = {
      hasAvailableMailboxPoolAccount: jest.fn().mockResolvedValue(false),
    };
    const service = createJobsService({
      drizzle: { db },
      settings: {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({
          mail: {
            provider: "mailpool",
          },
          sms: {
            provider: "smsbower",
            smsBowerApiKey: "key-1",
          },
        }),
      },
      resources,
      smsProvider,
    });

    await expect(service.createSmsActivationReservedBatch({
      slotKey: "2026-04-15T09:18",
      worker: { intervalMs: 0 },
    })).rejects.toThrow("邮箱池已空，请补充账号");

    expect(resources.hasAvailableMailboxPoolAccount).toHaveBeenCalledWith("mailpool");
    expect(smsProvider.reserveActivation).not.toHaveBeenCalled();
    expect(smsProvider.cancelActivationReservation).not.toHaveBeenCalled();

    const batches = await db.select().from(schema.jobBatches);
    expect(batches).toHaveLength(0);

    sqlite.close();
  });

  it("passes an SMS activation reservation id to automation execution", async () => {
    const { sqlite, db } = createDb();
    const automation = {
      runOnce: jest.fn().mockResolvedValue({
        runId: "run-1",
        status: "completed",
        startedAt: "2026-04-15T01:18:00.000Z",
        finishedAt: "2026-04-15T01:19:00.000Z",
        artifactsDir: "/tmp/run-1",
        finalUrl: "https://chatgpt.com/",
        email: "user@example.com",
        browser: {},
        logs: [],
      }),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({
          sms: {
            provider: "smsbower",
            smsBowerApiKey: "key-1",
          },
        }),
      },
    });

    await service.executeJob({
      id: "job-1",
      mode: "run",
      payloadJson: JSON.stringify({
        smsActivationReservation: {
          reservationId: "reservation-1",
          provider: "smsbower",
          activationId: "act-1",
          phoneNumber: "573181231372",
        },
      }),
    });

    expect(automation.runOnce).toHaveBeenCalledWith(expect.objectContaining({
      smsActivationReservationId: "reservation-1",
    }));

    sqlite.close();
  });

  it("marks a claimed job as starting until the browser is confirmed", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values({
      id: "j-starting",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "pending",
      payloadJson: "{}",
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    });

    const service = createJobsService({ drizzle: { db } });
    const claimed = await service.claimNextJob();

    expect(claimed?.status).toBe("starting");
    expect(claimed?.startedAt).toBeTruthy();

    sqlite.close();
  });

  it("starts runtime from the backend and waits until a job becomes active", async () => {
    const service = createJobsService();
    jest.spyOn(service, "createBatch").mockResolvedValue({ id: "b-start" } as Awaited<ReturnType<JobsService["createBatch"]>>);
    jest.spyOn(service, "listActiveJobs")
      .mockResolvedValueOnce([{ id: "job-1", status: "starting" }] as Awaited<ReturnType<JobsService["listActiveJobs"]>>)
      .mockResolvedValueOnce([{ id: "job-1", status: "starting" }] as Awaited<ReturnType<JobsService["listActiveJobs"]>>);

    const result = await service.startRuntime({
      count: 1,
      intervalMs: 500,
    });

    expect(service.createBatch).toHaveBeenCalledWith({
      name: expect.stringMatching(/^Batch-/),
      mode: "sequential",
      count: 1,
      worker: {
        intervalMs: 500,
      },
    });
    expect(result.reachedActive).toBe(true);
    expect(result.activeJobs).toEqual([{ id: "job-1", status: "starting" }]);
  });

  it("allows parallel batch jobs to be claimed concurrently", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    await db.insert(schema.jobBatches).values({
      id: "b2",
      name: "batch",
      mode: "parallel",
      totalCount: 2,
      completedCount: 0,
      status: "pending",
      payloadTemplateJson: "{}",
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.jobs).values([
      {
        id: "j1",
        batchId: "b2",
        sequenceIndex: null,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: "2024-02-01T00:00:00Z",
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j2",
        batchId: "b2",
        sequenceIndex: null,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: "2024-02-01T00:00:01Z",
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    const service = createJobsService({ drizzle: { db } });
    const first = await service.claimNextJob();
    const second = await service.claimNextJob();

    const claimedIds = [first?.id, second?.id].filter(Boolean);
    expect(new Set(claimedIds).size).toBe(2);

    sqlite.close();
  });

  it("stops pending and running jobs immediately", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    await db.insert(schema.jobBatches).values({
      id: "b3",
      name: "batch",
      mode: "parallel",
      totalCount: 2,
      completedCount: 0,
      status: "running",
      payloadTemplateJson: "{}",
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.jobs).values([
      {
        id: "j-running",
        batchId: "b3",
        sequenceIndex: null,
        mode: "run",
        status: "running",
        payloadJson: "{}",
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        runId: "r1",
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-pending",
        batchId: "b3",
        sequenceIndex: null,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    await db.insert(schema.runs).values({
      id: "r1",
      jobId: "j-running",
      status: "running",
      startedAt: now,
      finishedAt: now,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-r1",
      browserJson: "{}",
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = { stopAllActiveRuns: jest.fn().mockResolvedValue(1) };
    const service = createJobsService({ drizzle: { db }, automation });

    const result = await service.stopActiveJobs();
    const stoppedJobs = await db.select().from(schema.jobs).orderBy(asc(schema.jobs.id));
    const [batch] = await db.select().from(schema.jobBatches).where(eq(schema.jobBatches.id, "b3"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r1"));

    expect(result).toEqual({ stoppedRuns: 1, stoppedJobs: 2 });
    expect(automation.stopAllActiveRuns).toHaveBeenCalledWith("manual-stop");
    expect(stoppedJobs.map((job) => job.status)).toEqual(["failed", "failed"]);
    expect(stoppedJobs.map((job) => job.errorText)).toEqual(["任务已停止", "任务已停止"]);
    expect(batch?.status).toBe("failed");
    expect(run?.status).toBe("failed");
    expect(run?.errorText).toBe("任务已停止");

    sqlite.close();
  });

  it("stops runtime from the backend and waits until no active jobs remain", async () => {
    const service = createJobsService();
    jest.spyOn(service, "stopActiveJobs").mockResolvedValue({ stoppedRuns: 1, stoppedJobs: 2 });
    jest.spyOn(service, "getWorkerSnapshot").mockResolvedValue({ intervalMs: 1000 });
    jest.spyOn(service, "listActiveJobs")
      .mockResolvedValueOnce([] as Awaited<ReturnType<JobsService["listActiveJobs"]>>)
      .mockResolvedValueOnce([] as Awaited<ReturnType<JobsService["listActiveJobs"]>>);

    const result = await service.stopRuntime();

    expect(service.stopActiveJobs).toHaveBeenCalledTimes(1);
    expect(result.reachedIdle).toBe(true);
    expect(result.activeJobs).toEqual([]);
    expect(result.worker).toEqual({ intervalMs: 1000 });
  });

  it("derives worker snapshot from the latest pending or active batch metadata", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobBatches).values([
      {
        id: "b-old",
        name: "old",
        mode: "parallel",
        totalCount: 1,
        completedCount: 0,
        status: "running",
        payloadTemplateJson: JSON.stringify({
          __config: {
            worker: {
              intervalMs: 500,
            },
          },
        }),
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: now,
      },
      {
        id: "b-new",
        name: "new",
        mode: "parallel",
        totalCount: 1,
        completedCount: 0,
        status: "pending",
        payloadTemplateJson: JSON.stringify({
          __config: {
            worker: {
              intervalMs: 1500,
            },
          },
        }),
        createdAt: "2024-01-01T00:00:01.000Z",
        updatedAt: now,
      },
    ]);
    await db.insert(schema.jobs).values([
      {
        id: "j-old",
        batchId: "b-old",
        sequenceIndex: null,
        mode: "run",
        status: "running",
        payloadJson: "{}",
        createdAt: "2024-01-01T00:00:00.000Z",
        startedAt: now,
        finishedAt: null,
        runId: "r-old",
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-new",
        batchId: "b-new",
        sequenceIndex: null,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: "2024-01-01T00:00:01.000Z",
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    const service = new JobsService({ db } as any, {} as any, {} as any, {} as any, createProviderRegistry() as any);

    await expect(service.getWorkerSnapshot()).resolves.toEqual({
      intervalMs: 1500,
    });

    sqlite.close();
  });

  it("does not let payload debug override env-owned browser debug behavior", async () => {
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => ({
        runId: options.runId,
        status: "completed",
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        artifactsDir: options.artifactsDir,
        finalUrl: "https://chatgpt.com/",
        email: "",
        browser: {},
        logs: [],
      })),
    };
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) },
    });

    await service.executeJob({
      id: "job-1",
      mode: "run",
      payloadJson: JSON.stringify({
        debug: true,
        startUrl: "https://chatgpt.com",
      }),
    });

    expect(automation.runOnce).toHaveBeenCalledTimes(1);
    const options = automation.runOnce.mock.calls[0][0];
    expect(options.config.startUrl).toBe("https://chatgpt.com");
    expect(options.config).not.toHaveProperty("headless");
    expect(options).not.toHaveProperty("browserVisible");
    expect(options).not.toHaveProperty("keepBrowserOpenForDebug");
    expect(options).not.toHaveProperty("waitForDebugOnError");
    sqlite.close();
  });

  it("does not pass per-job debug browser flags for regular jobs", async () => {
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => ({
        runId: options.runId,
        status: "completed",
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        artifactsDir: options.artifactsDir,
        finalUrl: "https://chatgpt.com/",
        email: "",
        browser: {},
        logs: [],
      })),
    };
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) },
    });

    await service.executeJob({
      id: "job-1",
      mode: "run",
      payloadJson: JSON.stringify({
        startUrl: "https://chatgpt.com",
      }),
    });

    expect(automation.runOnce).toHaveBeenCalledTimes(1);
    const options = automation.runOnce.mock.calls[0][0];
    expect(options).not.toHaveProperty("browserVisible");
    expect(options).not.toHaveProperty("keepBrowserOpenForDebug");
    expect(options).not.toHaveProperty("waitForDebugOnError");
    sqlite.close();
  });

  it("selects a fresh node proxy before each oauth-only run even when SMS is enabled", async () => {
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => {
        await options.onStart({
          runId: options.runId,
          artifactsDir: options.artifactsDir,
          email: "",
          browser: {},
          startedAt: new Date().toISOString(),
          finalUrl: "https://chatgpt.com/",
          mode: "oauth-only",
          logs: [],
        });
        return {
          runId: options.runId,
          status: "completed",
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          artifactsDir: options.artifactsDir,
          finalUrl: "https://chatgpt.com/",
          email: "",
          browser: {},
          logs: [],
        };
      }),
    };
    const nodeProxy = {
      activateRandomNode: jest.fn().mockResolvedValue({
        selector: "GLOBAL",
        selectors: ["GLOBAL"],
        node: "JP 01",
        delayMs: 77,
        testedNodes: 3,
        availableNodes: 2,
      }),
      activateNode: jest.fn(),
    };
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "sms-pool" } }) },
      nodeProxy,
    });

    await service.executeJob({
      id: "job-1",
      mode: "oauth-only",
      payloadJson: "{}",
    });

    expect(nodeProxy.activateRandomNode).toHaveBeenCalledTimes(1);
    expect(nodeProxy.activateNode).not.toHaveBeenCalled();
    const runOptions = automation.runOnce.mock.calls[0][0];
    expect(runOptions.oauthOnly).toBe(true);
    const eventRows = await db.select().from(schema.runEvents).orderBy(asc(schema.runEvents.createdAt));
    expect(eventRows.some((item) => item.message.includes("本次运行已绑定新节点"))).toBe(true);
    expect(eventRows.some((item) => item.message.includes("手机号已绑定新节点"))).toBe(false);
    expect(eventRows.some((item) => item.message === "运行开始" && item.metaJson.includes("\"node\":\"JP 01\""))).toBe(true);
    sqlite.close();
  });

  it("binds a random node proxy to the preacquired SMS phone before starting automation", async () => {
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => {
        const selection = await options.onSmsActivationReady({
          provider: "sms-pool",
          activationId: "order-1",
          phoneNumber: "15551234567",
          isNewActivation: true,
          requestedAnotherSms: false,
          round: 1,
          existingNodeProxy: null,
          setNodeProxy: jest.fn().mockResolvedValue(undefined),
        });
        await options.onStart({
          runId: options.runId,
          artifactsDir: options.artifactsDir,
          email: "",
          browser: {},
          startedAt: new Date().toISOString(),
          finalUrl: "https://chatgpt.com/",
          mode: "run",
          logs: [],
        });
        return {
          runId: options.runId,
          status: "completed",
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          artifactsDir: options.artifactsDir,
          finalUrl: "https://chatgpt.com/",
          email: "",
          browser: {},
          logs: [],
          result: { nodeProxy: selection },
        };
      }),
    };
    const nodeProxy = {
      activateRandomNode: jest.fn().mockResolvedValue({
        selector: "GLOBAL",
        selectors: ["GLOBAL"],
        node: "HK 01",
        delayMs: 88,
        testedNodes: 2,
        availableNodes: 1,
      }),
      activateNode: jest.fn(),
    };
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "sms-pool" } }) },
      nodeProxy,
    });

    await service.executeJob({
      id: "job-1",
      mode: "run",
      payloadJson: "{}",
    });

    expect(nodeProxy.activateRandomNode).toHaveBeenCalledTimes(1);
    expect(nodeProxy.activateNode).not.toHaveBeenCalled();
    expect(automation.runOnce).toHaveBeenCalledTimes(1);
    const eventRows = await db.select().from(schema.runEvents).orderBy(asc(schema.runEvents.createdAt));
    expect(eventRows.some((item) => item.message.includes("手机号已绑定新节点"))).toBe(true);
    expect(eventRows.some((item) => item.eventType === "log" && item.message.includes("手机号已绑定新节点"))).toBe(true);
    expect(eventRows.some((item) => item.eventType === "status" && item.message.includes("手机号已绑定新节点"))).toBe(true);
    expect(eventRows.some((item) => item.message === "运行开始" && item.metaJson.includes("\"node\":\"HK 01\""))).toBe(true);
    sqlite.close();
  });

  it("restores the SMS phone bound node proxy instead of selecting a new random node", async () => {
    const setNodeProxy = jest.fn().mockResolvedValue(undefined);
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => ({
        runId: options.runId,
        status: "completed",
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        artifactsDir: options.artifactsDir,
        finalUrl: "https://chatgpt.com/",
        email: "",
        browser: {},
        logs: [],
        result: {
          nodeProxy: await options.onSmsActivationReady({
            provider: "sms-pool",
            activationId: "order-1",
            phoneNumber: "15551234567",
            isNewActivation: false,
            requestedAnotherSms: true,
            round: 2,
            existingNodeProxy: "HK 01",
            setNodeProxy,
          }),
        },
      })),
    };
    const nodeProxy = {
      isNodeSelected: jest.fn().mockResolvedValue(true),
      activateRandomNode: jest.fn(),
      activateNode: jest.fn().mockResolvedValue({
        selector: "GLOBAL",
        selectors: ["GLOBAL"],
        node: "HK 01",
        delayMs: 66,
        testedNodes: 1,
        availableNodes: 1,
      }),
    };
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "sms-pool" } }) },
      nodeProxy,
    });

    await service.executeJob({
      id: "job-1",
      mode: "run",
      payloadJson: "{}",
    });

    expect(nodeProxy.activateNode).toHaveBeenCalledWith("HK 01");
    expect(nodeProxy.activateRandomNode).not.toHaveBeenCalled();
    expect(setNodeProxy).not.toHaveBeenCalled();
    const eventRows = await db.select().from(schema.runEvents).orderBy(asc(schema.runEvents.createdAt));
    expect(eventRows.some((item) => item.message.includes("手机号绑定节点已恢复"))).toBe(true);
    sqlite.close();
  });

  it("selects a new random node when the SMS phone bound node is no longer checked", async () => {
    const setNodeProxy = jest.fn().mockResolvedValue(undefined);
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => ({
        runId: options.runId,
        status: "completed",
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        artifactsDir: options.artifactsDir,
        finalUrl: "https://chatgpt.com/",
        email: "",
        browser: {},
        logs: [],
        result: {
          nodeProxy: await options.onSmsActivationReady({
            provider: "sms-pool",
            activationId: "order-1",
            phoneNumber: "15551234567",
            isNewActivation: false,
            requestedAnotherSms: true,
            round: 2,
            existingNodeProxy: "DE 01",
            setNodeProxy,
          }),
        },
      })),
    };
    const nodeProxy = {
      isNodeSelected: jest.fn().mockResolvedValue(false),
      activateRandomNode: jest.fn().mockResolvedValue({
        selector: "GLOBAL",
        selectors: ["GLOBAL"],
        node: "HK 01",
        delayMs: 66,
        testedNodes: 2,
        availableNodes: 1,
      }),
      activateNode: jest.fn(),
    };
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "sms-pool" } }) },
      nodeProxy,
    });

    await service.executeJob({
      id: "job-1",
      mode: "run",
      payloadJson: "{}",
    });

    expect(nodeProxy.isNodeSelected).toHaveBeenCalledWith("DE 01");
    expect(nodeProxy.activateNode).not.toHaveBeenCalled();
    expect(nodeProxy.activateRandomNode).toHaveBeenCalledTimes(1);
    expect(setNodeProxy).toHaveBeenCalledWith("HK 01");
    const eventRows = await db.select().from(schema.runEvents).orderBy(asc(schema.runEvents.createdAt));
    expect(eventRows.some((item) => item.message.includes("手机号已绑定新节点"))).toBe(true);
    expect(eventRows.some((item) => item.message.includes("手机号绑定节点已恢复"))).toBe(false);
    sqlite.close();
  });

  it("continues automation when node proxy activation fails", async () => {
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => {
        const selection = await options.onSmsActivationReady({
          provider: "sms-pool",
          activationId: "order-1",
          phoneNumber: "15551234567",
          isNewActivation: false,
          requestedAnotherSms: true,
          round: 2,
          existingNodeProxy: "HK 01",
          setNodeProxy: jest.fn().mockResolvedValue(undefined),
        });
        await options.onStart({
          runId: options.runId,
          artifactsDir: options.artifactsDir,
          email: "",
          browser: {},
          startedAt: new Date().toISOString(),
          finalUrl: "https://chatgpt.com/",
          mode: "run",
          logs: [],
        });
        return {
          runId: options.runId,
          status: "completed",
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          artifactsDir: options.artifactsDir,
          finalUrl: "https://chatgpt.com/",
          email: "",
          browser: {},
          logs: [],
          result: { nodeProxy: selection },
        };
      }),
    };
    const nodeProxy = {
      isNodeSelected: jest.fn().mockResolvedValue(true),
      activateRandomNode: jest.fn(),
      activateNode: jest.fn().mockRejectedValue(new Error("Clash 控制接口失败: HTTP 504 {\"message\":\"Timeout\"}")),
    };
    const { sqlite, db } = createDb();
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "sms-pool" } }) },
      nodeProxy,
    });

    const result = await service.executeJob({
      id: "job-1",
      mode: "run",
      payloadJson: "{}",
    });

    expect(nodeProxy.activateNode).toHaveBeenCalledWith("HK 01");
    expect(nodeProxy.activateRandomNode).not.toHaveBeenCalled();
    expect(automation.runOnce).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("completed");
    expect(result.result?.nodeProxy).toBeNull();
    const eventRows = await db.select().from(schema.runEvents).orderBy(asc(schema.runEvents.createdAt));
    expect(eventRows.some((item) => item.message === "节点代理切换失败，跳过本轮代理切换继续任务")).toBe(true);
    expect(eventRows.some((item) => item.metaJson.includes("HTTP 504"))).toBe(true);
    sqlite.close();
  });

  it("persists live run logs into run_events during execution", async () => {
    const { sqlite, db } = createDb();
    const startedAt = "2026-04-15T03:34:24.000Z";
    const finishedAt = "2026-04-15T03:34:27.000Z";
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => {
        await options.onStart({
          runId: options.runId,
          artifactsDir: options.artifactsDir,
          email: "user@example.com",
          browser: {
            provider: "cloakbrowser",
            requestedExecutablePath: "",
            actualExecutablePath: "",
            browserVersion: "1.0",
            headless: false,
            fingerprintSeedUsed: "",
          },
          startedAt,
          finalUrl: "https://chatgpt.com",
          mode: "run",
          logs: [{
            timestamp: startedAt,
            level: "info",
            emoji: "ℹ️",
            message: "准备启动浏览器",
            meta: {},
          }],
        });
        await options.onLog({
          index: 1,
          entry: {
            timestamp: "2026-04-15T03:34:26.000Z",
            level: "step",
            emoji: "🪜",
            message: "开始步骤 1/3: fill-email",
            meta: { action: "input", selector: "#email" },
          },
        });
        await options.onLog({
          index: 2,
          entry: {
            timestamp: finishedAt,
            level: "success",
            emoji: "✅",
            message: "流程执行完成",
            meta: {},
          },
        });
        return {
          runId: options.runId,
          status: "completed",
          startedAt,
          finishedAt,
          artifactsDir: options.artifactsDir,
          finalUrl: "https://chatgpt.com/",
          email: "user@example.com",
          browser: {
            provider: "cloakbrowser",
            requestedExecutablePath: "",
            actualExecutablePath: "",
            browserVersion: "1.0",
            headless: false,
            fingerprintSeedUsed: "",
          },
          logs: [
            {
              timestamp: startedAt,
              level: "info",
              emoji: "ℹ️",
              message: "准备启动浏览器",
              meta: {},
            },
            {
              timestamp: "2026-04-15T03:34:26.000Z",
              level: "step",
              emoji: "🪜",
              message: "开始步骤 1/3: fill-email",
              meta: { action: "input", selector: "#email" },
            },
            {
              timestamp: finishedAt,
              level: "success",
              emoji: "✅",
              message: "流程执行完成",
              meta: {},
            },
          ],
        };
      }),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) },
    });

    await service.executeJob({
      id: "job-run-events-1",
      mode: "run",
      payloadJson: "{}",
    });

    const runId = automation.runOnce.mock.calls[0][0].runId;
    const entries = await listRunLogEntries(db, runId);
    expect(entries.map((item) => item.message)).toEqual(expect.arrayContaining([
      "准备启动浏览器",
      "开始步骤 1/3: fill-email",
      "流程执行完成",
      "运行准备开始",
    ]));
    const eventRows = await db.select().from(schema.runEvents).where(eq(schema.runEvents.runId, runId)).orderBy(asc(schema.runEvents.eventType), asc(schema.runEvents.sequence));
    expect(eventRows.some((item) => item.eventType === "status" && item.message === "运行开始")).toBe(true);
    expect(eventRows.some((item) => item.eventType === "browser" && item.message === "浏览器已连接")).toBe(true);
    expect(eventRows.some((item) => item.eventType === "step" && item.message === "步骤开始: fill-email")).toBe(true);

    sqlite.close();
  });

  it("stores only a recent log summary on runs while keeping full events", async () => {
    const { sqlite, db } = createDb();
    const startedAt = "2026-04-15T03:34:24.000Z";
    const finishedAt = "2026-04-15T03:35:24.000Z";
    const logs = Array.from({ length: 25 }).map((_, index) => ({
      timestamp: new Date(Date.parse(startedAt) + (index * 1000)).toISOString(),
      level: index === 24 ? "success" : "info",
      emoji: index === 24 ? "✅" : "ℹ️",
      message: `log-${index + 1}`,
      meta: {},
    }));
    const automation = {
      runOnce: jest.fn().mockImplementation(async (options: any) => ({
        runId: options.runId,
        status: "completed",
        startedAt,
        finishedAt,
        artifactsDir: options.artifactsDir,
        finalUrl: "https://chatgpt.com/",
        email: "user@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "1.0",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs,
      })),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) },
    });

    const result = await service.executeJob({
      id: "job-log-summary-1",
      mode: "run",
      payloadJson: "{}",
    });
    await service.completeJob({
      id: "job-log-summary-1",
      batchId: null,
    }, result);

    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, result.runId));
    const eventLogs = await listRunLogEntries(db, result.runId);
    const storedSummary = JSON.parse(String(run?.logsJson || "[]"));

    expect(eventLogs).toHaveLength(26);
    expect(eventLogs.some((item) => item.message === "运行准备开始")).toBe(true);
    expect(storedSummary).toHaveLength(20);
    expect(storedSummary[0]?.message).toBe("log-6");
    expect(storedSummary[19]?.message).toBe("log-25");

    sqlite.close();
  });

  it("reports automation failures without leaking a headless config flag", async () => {
    const { sqlite, db } = createDb();
    const automation = {
      runOnce: jest.fn().mockRejectedValue(new Error("boom")),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) },
    });

    const result = await service.executeJob({
      id: "job-2",
      mode: "run",
      payloadJson: JSON.stringify({
        debug: true,
      }),
    });

    expect(result.status).toBe("failed");
    expect(result.browser.headless).toBe(false);
    expect(automation.runOnce).toHaveBeenCalledTimes(1);
    sqlite.close();
  });

  it("keeps pending jobs runnable when one batch job fails", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    await db.insert(schema.jobBatches).values({
      id: "b4",
      name: "batch",
      mode: "sequential",
      totalCount: 2,
      completedCount: 0,
      status: "running",
      payloadTemplateJson: "{}",
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.jobs).values([
      {
        id: "j-running",
        batchId: "b4",
        sequenceIndex: 1,
        mode: "run",
        status: "running",
        payloadJson: "{}",
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        runId: "r2",
        artifactsDir: "/tmp/run-r2",
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-pending",
        batchId: "b4",
        sequenceIndex: 2,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    const service = new JobsService({ db } as any, {} as any, {} as any, { setNumber: jest.fn() } as any, createProviderRegistry() as any);
    const result = {
      runId: "r2",
      status: "failed" as const,
      startedAt: now,
      finishedAt: now,
      artifactsDir: "/tmp/run-r2",
      finalUrl: "https://chatgpt.com/",
      email: "user@example.com",
      browser: {
        provider: "cloakbrowser",
        requestedExecutablePath: "",
        actualExecutablePath: "",
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: "",
      },
      logs: [],
      error: "boom",
    };

    await service.failJob(
      {
        id: "j-running",
        batchId: "b4",
      },
      result as any,
    );

    const stoppedJobs = await db.select().from(schema.jobs).orderBy(asc(schema.jobs.sequenceIndex));
    const [batch] = await db.select().from(schema.jobBatches).where(eq(schema.jobBatches.id, "b4"));

    expect(stoppedJobs.map((job) => job.status)).toEqual(["failed", "pending"]);
    expect(stoppedJobs.map((job) => job.errorText)).toEqual(["boom", null]);
    expect(batch?.status).toBe("running");

    sqlite.close();
  });

  it("does not create placeholder accounts for failed runs without OAuth tokens", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const service = new JobsService({ db } as any, {} as any, {} as any, {} as any, createProviderRegistry() as any);
    const result = {
      runId: "r-failed-no-token",
      status: "failed" as const,
      startedAt: now,
      finishedAt: now,
      artifactsDir: "/tmp/run-r-failed-no-token",
      finalUrl: "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup",
      email: "placeholder@example.com",
      browser: {
        provider: "cloakbrowser",
        requestedExecutablePath: "",
        actualExecutablePath: "",
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: "",
      },
      logs: [],
      error: "OAuth 未完成，未拿到回调或令牌",
      tokenSnapshot: null,
      accountSnapshot: null,
    };

    await service.failJob(
      {
        id: "job-failed-no-token",
        batchId: null,
      },
      result as any,
    );

    const accounts = await db.select().from(schema.accounts).where(eq(schema.accounts.runId, "r-failed-no-token"));
    expect(accounts).toEqual([]);

    sqlite.close();
  });

  it("adds failed Sub2API recovery accounts to the local disabled list", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const payload = {
      mailboxSource: "sub2api-error",
      sub2apiAccountId: 42,
    };
    const resources = {
      markSub2ApiErrorAccountDisabled: jest.fn().mockResolvedValue(null),
    };
    const service = new (JobsService as any)(
      { db },
      {},
      {},
      {},
      createProviderRegistry(),
      undefined,
      resources,
    );
    await db.insert(schema.jobs).values({
      id: "job-sub2api-recovery-failed",
      batchId: null,
      sequenceIndex: null,
      mode: "oauth-only",
      status: "running",
      payloadJson: JSON.stringify(payload),
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    });
    const result = {
      runId: "run-sub2api-recovery-failed",
      status: "failed" as const,
      startedAt: now,
      finishedAt: now,
      artifactsDir: "/tmp/run-sub2api-recovery-failed",
      finalUrl: "https://chatgpt.com/",
      email: "recover@example.com",
      browser: {
        provider: "cloakbrowser",
        requestedExecutablePath: "",
        actualExecutablePath: "",
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: "",
      },
      logs: [],
      error: "429 Resource has been exhausted",
      tokenSnapshot: null,
      accountSnapshot: null,
    };

    await service.failJob(
      {
        id: "job-sub2api-recovery-failed",
        batchId: null,
        payloadJson: JSON.stringify(payload),
      },
      result as any,
    );

    expect(resources.markSub2ApiErrorAccountDisabled).toHaveBeenCalledWith({
      accountId: 42,
      email: "recover@example.com",
      reason: "429 Resource has been exhausted",
    });

    sqlite.close();
  });

  it("adds phone-required Sub2API recovery accounts to the local disabled list when SMS is disabled", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const payload = {
      mailboxSource: "sub2api-error",
      sub2apiAccountId: 42,
    };
    const resources = {
      markSub2ApiErrorAccountPhoneVerification: jest.fn().mockResolvedValue({ ok: true }),
      markSub2ApiErrorAccountDisabled: jest.fn().mockResolvedValue(null),
    };
    const sub2api = {
      resolveConfig: jest.fn().mockReturnValue({
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      }),
    };
    const service = createJobsService({
      drizzle: { db },
      sub2api,
      settings: {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "none" } }),
      },
      resources,
    });
    await db.insert(schema.jobs).values({
      id: "job-sub2api-phone-required-sms-off",
      batchId: null,
      sequenceIndex: null,
      mode: "oauth-only",
      status: "running",
      payloadJson: JSON.stringify(payload),
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    });

    await service.failJob(
      {
        id: "job-sub2api-phone-required-sms-off",
        batchId: null,
        payloadJson: JSON.stringify(payload),
      },
      {
        runId: "run-sub2api-phone-required-sms-off",
        status: "failed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-sub2api-phone-required-sms-off",
        finalUrl: "https://auth.openai.com/phone-verification",
        email: "recover@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        error: "OAuth 流程进入手机号验证",
        tokenSnapshot: null,
        accountSnapshot: null,
      } as any,
    );

    expect(resources.markSub2ApiErrorAccountPhoneVerification).not.toHaveBeenCalled();
    expect(sub2api.resolveConfig).not.toHaveBeenCalled();
    expect(resources.markSub2ApiErrorAccountDisabled).toHaveBeenCalledWith({
      accountId: 42,
      email: "recover@example.com",
      reason: "手机号验证",
    });

    sqlite.close();
  });

  it("marks phone-required Sub2API recovery accounts normal and unschedulable remotely when SMS is enabled", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const payload = {
      mailboxSource: "sub2api-error",
      sub2apiAccountId: 42,
    };
    const resources = {
      markSub2ApiErrorAccountPhoneVerification: jest.fn().mockResolvedValue({ ok: true }),
      markSub2ApiErrorAccountDisabled: jest.fn().mockResolvedValue(null),
    };
    const service = createJobsService({
      drizzle: { db },
      sub2api: {
        resolveConfig: jest.fn().mockReturnValue({
          apiUrl: "https://sub2api.example.com",
          apiKey: "secret",
        }),
      },
      settings: {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "sms-pool" } }),
      },
      resources,
    });
    await db.insert(schema.jobs).values({
      id: "job-sub2api-phone-required",
      batchId: null,
      sequenceIndex: null,
      mode: "oauth-only",
      status: "running",
      payloadJson: JSON.stringify(payload),
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    });

    await service.failJob(
      {
        id: "job-sub2api-phone-required",
        batchId: null,
        payloadJson: JSON.stringify(payload),
      },
      {
        runId: "run-sub2api-phone-required",
        status: "failed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-sub2api-phone-required",
        finalUrl: "https://auth.openai.com/phone-verification",
        email: "recover@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        error: "OAuth 流程进入手机号验证",
        tokenSnapshot: null,
        accountSnapshot: null,
      } as any,
    );

    expect(resources.markSub2ApiErrorAccountPhoneVerification).toHaveBeenCalledWith({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      accountId: 42,
      email: "recover@example.com",
    });
    expect(resources.markSub2ApiErrorAccountDisabled).not.toHaveBeenCalled();

    sqlite.close();
  });

  it("does not pause runtime when a Sub2API recovery job cannot resolve its remote mailbox", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const payload = {
      oauthOnly: true,
      mailboxSource: "sub2api-error",
      sub2apiAccountId: 42,
    };
    await db.insert(schema.jobBatches).values({
      id: "b-sub2api-missing",
      name: "Sub2API-Recovery",
      mode: "sequential",
      totalCount: 2,
      completedCount: 0,
      status: "running",
      payloadTemplateJson: JSON.stringify({
        oauthOnly: true,
        mailboxSource: "sub2api-error",
      }),
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.jobs).values([
      {
        id: "j-sub2api-missing-running",
        batchId: "b-sub2api-missing",
        sequenceIndex: 1,
        mode: "oauth-only",
        status: "running",
        payloadJson: JSON.stringify(payload),
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        runId: "r-sub2api-missing",
        artifactsDir: "/tmp/r-sub2api-missing",
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-sub2api-missing-pending",
        batchId: "b-sub2api-missing",
        sequenceIndex: 2,
        mode: "oauth-only",
        status: "pending",
        payloadJson: JSON.stringify({
          oauthOnly: true,
          mailboxSource: "sub2api-error",
          sub2apiAccountId: 43,
        }),
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    const automation = {
      stopAllActiveRuns: jest.fn().mockResolvedValue(0),
    };
    const settings = {
      getJson: jest.fn(async (_key, fallback) => fallback),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const resources = {
      markSub2ApiErrorAccountDisabled: jest.fn().mockResolvedValue(null),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      settings,
      resources,
    });

    await service.failJob(
      {
        id: "j-sub2api-missing-running",
        batchId: "b-sub2api-missing",
        payloadJson: JSON.stringify(payload),
      },
      {
        runId: "r-sub2api-missing",
        status: "failed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/r-sub2api-missing",
        finalUrl: "",
        email: "recover@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        error: "MailPool 邮箱池已耗尽",
        tokenSnapshot: null,
        accountSnapshot: null,
      } as any,
    );

    const jobRows = await db.select().from(schema.jobs).orderBy(asc(schema.jobs.sequenceIndex));
    const [batch] = await db.select().from(schema.jobBatches).where(eq(schema.jobBatches.id, "b-sub2api-missing"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-sub2api-missing"));

    expect(automation.stopAllActiveRuns).not.toHaveBeenCalled();
    expect(settings.setJson).not.toHaveBeenCalledWith(
      "runtime_schedule_cursor",
      expect.objectContaining({
        skippedReason: "mailbox-pool-empty",
      }),
    );
    expect(jobRows.map(job => job.status)).toEqual(["failed", "pending"]);
    expect(jobRows.map(job => job.errorText)).toEqual(["MailPool 邮箱池已耗尽", null]);
    expect(batch?.status).toBe("running");
    expect(run?.status).toBe("failed");
    expect(run?.errorText).toBe("MailPool 邮箱池已耗尽");

    sqlite.close();
  });

  it("does not persist accounts when a run fails after account data has been captured", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const service = new JobsService({ db } as any, {} as any, {} as any, {} as any, createProviderRegistry() as any);
    const result = {
      runId: "r-failed-account",
      status: "failed" as const,
      startedAt: now,
      finishedAt: now,
      artifactsDir: "/tmp/run-failed-account",
      finalUrl: "https://chatgpt.com/",
      email: "disabled@example.com",
      browser: {
        provider: "cloakbrowser",
        requestedExecutablePath: "",
        actualExecutablePath: "",
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: "",
      },
      logs: [],
      error: "流程执行失败",
      tokenSnapshot: null,
      accountSnapshot: {
        id: "r-failed-account",
        createdAt: now,
        input: {
          email: "disabled@example.com",
          password: "secret",
          name: "Disabled User",
          birthdate: "1990-01-01",
        },
        result: {
          finalUrl: "https://chatgpt.com/",
          refreshTokenPresent: false,
        },
        error: "流程执行失败",
        artifacts: {
          runJson: "/tmp/run-failed-account/run.json",
          directory: "/tmp/run-failed-account",
        },
      },
    };

    await service.failJob(
      {
        id: "job-failed-account",
        batchId: null,
      },
      result as any,
    );

    const [account] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, "r-failed-account"));
    expect(account).toBeUndefined();

    sqlite.close();
  });

  it("pauses runtime when the mailbox pool is exhausted", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobBatches).values({
      id: "b-mailpool-empty",
      name: "batch",
      mode: "sequential",
      totalCount: 2,
      completedCount: 0,
      status: "running",
      payloadTemplateJson: "{}",
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.jobs).values([
      {
        id: "j-mailpool-running",
        batchId: "b-mailpool-empty",
        sequenceIndex: 1,
        mode: "run",
        status: "running",
        payloadJson: "{}",
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        runId: "r-mailpool-running",
        artifactsDir: "/tmp/run-mailpool-running",
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-mailpool-pending",
        batchId: "b-mailpool-empty",
        sequenceIndex: 2,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    await db.insert(schema.runs).values({
      id: "r-mailpool-running",
      jobId: "j-mailpool-running",
      status: "running",
      startedAt: now,
      finishedAt: now,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-mailpool-running",
      browserJson: JSON.stringify({ lifecycleState: "open" }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = {
      stopAllActiveRuns: jest.fn().mockResolvedValue(1),
    };
    const settings = {
      setNumber: jest.fn().mockResolvedValue(undefined),
      getJson: jest.fn(async (key, fallback) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            timezone: "Asia/Shanghai",
            windows: [],
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobsService({ db } as any, automation as any, {} as any, settings as any, createProviderRegistry() as any);
    const result = {
      runId: "r-mailpool-running",
      status: "failed" as const,
      startedAt: now,
      finishedAt: now,
      artifactsDir: "/tmp/run-mailpool-running",
      finalUrl: null,
      email: "user@example.com",
      browser: {
        provider: "cloakbrowser",
        requestedExecutablePath: "",
        actualExecutablePath: "",
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: "",
      },
      logs: [],
      error: "MailPool 邮箱池已耗尽",
    };

    await service.failJob(
      {
        id: "j-mailpool-running",
        batchId: "b-mailpool-empty",
      },
      result as any,
    );

    const stoppedJobs = await db.select().from(schema.jobs).orderBy(asc(schema.jobs.sequenceIndex));
    const [batch] = await db.select().from(schema.jobBatches).where(eq(schema.jobBatches.id, "b-mailpool-empty"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-mailpool-running"));
    const events = await db.select().from(schema.runEvents).where(eq(schema.runEvents.runId, "r-mailpool-running"));

    expect(automation.stopAllActiveRuns).toHaveBeenCalledWith("mailpool-exhausted");
    expect(stoppedJobs.map((job) => job.status)).toEqual(["failed", "failed"]);
    expect(stoppedJobs.map((job) => job.errorText)).toEqual(["邮箱池已空，请补充账号", "邮箱池已空，请补充账号"]);
    expect(batch?.status).toBe("failed");
    expect(run?.status).toBe("warning");
    expect(run?.errorText).toBe("邮箱池已空，请补充账号");
    expect(settings.setJson).toHaveBeenCalledWith(
      "runtime_schedule_cursor",
      expect.objectContaining({
        pendingSlotKey: "",
        nextAdvanceMs: 0,
        skippedReason: "mailbox-pool-empty",
      }),
    );
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: "warn",
          message: "邮箱池已空，请补充账号",
        }),
      ]),
    );

    sqlite.close();
  });

  it("pauses runtime when the mail provider config is invalid", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobBatches).values({
      id: "b-mailpool-config",
      name: "batch",
      mode: "sequential",
      totalCount: 2,
      completedCount: 0,
      status: "running",
      payloadTemplateJson: "{}",
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.jobs).values([
      {
        id: "j-mailpool-config-running",
        batchId: "b-mailpool-config",
        sequenceIndex: 1,
        mode: "run",
        status: "running",
        payloadJson: "{}",
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        runId: "r-mailpool-config-running",
        artifactsDir: "/tmp/run-mailpool-config-running",
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-mailpool-config-pending",
        batchId: "b-mailpool-config",
        sequenceIndex: 2,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    await db.insert(schema.runs).values({
      id: "r-mailpool-config-running",
      jobId: "j-mailpool-config-running",
      status: "running",
      startedAt: now,
      finishedAt: now,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-mailpool-config-running",
      browserJson: JSON.stringify({ lifecycleState: "open" }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = {
      stopAllActiveRuns: jest.fn().mockResolvedValue(1),
    };
    const settings = {
      setNumber: jest.fn().mockResolvedValue(undefined),
      getJson: jest.fn(async (key, fallback) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            timezone: "Asia/Shanghai",
            windows: [],
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobsService({ db } as any, automation as any, {} as any, settings as any, createProviderRegistry() as any);
    const result = {
      runId: "r-mailpool-config-running",
      status: "failed" as const,
      startedAt: now,
      finishedAt: now,
      artifactsDir: "/tmp/run-mailpool-config-running",
      finalUrl: null,
      email: "user@example.com",
      browser: {
        provider: "cloakbrowser",
        requestedExecutablePath: "",
        actualExecutablePath: "",
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: "",
      },
      logs: [],
      error: "MailPool 配置不完整，需要 mailPoolEmail",
    };

    await service.failJob(
      {
        id: "j-mailpool-config-running",
        batchId: "b-mailpool-config",
      },
      result as any,
    );

    const stoppedJobs = await db.select().from(schema.jobs).orderBy(asc(schema.jobs.sequenceIndex));
    const [batch] = await db.select().from(schema.jobBatches).where(eq(schema.jobBatches.id, "b-mailpool-config"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-mailpool-config-running"));
    const events = await db.select().from(schema.runEvents).where(eq(schema.runEvents.runId, "r-mailpool-config-running"));

    expect(automation.stopAllActiveRuns).not.toHaveBeenCalled();
    expect(stoppedJobs.map((job) => job.status)).toEqual(["failed", "failed"]);
    expect(stoppedJobs.map((job) => job.errorText)).toEqual([
      "MailPool 配置不完整，需要 mailPoolEmail",
      "MailPool 配置不完整，需要 mailPoolEmail",
    ]);
    expect(batch?.status).toBe("failed");
    expect(run?.status).toBe("failed");
    expect(run?.errorText).toBe("MailPool 配置不完整，需要 mailPoolEmail");
    expect(settings.setJson).toHaveBeenCalledWith(
      "runtime_schedule_cursor",
      expect.objectContaining({
        pendingSlotKey: "",
        nextAdvanceMs: 0,
        skippedReason: "mail-provider-config-invalid",
      }),
    );
    expect(settings.setJson).toHaveBeenCalledWith(
      "runtime_schedule_config",
      expect.objectContaining({
        enabled: false,
      }),
    );
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: "error",
          message: "邮箱通道配置错误，已暂停定时任务",
        }),
      ]),
    );

    sqlite.close();
  });

  it("pauses runtime and schedule when SMS provider has no balance", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobBatches).values({
      id: "b-sms-no-balance",
      name: "batch",
      mode: "sequential",
      totalCount: 1,
      completedCount: 0,
      status: "running",
      payloadTemplateJson: JSON.stringify({
        startUrl: "https://chatgpt.com",
        __config: {
          completionTarget: { kind: "sms-bindings", count: 1 },
        },
      }),
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.jobs).values([
      {
        id: "j-sms-no-balance-running",
        batchId: "b-sms-no-balance",
        sequenceIndex: 1,
        mode: "run",
        status: "running",
        payloadJson: "{}",
        createdAt: now,
        startedAt: now,
        finishedAt: null,
        runId: "r-sms-no-balance-running",
        artifactsDir: "/tmp/run-sms-no-balance-running",
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-sms-no-balance-pending",
        batchId: "b-sms-no-balance",
        sequenceIndex: 2,
        mode: "run",
        status: "pending",
        payloadJson: "{}",
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    await db.insert(schema.runs).values({
      id: "r-sms-no-balance-running",
      jobId: "j-sms-no-balance-running",
      status: "running",
      startedAt: now,
      finishedAt: now,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-sms-no-balance-running",
      browserJson: JSON.stringify({ lifecycleState: "open" }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = {
      stopAllActiveRuns: jest.fn().mockResolvedValue(1),
    };
    const settings = {
      setNumber: jest.fn().mockResolvedValue(undefined),
      getJson: jest.fn(async (key, fallback) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            timezone: "Asia/Shanghai",
            windows: [],
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobsService({ db } as any, automation as any, {} as any, settings as any, createProviderRegistry() as any);
    const error = "SMSPool /purchase/sms 请求失败: <p>Pool <b>Foxtrot</b>: Insufficient balance, the price is: 0.07 while you only have: 0.02</p>";
    const result = {
      runId: "r-sms-no-balance-running",
      status: "failed" as const,
      startedAt: now,
      finishedAt: now,
      artifactsDir: "/tmp/run-sms-no-balance-running",
      finalUrl: null,
      email: "user@example.com",
      browser: {
        provider: "cloakbrowser",
        requestedExecutablePath: "",
        actualExecutablePath: "",
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: "",
      },
      logs: [],
      error,
    };

    await service.failJob(
      {
        id: "j-sms-no-balance-running",
        batchId: "b-sms-no-balance",
      },
      result as any,
    );

    const stoppedJobs = await db.select().from(schema.jobs).orderBy(asc(schema.jobs.sequenceIndex));
    const [batch] = await db.select().from(schema.jobBatches).where(eq(schema.jobBatches.id, "b-sms-no-balance"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-sms-no-balance-running"));
    const events = await db.select().from(schema.runEvents).where(eq(schema.runEvents.runId, "r-sms-no-balance-running"));

    expect(automation.stopAllActiveRuns).toHaveBeenCalledWith("sms-provider-no-balance");
    expect(stoppedJobs).toHaveLength(2);
    expect(stoppedJobs.map((job) => job.status)).toEqual(["failed", "failed"]);
    expect(stoppedJobs.map((job) => job.errorText)).toEqual([
      error,
      "SMS 余额不足，已停止任务和定时任务",
    ]);
    expect(batch?.status).toBe("failed");
    expect(run?.status).toBe("failed");
    expect(run?.errorText).toBe(error);
    expect(settings.setJson).toHaveBeenCalledWith(
      "runtime_schedule_config",
      expect.objectContaining({
        enabled: false,
      }),
    );
    expect(settings.setJson).toHaveBeenCalledWith(
      "runtime_schedule_cursor",
      expect.objectContaining({
        pendingSlotKey: "",
        nextAdvanceMs: 0,
        skippedReason: "sms-provider-no-balance",
      }),
    );
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          level: "error",
          message: "SMS 余额不足，已停止任务和定时任务",
        }),
      ]),
    );

    sqlite.close();
  });

  it("reconciles stale starting jobs when the browser never comes up", async () => {
    const { sqlite, db } = createDb();
    const startedAt = new Date(Date.now() - 181_000).toISOString();

    await db.insert(schema.jobs).values({
      id: "j-stale-starting",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "starting",
      payloadJson: "{}",
      createdAt: startedAt,
      startedAt,
      finishedAt: null,
      runId: null,
      artifactsDir: null,
      finalUrl: null,
      errorText: null,
    });

    const automation = { getActiveRunIds: jest.fn().mockReturnValue([]) };
    const service = new JobsService({ db } as any, automation as any, {} as any, {} as any, createProviderRegistry() as any);

    await service.reconcileRuntimeState();

    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, "j-stale-starting"));
    expect(job?.status).toBe("failed");
    expect(job?.errorText).toBe("浏览器未成功启动，任务状态已回收");

    sqlite.close();
  });

  it("reconciles stale Sub2API recovery starts without stopping the remaining recovery batch", async () => {
    const { sqlite, db } = createDb();
    const startedAt = new Date(Date.now() - 181_000).toISOString();

    await db.insert(schema.jobBatches).values({
      id: "b-sub2api-stale-starting",
      name: "Sub2API-Recovery",
      mode: "sequential",
      totalCount: 2,
      completedCount: 0,
      status: "running",
      payloadTemplateJson: JSON.stringify({
        oauthOnly: true,
        mailboxSource: "sub2api-error",
      }),
      createdAt: startedAt,
      updatedAt: startedAt,
    });
    await db.insert(schema.jobs).values([
      {
        id: "j-sub2api-stale-starting",
        batchId: "b-sub2api-stale-starting",
        sequenceIndex: 1,
        mode: "oauth-only",
        status: "starting",
        payloadJson: JSON.stringify({
          oauthOnly: true,
          mailboxSource: "sub2api-error",
          sub2apiAccountId: 42,
          sub2apiAccountEmail: "recover-stale@example.com",
        }),
        createdAt: startedAt,
        startedAt,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
      {
        id: "j-sub2api-stale-pending",
        batchId: "b-sub2api-stale-starting",
        sequenceIndex: 2,
        mode: "oauth-only",
        status: "pending",
        payloadJson: JSON.stringify({
          oauthOnly: true,
          mailboxSource: "sub2api-error",
          sub2apiAccountId: 43,
        }),
        createdAt: startedAt,
        startedAt: null,
        finishedAt: null,
        runId: null,
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);

    const automation = { getActiveRunIds: jest.fn().mockReturnValue([]) };
    const resources = {
      markSub2ApiErrorAccountDisabled: jest.fn().mockResolvedValue(null),
    };
    const service = createJobsService({
      drizzle: { db },
      automation,
      resources,
    });

    await service.reconcileRuntimeState();

    const jobRows = await db.select().from(schema.jobs).orderBy(asc(schema.jobs.sequenceIndex));
    const [batch] = await db.select().from(schema.jobBatches).where(eq(schema.jobBatches.id, "b-sub2api-stale-starting"));
    expect(jobRows.map(job => job.status)).toEqual(["failed", "pending"]);
    expect(jobRows.map(job => job.errorText)).toEqual(["浏览器未成功启动，任务状态已回收", null]);
    expect(batch?.status).toBe("running");
    expect(resources.markSub2ApiErrorAccountDisabled).toHaveBeenCalledWith({
      accountId: 42,
      email: "recover-stale@example.com",
      reason: "浏览器未成功启动，任务状态已回收",
    });

    sqlite.close();
  });

  it("reconciles stale running runs when the browser process is gone", async () => {
    const { sqlite, db } = createDb();
    const now = new Date(Date.now() - 20_000).toISOString();

    await db.insert(schema.jobs).values({
      id: "j-running-stale",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-stale",
      artifactsDir: "/tmp/run-stale",
      finalUrl: null,
      errorText: null,
    });

    await db.insert(schema.runs).values({
      id: "r-stale",
      jobId: "j-running-stale",
      status: "running",
      startedAt: now,
      finishedAt: now,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-stale",
      browserJson: JSON.stringify({
        debugPort: 1,
        lifecycleState: "open",
      }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = { getActiveRunIds: jest.fn().mockReturnValue([]) };
    const service = new JobsService({ db } as any, automation as any, {} as any, {} as any, createProviderRegistry() as any);
    const isDebugBrowserAliveSpy = jest.spyOn(browserUtils, "isDebugBrowserAlive").mockResolvedValue(false);

    await service.reconcileRuntimeState();

    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, "j-running-stale"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-stale"));
    const browser = JSON.parse(String(run?.browserJson || "{}"));

    expect(job?.status).toBe("failed");
    expect(job?.errorText).toBe("浏览器进程已退出，运行状态已回收");
    expect(run?.status).toBe("failed");
    expect(run?.errorText).toBe("浏览器进程已退出，运行状态已回收");
    expect(browser.lifecycleState).toBe("closed");
    expect(typeof browser.closedAt).toBe("string");
    isDebugBrowserAliveSpy.mockRestore();

    sqlite.close();
  });

  it("does not reconcile freshly started running runs during the grace window", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values({
      id: "j-running-fresh",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-fresh",
      artifactsDir: "/tmp/run-fresh",
      finalUrl: null,
      errorText: null,
    });

    await db.insert(schema.runs).values({
      id: "r-fresh",
      jobId: "j-running-fresh",
      status: "running",
      startedAt: now,
      finishedAt: now,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-fresh",
      browserJson: JSON.stringify({
        debugPort: 1,
        lifecycleState: "open",
      }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = { getActiveRunIds: jest.fn().mockReturnValue([]) };
    const service = new JobsService({ db } as any, automation as any, {} as any, {} as any, createProviderRegistry() as any);
    const isDebugBrowserAliveSpy = jest.spyOn(browserUtils, "isDebugBrowserAlive").mockResolvedValue(false);

    await service.reconcileRuntimeState();

    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, "j-running-fresh"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-fresh"));

    expect(job?.status).toBe("running");
    expect(job?.errorText).toBeNull();
    expect(run?.status).toBe("running");
    expect(run?.errorText).toBeNull();
    expect(isDebugBrowserAliveSpy).not.toHaveBeenCalled();
    isDebugBrowserAliveSpy.mockRestore();

    sqlite.close();
  });

  it("does not reconcile pre-browser running runs during startup preflight", async () => {
    const { sqlite, db } = createDb();
    const startedAt = new Date(Date.now() - 30_000).toISOString();

    await db.insert(schema.jobs).values({
      id: "j-running-pre-browser",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: startedAt,
      startedAt,
      finishedAt: null,
      runId: "r-pre-browser",
      artifactsDir: "/tmp/run-pre-browser",
      finalUrl: null,
      errorText: null,
    });

    await db.insert(schema.runs).values({
      id: "r-pre-browser",
      jobId: "j-running-pre-browser",
      status: "running",
      startedAt,
      finishedAt: startedAt,
      email: "",
      finalUrl: "https://chatgpt.com",
      artifactsDir: "/tmp/run-pre-browser",
      browserJson: JSON.stringify({
        provider: "cloakbrowser",
        lifecycleState: "open",
      }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = { getActiveRunIds: jest.fn().mockReturnValue([]) };
    const service = new JobsService({ db } as any, automation as any, {} as any, {} as any, createProviderRegistry() as any);
    const isDebugBrowserAliveSpy = jest.spyOn(browserUtils, "isDebugBrowserAlive").mockResolvedValue(false);

    await service.reconcileRuntimeState();

    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, "j-running-pre-browser"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-pre-browser"));

    expect(job?.status).toBe("running");
    expect(job?.errorText).toBeNull();
    expect(run?.status).toBe("running");
    expect(run?.errorText).toBeNull();
    expect(isDebugBrowserAliveSpy).not.toHaveBeenCalled();
    isDebugBrowserAliveSpy.mockRestore();

    sqlite.close();
  });

  it("does not reconcile running runs while artifacts are still updating", async () => {
    const { sqlite, db } = createDb();
    const startedAt = new Date(Date.now() - 30_000).toISOString();
    const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-run-active-"));
    fs.writeFileSync(
      path.join(artifactsDir, "run.json"),
      JSON.stringify({ runId: "r-active-artifacts", status: "running", logs: [] }),
      "utf8",
    );

    await db.insert(schema.jobs).values({
      id: "j-running-artifacts",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: startedAt,
      startedAt,
      finishedAt: null,
      runId: "r-active-artifacts",
      artifactsDir,
      finalUrl: null,
      errorText: null,
    });

    await db.insert(schema.runs).values({
      id: "r-active-artifacts",
      jobId: "j-running-artifacts",
      status: "running",
      startedAt,
      finishedAt: startedAt,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir,
      browserJson: JSON.stringify({
        debugPort: 1,
        lifecycleState: "open",
      }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const automation = { getActiveRunIds: jest.fn().mockReturnValue([]) };
    const service = new JobsService({ db } as any, automation as any, {} as any, {} as any, createProviderRegistry() as any);
    const isDebugBrowserAliveSpy = jest.spyOn(browserUtils, "isDebugBrowserAlive").mockResolvedValue(false);

    await service.reconcileRuntimeState();

    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, "j-running-artifacts"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-active-artifacts"));

    expect(job?.status).toBe("running");
    expect(run?.status).toBe("running");
    expect(isDebugBrowserAliveSpy).not.toHaveBeenCalled();
    isDebugBrowserAliveSpy.mockRestore();
    fs.rmSync(artifactsDir, { recursive: true, force: true });

    sqlite.close();
  });

  it("preserves persisted browser closure metadata when final results are written", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const closedAt = "2024-01-01T00:00:00.000Z";

    await db.insert(schema.jobs).values({
      id: "j-complete",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-complete",
      artifactsDir: "/tmp/run-complete",
      finalUrl: null,
      errorText: null,
    });

    await db.insert(schema.runs).values({
      id: "r-complete",
      jobId: "j-complete",
      status: "running",
      startedAt: now,
      finishedAt: now,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-complete",
      browserJson: JSON.stringify({
        debugPort: 9222,
        lifecycleState: "closed",
        closedAt,
        closeReason: "browser-context-closed",
      }),
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });

    const service = new JobsService({ db } as any, {} as any, {} as any, {} as any, createProviderRegistry() as any);
    await service.completeJob(
      { id: "j-complete", batchId: null },
      {
        runId: "r-complete",
        status: "completed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-complete",
        finalUrl: "https://chatgpt.com/",
        email: "user@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
          debugPort: 9222,
          lifecycleState: "open",
        },
        logs: [],
      } as any,
    );

    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-complete"));
    const browser = JSON.parse(String(run?.browserJson || "{}"));

    expect(run?.status).toBe("completed");
    expect(browser.lifecycleState).toBe("closed");
    expect(browser.closedAt).toBe(closedAt);
    expect(browser.closeReason).toBe("browser-context-closed");

    sqlite.close();
  });

  it("keeps local completion committed when Sub2API upload fails", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values({
      id: "j-sub2api",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-sub2api",
      artifactsDir: "/tmp/run-sub2api",
      finalUrl: null,
      errorText: null,
    });

    const sub2api = {
      resolveConfig: jest.fn().mockReturnValue({ enabled: true }),
      importCprAccount: jest.fn().mockResolvedValue({
        attempted: true,
        ok: false,
        message: "upstream down",
      }),
    };
    const service = new JobsService(
      { db } as any,
      {} as any,
      sub2api as any,
      {
        ensureRuntimeOverrides: jest.fn().mockResolvedValue({
          cprImportEnabled: true,
          cprImportApiUrl: "https://cpr.example.com/api/admin/accounts/import",
          cprImportAdminKey: "secret",
        }),
      } as any,
      createProviderRegistry() as any,
    );

    await service.completeJob(
      { id: "j-sub2api", batchId: null },
      {
        runId: "r-sub2api",
        status: "completed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-sub2api",
        finalUrl: "https://chatgpt.com/",
        email: "user@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        accountSnapshot: {
          id: "r-sub2api",
          createdAt: now,
          source: "openai",
          credentialType: "oauth_refresh_token",
          sourceAccountId: "r-sub2api",
          input: {
            email: "user@example.com",
            password: "pw",
            name: "user",
            birthdate: "1990-01-01",
          },
          result: {
            finalUrl: "https://chatgpt.com/",
            refreshTokenPresent: true,
          },
          error: "",
          artifacts: {
            runJson: "/tmp/run-sub2api/run.json",
            directory: "/tmp/run-sub2api",
          },
        },
        tokenSnapshot: {
          id: "r-sub2api",
          createdAt: now,
          email: "user@example.com",
          accessToken: "access",
          refreshToken: "refresh",
          idToken: "id",
          expiresIn: 3600,
          accountId: "acc",
        },
      } as any,
    );

    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, "j-sub2api"));
    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-sub2api"));
    const [account] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, "r-sub2api"));
    const syncRecords = await db.select().from(schema.runSyncRecords).where(eq(schema.runSyncRecords.accountId, "r-sub2api"));
    const logs = JSON.parse(String(run?.logsJson || "[]"));
    const events = await db.select().from(schema.runEvents).where(eq(schema.runEvents.runId, "r-sub2api"));

    expect(job?.status).toBe("completed");
    expect(run?.status).toBe("completed");
    expect(account?.status).toBe("completed");
    expect(account?.sub2apiStatus).toBe("failed");
    expect(account?.sub2apiMessage).toBe("upstream down");
    expect(account?.sub2apiUpdatedAt).toBeTruthy();
    expect(syncRecords).toEqual([]);
    expect(logs.some((entry: any) => entry.message === "CPR 导入失败")).toBe(true);
    expect(events.some((event) => event.eventType === "integration" && event.message === "CPR 同步失败")).toBe(true);

    sqlite.close();
  });

  it("persists Grok SSO accounts without Sub2API token upload", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values({
      id: "j-grok",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-grok",
      artifactsDir: "/tmp/run-grok",
      finalUrl: null,
      errorText: null,
    });

    const sub2api = {
      resolveConfig: jest.fn().mockReturnValue({ enabled: true }),
      importCprAccount: jest.fn(),
    };
    const service = new JobsService(
      { db } as any,
      {} as any,
      sub2api as any,
      { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) } as any,
      createProviderRegistry() as any,
    );

    await service.completeJob(
      { id: "j-grok", batchId: null },
      {
        runId: "r-grok",
        status: "completed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-grok",
        finalUrl: "https://grok.com/",
        email: "grok@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        accountSnapshot: {
          id: "r-grok",
          createdAt: now,
          source: "grok",
          credentialType: "grok_sso_cookie",
          input: {
            email: "grok@example.com",
            password: "pw",
            name: "Grok User",
            birthdate: "1990-01-01",
          },
          result: {
            finalUrl: "https://grok.com/",
            refreshTokenPresent: false,
            credentialPresent: true,
            externalSyncStatus: "uploaded",
            externalSyncMessage: "ok",
          },
          error: "",
          artifacts: {
            runJson: "/tmp/run-grok/run.json",
            directory: "/tmp/run-grok",
          },
        },
        tokenSnapshot: null,
      } as any,
    );

    const [account] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, "r-grok"));
    const tokenRows = await db.select().from(schema.tokens).where(eq(schema.tokens.runId, "r-grok"));

    expect(account?.source).toBe("grok");
    expect(account?.credentialType).toBe("grok_sso_cookie");
    expect(account?.credentialPresent).toBe(true);
    expect(account?.refreshTokenPresent).toBe(false);
    expect(tokenRows).toEqual([]);
    expect(sub2api.importCprAccount).not.toHaveBeenCalled();

    sqlite.close();
  });

  it("replenishes scheduled SMS batches until real SMS token bindings reach the target", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const service = new JobsService(
      { db } as any,
      {} as any,
      {
        resolveConfig: jest.fn().mockReturnValue({ enabled: false }),
        importCprAccount: jest.fn().mockResolvedValue({ attempted: false, ok: false, message: "disabled" }),
      } as any,
      { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) } as any,
      createProviderRegistry() as any,
    );

    const batch = await service.createBatch({
      name: "Schedule-sms",
      mode: "sequential",
      count: 1,
      worker: { intervalMs: 0 },
      completionTarget: { kind: "sms-bindings", count: 1 },
    });
    const [firstJob] = await db
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.batchId, batch?.id || ""));

    await db
      .update(schema.jobs)
      .set({ status: "running", startedAt: now })
      .where(eq(schema.jobs.id, firstJob.id));

    const broker = {
      confirmAccountSuccess: jest.fn().mockResolvedValue(false),
    };

    await service.completeJob(
      { id: firstJob.id, batchId: batch?.id || "" },
      {
        runId: "run-skip-phone",
        status: "completed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-skip-phone",
        finalUrl: "https://chatgpt.com/",
        email: "skip-phone@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        smsBindingAttempted: true,
        identity: {
          email: "skip-phone@example.com",
          password: "pw",
          firstName: "Skip",
          lastName: "Phone",
          name: "Skip Phone",
          birthdate: "1990-01-01",
          age: "35",
          smsActivationBroker: broker as any,
        },
        accountSnapshot: {
          id: "run-skip-phone",
          createdAt: now,
          source: "openai",
          credentialType: "oauth_refresh_token",
          sourceAccountId: "run-skip-phone",
          input: {
            email: "skip-phone@example.com",
            password: "pw",
            name: "Skip Phone",
            birthdate: "1990-01-01",
          },
          result: {
            finalUrl: "https://chatgpt.com/",
            refreshTokenPresent: true,
          },
          error: "",
          artifacts: {
            runJson: "/tmp/run-skip-phone/run.json",
            directory: "/tmp/run-skip-phone",
          },
        },
        tokenSnapshot: {
          id: "run-skip-phone",
          createdAt: now,
          email: "skip-phone@example.com",
          accessToken: "access",
          refreshToken: "refresh",
          idToken: "id",
          expiresIn: 3600,
          accountId: "acc-skip-phone",
        },
      } as any,
    );

    const batchJobs = await db
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.batchId, batch?.id || ""))
      .orderBy(asc(schema.jobs.sequenceIndex));
    const [updatedBatch] = await db
      .select()
      .from(schema.jobBatches)
      .where(eq(schema.jobBatches.id, batch?.id || ""));

    expect(batchJobs).toHaveLength(2);
    expect(batchJobs[batchJobs.length - 1]?.status).toBe("pending");
    expect(batchJobs[batchJobs.length - 1]?.sequenceIndex).toBe(2);
    expect(updatedBatch?.completedCount).toBe(0);
    expect(updatedBatch?.totalCount).toBe(1);
    expect(updatedBatch?.status).toBe("running");

    sqlite.close();
  });

  it("replenishes scheduled SMS batches when a job fails before SMS binding is confirmed", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const service = new JobsService(
      { db } as any,
      {} as any,
      {
        resolveConfig: jest.fn().mockReturnValue({ enabled: false }),
        importCprAccount: jest.fn().mockResolvedValue({ attempted: false, ok: false, message: "disabled" }),
      } as any,
      { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) } as any,
      createProviderRegistry() as any,
    );

    const batch = await service.createBatch({
      name: "Schedule-sms-fail",
      mode: "sequential",
      count: 1,
      worker: { intervalMs: 0 },
      completionTarget: { kind: "sms-bindings", count: 1 },
    });
    const [firstJob] = await db
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.batchId, batch?.id || ""));

    await db
      .update(schema.jobs)
      .set({ status: "running", startedAt: now })
      .where(eq(schema.jobs.id, firstJob.id));

    await service.failJob(
      { id: firstJob.id, batchId: batch?.id || "" },
      {
        runId: "run-failed-before-sms",
        status: "failed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-failed-before-sms",
        finalUrl: "https://auth.openai.com/email-verification/register",
        email: "failed-before-sms@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        smsBindingAttempted: true,
        identity: {
          email: "failed-before-sms@example.com",
          password: "pw",
          firstName: "Failed",
          lastName: "BeforeSms",
          name: "Failed BeforeSms",
          birthdate: "1990-01-01",
          age: "35",
        },
        error: "未找到可点击元素: button[type='submit'][name='intent'][value='validate']",
      } as any,
    );

    const batchJobs = await db
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.batchId, batch?.id || ""))
      .orderBy(asc(schema.jobs.sequenceIndex));
    const [updatedBatch] = await db
      .select()
      .from(schema.jobBatches)
      .where(eq(schema.jobBatches.id, batch?.id || ""));

    expect(batchJobs).toHaveLength(2);
    expect(batchJobs[0]?.status).toBe("failed");
    expect(batchJobs[1]?.status).toBe("pending");
    expect(batchJobs[1]?.sequenceIndex).toBe(2);
    expect(updatedBatch?.completedCount).toBe(0);
    expect(updatedBatch?.totalCount).toBe(1);
    expect(updatedBatch?.status).toBe("running");

    sqlite.close();
  });

  it("marks a normal batch failed when all jobs are terminal but not all completed", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();
    const service = createJobsService({
      drizzle: { db },
      sub2api: {
        resolveConfig: jest.fn().mockReturnValue({ enabled: false }),
        importCprAccount: jest.fn().mockResolvedValue({ attempted: false, ok: false, message: "disabled" }),
      },
      settings: { ensureRuntimeOverrides: jest.fn().mockResolvedValue({}) },
    });

    const batch = await service.createBatch({
      name: "Manual-fail",
      mode: "sequential",
      count: 2,
      worker: { intervalMs: 0 },
    });
    const batchJobs = await db
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.batchId, batch?.id || ""))
      .orderBy(asc(schema.jobs.sequenceIndex));

    await db
      .update(schema.jobs)
      .set({ status: "completed", startedAt: now, finishedAt: now, runId: "run-manual-ok" })
      .where(eq(schema.jobs.id, batchJobs[0]?.id || ""));
    await db
      .update(schema.jobs)
      .set({ status: "running", startedAt: now, runId: "run-manual-failed" })
      .where(eq(schema.jobs.id, batchJobs[1]?.id || ""));

    await service.failJob(
      { id: batchJobs[1]?.id || "", batchId: batch?.id || "" },
      {
        runId: "run-manual-failed",
        status: "failed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-manual-failed",
        finalUrl: "https://auth.openai.com/email-verification/register",
        email: "manual-failed@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        identity: {
          email: "manual-failed@example.com",
          password: "pw",
          firstName: "Manual",
          lastName: "Failed",
          name: "Manual Failed",
          birthdate: "1990-01-01",
          age: "35",
        },
        error: "manual failure",
      } as any,
    );

    const [updatedBatch] = await db
      .select()
      .from(schema.jobBatches)
      .where(eq(schema.jobBatches.id, batch?.id || ""));

    expect(updatedBatch?.completedCount).toBe(1);
    expect(updatedBatch?.totalCount).toBe(2);
    expect(updatedBatch?.status).toBe("failed");

    sqlite.close();
  });

  it("confirms SMS binding before marking the job completed", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values({
      id: "j-sms-confirm-order",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-sms-confirm-order",
      artifactsDir: "/tmp/run-sms-confirm-order",
      finalUrl: null,
      errorText: null,
    });

    const broker = {
      confirmAccountSuccess: jest.fn(async () => {
        const [job] = await db
          .select()
          .from(schema.jobs)
          .where(eq(schema.jobs.id, "j-sms-confirm-order"));
        expect(job?.status).toBe("running");
        return true;
      }),
    };
    const service = new JobsService(
      { db } as any,
      {} as any,
      {
        resolveConfig: jest.fn().mockReturnValue({ enabled: false }),
        importCprAccount: jest.fn().mockResolvedValue({ attempted: false, ok: false, message: "disabled" }),
      } as any,
      {} as any,
      createProviderRegistry() as any,
    );

    await service.completeJob(
      { id: "j-sms-confirm-order", batchId: null },
      {
        runId: "r-sms-confirm-order",
        status: "completed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-sms-confirm-order",
        finalUrl: "https://chatgpt.com/",
        email: "sms-confirm@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        smsBindingAttempted: true,
        identity: {
          email: "sms-confirm@example.com",
          smsActivationBroker: broker,
        },
        accountSnapshot: {
          id: "r-sms-confirm-order",
          createdAt: now,
          source: "openai",
          credentialType: "oauth_refresh_token",
          sourceAccountId: "r-sms-confirm-order",
          input: {
            email: "sms-confirm@example.com",
            password: "pw",
            name: "Sms Confirm",
            birthdate: "1990-01-01",
          },
          result: {
            finalUrl: "https://chatgpt.com/",
            refreshTokenPresent: true,
          },
          error: "",
          artifacts: {
            runJson: "/tmp/run-sms-confirm-order/run.json",
            directory: "/tmp/run-sms-confirm-order",
          },
        },
        tokenSnapshot: {
          id: "r-sms-confirm-order",
          createdAt: now,
          email: "sms-confirm@example.com",
          accessToken: "access",
          refreshToken: "refresh",
          idToken: "id",
          expiresIn: 3600,
          accountId: "acc-sms-confirm",
        },
      } as any,
    );

    const [job] = await db
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, "j-sms-confirm-order"));

    expect(broker.confirmAccountSuccess).toHaveBeenCalledTimes(1);
    expect(job?.status).toBe("completed");

    sqlite.close();
  });

  it("stores only a sanitized result summary on runs", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values({
      id: "j-result-summary",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-result-summary",
      artifactsDir: "/tmp/run-result-summary",
      finalUrl: null,
      errorText: null,
    });

    const service = new JobsService({ db } as any, {} as any, {} as any, {} as any, createProviderRegistry() as any);
    await service.completeJob(
      { id: "j-result-summary", batchId: null },
      {
        runId: "r-result-summary",
        status: "completed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-result-summary",
        finalUrl: "https://chatgpt.com/",
        email: "user@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "",
          actualExecutablePath: "",
          browserVersion: "",
          headless: false,
          fingerprintSeedUsed: "",
        },
        logs: [],
        result: {
          finalUrl: "https://chatgpt.com/",
          steps: [
            { name: "fill-email", skipped: false, url: "https://chatgpt.com" },
            { name: "submit-email", skipped: true, action: "click" },
          ],
          errorInfo: {
            code: "mailbox_code_timeout",
            category: "provider",
            retryable: true,
            detail: "timeout",
          },
          accountCompletion: {
            aboutYou: {
              skipped: false,
              continueUrl: "https://auth.openai.com/continue",
            },
            oauth: {
              callbackUrl: "https://chatgpt.com/",
              tokens: {
                accessToken: "secret-access",
                refreshToken: "secret-refresh",
              },
            },
          },
        },
      } as any,
    );

    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-result-summary"));
    const summary = JSON.parse(String(run?.resultJson || "null"));

    expect(summary.finalUrl).toBe("https://chatgpt.com/");
    expect(summary.steps).toEqual([
      { name: "fill-email", skipped: false },
      { name: "submit-email", skipped: true },
    ]);
    expect(summary.errorInfo.code).toBe("mailbox_code_timeout");
    expect(summary.accountCompletion.oauth.callbackUrl).toBe("https://chatgpt.com/");
    expect(summary.accountCompletion.oauth.tokens).toBeUndefined();

    sqlite.close();
  });

  it("stores only a sanitized browser summary on runs", async () => {
    const { sqlite, db } = createDb();
    const now = new Date().toISOString();

    await db.insert(schema.jobs).values({
      id: "j-browser-summary",
      batchId: null,
      sequenceIndex: null,
      mode: "run",
      status: "running",
      payloadJson: "{}",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      runId: "r-browser-summary",
      artifactsDir: "/tmp/run-browser-summary",
      finalUrl: null,
      errorText: null,
    });

    const service = new JobsService({ db } as any, {} as any, {} as any, {} as any, createProviderRegistry() as any);
    await service.completeJob(
      { id: "j-browser-summary", batchId: null },
      {
        runId: "r-browser-summary",
        status: "completed",
        startedAt: now,
        finishedAt: now,
        artifactsDir: "/tmp/run-browser-summary",
        finalUrl: "https://chatgpt.com/",
        email: "user@example.com",
        browser: {
          provider: "cloakbrowser",
          requestedExecutablePath: "/Applications/Cloak.app",
          actualExecutablePath: "/Applications/Cloak.app/real",
          browserVersion: "1.2.3",
          headless: false,
          fingerprintSeedUsed: "seed-1",
          debugPort: 9222,
          lifecycleState: "open",
          openedAt: now,
        },
        logs: [],
      } as any,
    );

    const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, "r-browser-summary"));
    const browser = JSON.parse(String(run?.browserJson || "{}"));

    expect(browser).toEqual({
      provider: "cloakbrowser",
      debugPort: 9222,
      lifecycleState: "open",
      openedAt: now,
    });
    expect(browser.actualExecutablePath).toBeUndefined();
    expect(browser.browserVersion).toBeUndefined();
    expect(browser.fingerprintSeedUsed).toBeUndefined();

    sqlite.close();
  });
});
