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

  it("creates a scheduled batch once per slot and resumes worker concurrency when paused", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({ concurrency: 1, intervalMs: 0 }),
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
        concurrency: 1,
        intervalMs: 0,
      },
    });
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "2026-04-15T09:30",
    }));
  });

  it("consumes the current slot without creating new jobs when active work exists", async () => {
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

    await service.processScheduledRuntime(new Date("2026-04-15T10:10:00+08:00"));

    expect(jobs.createBatch).not.toHaveBeenCalled();
    expect(settings.setJson).toHaveBeenCalledWith("runtime_schedule_cursor", expect.objectContaining({
      lastSlotKey: "2026-04-15T10:00",
      skippedReason: "active-jobs",
    }));
  });
});
