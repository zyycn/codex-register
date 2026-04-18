import { DashboardController } from "../src/dashboard/dashboard.controller";

describe("DashboardController", () => {
  it("builds a snapshot from the latest running run", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({
        concurrency: 2,
        intervalMs: 5000,
      }),
      listDashboardActiveJobs: jest.fn().mockResolvedValue([
        { id: "job-1", status: "running", createdAt: "2026-04-18T10:00:00.000Z", runId: "run-1" },
      ]),
    } as any;
    const runs = {
      listDashboardRuns: jest.fn().mockResolvedValue([
        { id: "run-0", status: "completed", email: "done@example.com", startedAt: "2026-04-18T09:58:00.000Z", finishedAt: "2026-04-18T09:59:00.000Z", finalUrl: "https://chatgpt.com", errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
        { id: "run-1", status: "running", email: "run@example.com", startedAt: "2026-04-18T10:00:00.000Z", finishedAt: null, finalUrl: null, errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
      ]),
      getStats: jest.fn().mockResolvedValue({
        total: 3,
        completed: 1,
        failed: 1,
        running: 1,
      }),
      getLogs: jest.fn().mockResolvedValue([{ message: "running" }]),
    } as any;

    const controller = new DashboardController(jobs, runs);

    await expect(controller.getSnapshot()).resolves.toEqual({
      worker: { concurrency: 2, intervalMs: 5000 },
      jobs: [{ id: "job-1", status: "running", createdAt: "2026-04-18T10:00:00.000Z", runId: "run-1" }],
      runs: [
        { id: "run-0", status: "completed", email: "done@example.com", startedAt: "2026-04-18T09:58:00.000Z", finishedAt: "2026-04-18T09:59:00.000Z", finalUrl: "https://chatgpt.com", errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
        { id: "run-1", status: "running", email: "run@example.com", startedAt: "2026-04-18T10:00:00.000Z", finishedAt: null, finalUrl: null, errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
      ],
      stats: { total: 3, completed: 1, failed: 1, running: 1 },
      logs: [{ message: "running" }],
    });
    expect(runs.getLogs).toHaveBeenCalledWith("run-1");
  });

  it("falls back to the latest active job run id when no run is marked running", async () => {
    const jobs = {
      getWorkerSnapshot: jest.fn().mockResolvedValue({
        concurrency: 1,
        intervalMs: 0,
      }),
      listDashboardActiveJobs: jest.fn().mockResolvedValue([
        { id: "job-1", status: "starting", createdAt: "2026-04-18T10:00:00.000Z", runId: "run-1" },
        { id: "job-2", status: "running", createdAt: "2026-04-18T10:01:00.000Z", runId: "run-2" },
      ]),
    } as any;
    const runs = {
      listDashboardRuns: jest.fn().mockResolvedValue([
        { id: "run-1", status: "completed", email: "first@example.com", startedAt: "2026-04-18T10:00:00.000Z", finishedAt: "2026-04-18T10:01:00.000Z", finalUrl: null, errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
        { id: "run-2", status: "completed", email: "second@example.com", startedAt: "2026-04-18T10:01:00.000Z", finishedAt: "2026-04-18T10:02:00.000Z", finalUrl: null, errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
      ]),
      getStats: jest.fn().mockResolvedValue({
        total: 2,
        completed: 2,
        failed: 0,
        running: 0,
      }),
      getLogs: jest.fn().mockResolvedValue([{ message: "fallback" }]),
    } as any;

    const controller = new DashboardController(jobs, runs);

    const snapshot = await controller.getSnapshot();

    expect(snapshot.logs).toEqual([{ message: "fallback" }]);
    expect(runs.getLogs).toHaveBeenCalledWith("run-2");
  });
});
