import { JobWorkerService } from "../../../src/registration/jobs/job-worker.service";

describe("JobWorkerService.execute", () => {
  it("falls back to persistence failure handling when completion storage throws", async () => {
    const jobs = {
      executeJob: jest.fn().mockResolvedValue({
        runId: "run-1",
        status: "completed",
        startedAt: "2024-01-01T00:00:00.000Z",
        finishedAt: "2024-01-01T00:01:00.000Z",
        artifactsDir: "/tmp/run-1",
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
      }),
      completeJob: jest.fn().mockRejectedValue(new Error("db write failed")),
      failJob: jest.fn(),
      failJobPersistence: jest.fn().mockResolvedValue(undefined),
    };
    const settings = {};
    const service = new JobWorkerService(jobs as any, settings as any);

    await (service as any).execute({ id: "job-1" });

    expect(jobs.completeJob).toHaveBeenCalledTimes(1);
    expect(jobs.failJobPersistence).toHaveBeenCalledWith(
      { id: "job-1" },
      expect.objectContaining({ runId: "run-1", status: "completed" }),
      expect.any(Error),
    );
  });

  it("advances the next scheduled trigger after a scheduled job fails", async () => {
    const jobs = {
      executeJob: jest.fn().mockResolvedValue({
        runId: "run-1",
        status: "failed",
        startedAt: "2024-01-01T00:00:00.000Z",
        finishedAt: "2024-01-01T00:01:00.000Z",
        artifactsDir: "/tmp/run-1",
        finalUrl: "",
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
        error: "取号失败",
      }),
      failJob: jest.fn().mockResolvedValue(undefined),
      completeJob: jest.fn(),
      failJobPersistence: jest.fn(),
      isBatchIncomplete: jest.fn(),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 18,
            count: 3,
            mode: "sequential",
            windowStart: "",
            windowEnd: "",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return {
            lastSlotKey: "2026-04-15T09:18",
            pendingSlotKey: "",
            scheduledAt: "2026-04-15T01:18:00.000Z",
            nextAdvanceMs: 0,
            skippedReason: "",
            updatedAt: "2026-04-15T01:18:00.000Z",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await (service as any).execute({ id: "job-1", batchId: "batch-1" });

    expect(jobs.failJob).toHaveBeenCalledTimes(1);
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      nextAdvanceMs: 9 * 60_000,
      skippedReason: "batch-failed",
    }));
  });

  it("records a continuous job finish time so the next start can be throttled", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-04-15T09:34:05+08:00"));
    try {
      const jobs = {
        executeJob: jest.fn().mockResolvedValue({
          runId: "run-1",
          status: "warning",
          startedAt: "2026-04-15T01:34:00.000Z",
          finishedAt: "2026-04-15T01:34:05.000Z",
          artifactsDir: "/tmp/run-1",
          finalUrl: "",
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
          error: "phone_number_in_use",
        }),
        warnJob: jest.fn().mockResolvedValue(undefined),
        completeJob: jest.fn(),
        failJob: jest.fn(),
        failJobPersistence: jest.fn(),
        isBatchIncomplete: jest.fn(),
      };
      const settings = {
        getJson: jest.fn(async (key: string, fallback: unknown) => {
          if (key === "runtime_schedule_config") {
            return {
              enabled: true,
              unit: "minutes",
              every: 1,
              count: 1,
              mode: "continuous",
              windowStart: "",
              windowEnd: "",
            };
          }
          if (key === "runtime_schedule_cursor") {
            return {
              lastSlotKey: "",
              pendingSlotKey: "",
              scheduledAt: "2026-04-15T01:34:00.000Z",
              nextAdvanceMs: 0,
              skippedReason: "",
              updatedAt: "2026-04-15T01:34:00.000Z",
            };
          }
          return fallback;
        }),
        setJson: jest.fn().mockResolvedValue(undefined),
      };
      const service = new JobWorkerService(jobs as any, settings as any);

      await (service as any).execute({ id: "job-1", batchId: "batch-1" });

      expect(jobs.warnJob).toHaveBeenCalledTimes(1);
      expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
        lastContinuousFinishedAt: "2026-04-15T01:34:05.000Z",
        skippedReason: "",
      }));
    } finally {
      jest.useRealTimers();
    }
  });

  it("spreads random-mode schedule count across the slot instead of batching them together", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 2,
            mode: "random",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:45:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith({
      name: "Schedule-2026-04-15T09:30-1/2",
      mode: "sequential",
      count: 1,
      worker: {
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenNthCalledWith(1, "runtime_schedule_cursor", expect.objectContaining({
      pendingSlotKey: "2026-04-15T09:30",
      scheduledAt: "2026-04-15T01:35:00.000Z",
      randomDispatchedCount: 0,
    }));
    expect(settings.setJson).toHaveBeenNthCalledWith(2, "runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "",
      pendingSlotKey: "2026-04-15T09:30",
      scheduledAt: "2026-04-15T01:50:00.000Z",
      randomDispatchedCount: 1,
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("marks a random-mode slot consumed only after all spread runs are dispatched", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-2" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 2,
            mode: "random",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return {
            lastSlotKey: "",
            pendingSlotKey: "2026-04-15T09:30",
            scheduledAt: "2026-04-15T01:50:00.000Z",
            randomDispatchedCount: 1,
            skippedReason: "",
            updatedAt: "2026-04-15T01:45:00.000Z",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:50:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith({
      name: "Schedule-2026-04-15T09:30-2/2",
      mode: "sequential",
      count: 1,
      worker: {
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "2026-04-15T09:30",
      pendingSlotKey: "",
      scheduledAt: "2026-04-15T01:50:00.000Z",
      randomDispatchedCount: 2,
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("keeps a random-mode slot pending when active work exists after the randomized trigger time", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    const jobs = {
      listActiveJobs: jest.fn().mockResolvedValue([{ id: "job-1", status: "running" }]),
      createBatch: jest.fn(),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "hours",
            every: 1,
            count: 1,
            mode: "random",
            windowStart: "",
            windowEnd: "",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T10:30:00+08:00"));

    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(settings.setJson).toHaveBeenNthCalledWith(1, "runtime_schedule_cursor", expect.objectContaining({
      pendingSlotKey: "2026-04-15T10:00",
      scheduledAt: "2026-04-15T02:27:30.000Z",
    }));
    expect(settings.setJson).toHaveBeenNthCalledWith(2, "runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "",
      pendingSlotKey: "2026-04-15T10:00",
      skippedReason: "active-jobs",
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("waits for the randomized trigger time inside the slot before creating the batch", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 15,
            count: 1,
            mode: "random",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "", pendingSlotKey: "", scheduledAt: "", skippedReason: "", updatedAt: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:04:00+08:00"));

    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(settings.setJson).toHaveBeenCalledTimes(1);
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      pendingSlotKey: "2026-04-15T09:00",
      scheduledAt: "2026-04-15T01:05:00.000Z",
    }));

    settings.getJson = jest.fn(async (key: string, fallback: unknown) => {
      if (key === "runtime_schedule_config") {
        return {
          enabled: true,
          unit: "minutes",
          every: 15,
          count: 1,
          mode: "random",
          windowStart: "09:00",
          windowEnd: "18:00",
        };
      }
      if (key === "runtime_schedule_cursor") {
        return {
          lastSlotKey: "",
          pendingSlotKey: "2026-04-15T09:00",
          scheduledAt: "2026-04-15T01:05:00.000Z",
          skippedReason: "",
          updatedAt: "2026-04-15T01:04:00.000Z",
        };
      }
      return fallback;
    });

    await service.processScheduledRuntime(new Date("2026-04-15T09:05:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith({
      name: "Schedule-2026-04-15T09:00",
      mode: "sequential",
      count: 1,
      worker: {
        intervalMs: 0,
      },
    });

    (Math.random as jest.Mock).mockRestore();
  });

  it("applies the previous early-finish advance when scheduling the next slot", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return {
            lastSlotKey: "",
            pendingSlotKey: "",
            scheduledAt: "",
            nextAdvanceMs: 9 * 60_000,
            skippedReason: "batch-failed",
            updatedAt: "2026-04-15T01:20:00.000Z",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:34:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith(expect.objectContaining({
      name: "Schedule-2026-04-15T09:30",
      count: 3,
    }));
    expect(settings.setJson).toHaveBeenNthCalledWith(1, "runtime_schedule_cursor", expect.objectContaining({
      pendingSlotKey: "2026-04-15T09:30",
      scheduledAt: "2026-04-15T01:33:30.000Z",
      nextAdvanceMs: 9 * 60_000,
    }));
    expect(settings.setJson).toHaveBeenLastCalledWith("runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "2026-04-15T09:30",
      nextAdvanceMs: 0,
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("does not use early-finish advance to rerun an already consumed slot", async () => {
    const jobs = {
      listActiveJobs: jest.fn(),
      createBatch: jest.fn(),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return {
            lastSlotKey: "2026-04-15T09:30",
            pendingSlotKey: "",
            scheduledAt: "2026-04-15T01:30:00.000Z",
            nextAdvanceMs: 9 * 60_000,
            skippedReason: "batch-failed",
            updatedAt: "2026-04-15T01:32:00.000Z",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:34:00+08:00"));

    expect(jobs.listActiveJobs).not.toHaveBeenCalled();
    expect(jobs.createBatch).not.toHaveBeenCalled();
  });

  it("creates a continuous batch whenever no active or pending jobs exist in the window", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(0),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 2,
            mode: "continuous",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:34:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith({
      name: "Continuous-2026-04-15T09:34",
      mode: "parallel",
      count: 2,
      worker: {
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      scheduledAt: "2026-04-15T01:34:00.000Z",
      skippedReason: "",
    }));
  });

  it("does not create a continuous batch while active or pending jobs exist", async () => {
    const jobs = {
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(1),
      createBatch: jest.fn(),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 2,
            mode: "continuous",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:34:00+08:00"));

    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      skippedReason: "active-or-pending-jobs",
    }));
  });

  it("throttles continuous batch creation for ten seconds after the previous finish", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(0),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 1,
            mode: "continuous",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return {
            lastSlotKey: "",
            pendingSlotKey: "",
            scheduledAt: "2026-04-15T01:34:04.000Z",
            lastContinuousFinishedAt: "2026-04-15T01:34:00.000Z",
            nextAdvanceMs: 0,
            skippedReason: "",
            updatedAt: "2026-04-15T01:34:04.000Z",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:34:09+08:00"));

    expect(jobs.countActiveOrPendingJobs).not.toHaveBeenCalled();
    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      skippedReason: "continuous-finish-gap",
      lastContinuousFinishedAt: "2026-04-15T01:34:00.000Z",
    }));

    settings.setJson.mockClear();
    settings.getJson = jest.fn(async (key: string, fallback: unknown) => {
      if (key === "runtime_schedule_config") {
        return {
          enabled: true,
          unit: "minutes",
          every: 30,
          count: 1,
          mode: "continuous",
          windowStart: "09:00",
          windowEnd: "18:00",
        };
      }
      if (key === "runtime_schedule_cursor") {
        return {
          lastSlotKey: "",
          pendingSlotKey: "",
          scheduledAt: "2026-04-15T01:34:09.000Z",
          lastContinuousFinishedAt: "2026-04-15T01:34:00.000Z",
          nextAdvanceMs: 0,
          skippedReason: "continuous-finish-gap",
          updatedAt: "2026-04-15T01:34:09.000Z",
        };
      }
      return fallback;
    });

    await service.processScheduledRuntime(new Date("2026-04-15T09:34:10+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith(expect.objectContaining({
      name: "Continuous-2026-04-15T09:34",
      mode: "sequential",
      count: 1,
    }));
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      skippedReason: "",
      lastContinuousFinishedAt: "2026-04-15T01:34:00.000Z",
    }));
  });

  it("creates scheduled multi-job batches sequentially when configured", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 30,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:45:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith({
      name: "Schedule-2026-04-15T09:30",
      mode: "sequential",
      count: 3,
      worker: {
        intervalMs: 0,
      },
    });

    (Math.random as jest.Mock).mockRestore();
  });

  it("creates Sub2API recovery batches when error monitoring is enabled even if regular schedule is disabled", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(0),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-sub2api-error" }),
      listSub2ApiErrorRecoveryAccounts: jest.fn().mockResolvedValue([
        {
          id: 101,
          email: "first-error@example.com",
          platform: "openai",
          type: "oauth",
          status: "error",
          errorMessage: "token revoked",
          updatedAt: "2026-04-15T01:00:00.000Z",
        },
        {
          id: 102,
          email: "second-error@example.com",
          platform: "openai",
          type: "oauth",
          status: "error",
          errorMessage: "429",
          updatedAt: "2026-04-15T01:01:00.000Z",
        },
        {
          id: 103,
          email: "third-error@example.com",
          platform: "openai",
          type: "oauth",
          status: "error",
          errorMessage: "token refresh failed",
          updatedAt: "2026-04-15T01:02:00.000Z",
        },
      ]),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: false,
            sub2apiErrorMonitorEnabled: true,
            sub2apiErrorMonitorEveryMinutes: 10,
            unit: "minutes",
            every: 60,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_sub2api_error_schedule_cursor") {
          return { lastSlotKey: "", lastCheckedAt: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:10:00+08:00"));

    expect(jobs.listSub2ApiErrorRecoveryAccounts).toHaveBeenCalledWith(3);
    expect(jobs.createBatch).toHaveBeenCalledWith({
      name: "Sub2API-Recovery-2026-04-15T09:10",
      mode: "sequential",
      count: 3,
      payload: {
        oauthOnly: true,
        mailboxSource: "sub2api-error",
      },
      jobPayloads: [
        {
          oauthOnly: true,
          mailboxSource: "sub2api-error",
          sub2apiAccountId: 101,
          sub2apiAccountEmail: "first-error@example.com",
        },
        {
          oauthOnly: true,
          mailboxSource: "sub2api-error",
          sub2apiAccountId: 102,
          sub2apiAccountEmail: "second-error@example.com",
        },
        {
          oauthOnly: true,
          mailboxSource: "sub2api-error",
          sub2apiAccountId: 103,
          sub2apiAccountEmail: "third-error@example.com",
        },
      ],
      worker: {
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenLastCalledWith("runtime_sub2api_error_schedule_cursor", expect.objectContaining({
      lastCheckedAt: "2026-04-15T01:10:00.000Z",
      skippedReason: "",
    }));
  });

  it("does not create Sub2API recovery batches when the errored account pool has no available accounts", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(0),
      createBatch: jest.fn(),
      listSub2ApiErrorRecoveryAccounts: jest.fn().mockResolvedValue([]),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: false,
            sub2apiErrorMonitorEnabled: true,
            sub2apiErrorMonitorEveryMinutes: 10,
            unit: "minutes",
            every: 18,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_sub2api_error_schedule_cursor") {
          return { lastSlotKey: "", lastCheckedAt: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:18:00+08:00"));

    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(settings.setJson).toHaveBeenLastCalledWith("runtime_sub2api_error_schedule_cursor", expect.objectContaining({
      lastCheckedAt: "2026-04-15T01:18:00.000Z",
      skippedReason: "sub2api-error-empty",
    }));
  });

  it("does not check Sub2API error accounts before the monitor interval elapses", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(0),
      createBatch: jest.fn(),
      listSub2ApiErrorRecoveryAccounts: jest.fn(),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: false,
            sub2apiErrorMonitorEnabled: true,
            sub2apiErrorMonitorEveryMinutes: 10,
            unit: "minutes",
            every: 60,
            count: 2,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_sub2api_error_schedule_cursor") {
          return {
            lastSlotKey: "",
            lastCheckedAt: "2026-04-15T01:10:00.000Z",
            skippedReason: "",
            updatedAt: "2026-04-15T01:10:00.000Z",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:15:00+08:00"));

    expect(jobs.listSub2ApiErrorRecoveryAccounts).not.toHaveBeenCalled();
    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(settings.setJson).not.toHaveBeenCalled();
  });

  it("creates a runtime batch immediately after SMS inventory monitor reserves a number", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(0),
      createSmsActivationReservedBatch: jest.fn().mockResolvedValue({
        batch: { id: "batch-sms-inventory" },
        reservation: {
          reservationId: "reservation-1",
          provider: "sms-pool",
          activationId: "order-1",
          phoneNumber: "15551234567",
          isNewActivation: true,
          requestedAnotherSms: false,
          round: 1,
          createdAt: "2026-04-15T01:18:00.000Z",
        },
      }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: false,
            sub2apiErrorMonitorEnabled: false,
            smsInventoryMonitorEnabled: true,
            smsInventoryMonitorIntervalSeconds: 2,
            unit: "minutes",
            every: 60,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_sms_inventory_monitor_cursor") {
          return { lastSlotKey: "", lastCheckedAt: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:18:00+08:00"));

    expect(jobs.createSmsActivationReservedBatch).toHaveBeenCalledWith({
      slotKey: "2026-04-15T09:18",
      worker: {
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenLastCalledWith("runtime_sms_inventory_monitor_cursor", expect.objectContaining({
      lastCheckedAt: "2026-04-15T01:18:00.000Z",
      skippedReason: "",
      reservedActivationId: "order-1",
      reservedProvider: "sms-pool",
    }));
  });

  it("stops SMS inventory monitoring when the account pool is empty before reservation", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      countActiveOrPendingJobs: jest.fn().mockResolvedValue(0),
      createSmsActivationReservedBatch: jest.fn().mockRejectedValue(new Error("邮箱池已空，请补充账号")),
      listActiveJobs: jest.fn(),
      createBatch: jest.fn(),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            sub2apiErrorMonitorEnabled: false,
            smsInventoryMonitorEnabled: true,
            smsInventoryMonitorIntervalSeconds: 2,
            unit: "minutes",
            every: 60,
            count: 1,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_sms_inventory_monitor_cursor") {
          return { lastSlotKey: "", lastCheckedAt: "" };
        }
        if (key === "runtime_schedule_cursor") {
          return {
            lastSlotKey: "",
            pendingSlotKey: "2026-04-15T09:18",
            scheduledAt: "2026-04-15T01:18:00.000Z",
            nextAdvanceMs: 1000,
            skippedReason: "",
            updatedAt: "",
          };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:18:00+08:00"));

    expect(jobs.createSmsActivationReservedBatch).toHaveBeenCalledTimes(1);
    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(jobs.listActiveJobs).not.toHaveBeenCalled();
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_config", expect.objectContaining({
      enabled: false,
      smsInventoryMonitorEnabled: false,
    }));
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      pendingSlotKey: "",
      nextAdvanceMs: 0,
      skippedReason: "mailbox-pool-empty",
    }));
    expect(settings.setJson).toHaveBeenCalledWith("runtime_sms_inventory_monitor_cursor", expect.objectContaining({
      lastCheckedAt: "2026-04-15T01:18:00.000Z",
      skippedReason: "mailbox-pool-empty",
      sourceError: "邮箱池已空，请补充账号",
    }));
  });

  it("creates one sequential three-job batch for an 18-minute schedule slot", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 18,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:18:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledTimes(1);
    expect(jobs.createBatch).toHaveBeenCalledWith({
      name: "Schedule-2026-04-15T09:18",
      mode: "sequential",
      count: 3,
      worker: {
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenLastCalledWith("runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "2026-04-15T09:18",
      skippedReason: "",
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("targets real SMS bindings when scheduled HeroSMS is enabled", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 18,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({ sms: { provider: "herosms" } }),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:18:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith(expect.objectContaining({
      name: "Schedule-2026-04-15T09:18",
      mode: "sequential",
      count: 3,
      completionTarget: {
        kind: "sms-bindings",
        count: 3,
      },
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("normalizes sequential schedule intervals to at least five minutes per task", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 10,
            count: 3,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:15:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith(expect.objectContaining({
      name: "Schedule-2026-04-15T09:15",
      mode: "sequential",
      count: 3,
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("uses the configured per-task interval when normalizing sequential schedule slots", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0);
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ intervalMs: 0 }),
      listActiveJobs: jest.fn().mockResolvedValue([]),
      createBatch: jest.fn().mockResolvedValue({ id: "batch-1" }),
    };
    const settings = {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_schedule_config") {
          return {
            enabled: true,
            unit: "minutes",
            every: 10,
            count: 6,
            sequentialTaskIntervalMinutes: 2,
            mode: "sequential",
            windowStart: "09:00",
            windowEnd: "18:00",
          };
        }
        if (key === "runtime_schedule_cursor") {
          return { lastSlotKey: "" };
        }
        return fallback;
      }),
      setJson: jest.fn().mockResolvedValue(undefined),
    };
    const service = new JobWorkerService(jobs as any, settings as any);

    await service.processScheduledRuntime(new Date("2026-04-15T09:12:00+08:00"));

    expect(jobs.createBatch).toHaveBeenCalledWith(expect.objectContaining({
      name: "Schedule-2026-04-15T09:12",
      mode: "sequential",
      count: 6,
    }));

    (Math.random as jest.Mock).mockRestore();
  });
});
