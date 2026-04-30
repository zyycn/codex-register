import { JobWorkerService } from "../src/jobs/job-worker.service";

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

  it("creates a scheduled random-mode batch once per slot", async () => {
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
      name: "Schedule-2026-04-15T09:30",
      mode: "parallel",
      count: 2,
      worker: {
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenNthCalledWith(1, "runtime_schedule_cursor", expect.objectContaining({
      pendingSlotKey: "2026-04-15T09:30",
      scheduledAt: "2026-04-15T01:42:30.000Z",
    }));
    expect(settings.setJson).toHaveBeenNthCalledWith(2, "runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "2026-04-15T09:30",
      pendingSlotKey: "",
      scheduledAt: "2026-04-15T01:42:30.000Z",
    }));

    (Math.random as jest.Mock).mockRestore();
  });

  it("consumes the current slot without creating new jobs when active work exists after the randomized trigger time", async () => {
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
      lastSlotKey: "2026-04-15T10:00",
      pendingSlotKey: "",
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
});
