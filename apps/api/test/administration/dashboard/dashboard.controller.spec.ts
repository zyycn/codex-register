import { DashboardController } from "../../../src/administration/dashboard/dashboard.controller";

describe("DashboardController", () => {
  function createController() {
    const jobs = {
      getWorkerSnapshot: jest.fn(),
      listDashboardActiveJobs: jest.fn(),
    };
    const runs = {
      listDashboardRuns: jest.fn(),
      getStats: jest.fn(),
      getLogs: jest.fn(),
    };

    return {
      controller: new DashboardController(jobs as never, runs as never),
      jobs,
      runs,
    };
  }

  it("builds a snapshot from the latest running run", async () => {
    const { controller, jobs, runs } = createController();
    jobs.getWorkerSnapshot.mockResolvedValue({
        intervalMs: 5000,
      });
    jobs.listDashboardActiveJobs.mockResolvedValue([
        { id: "job-1", status: "running", createdAt: "2026-04-18T10:00:00.000Z", runId: "run-1" },
      ]);
    runs.listDashboardRuns.mockResolvedValue([
        { id: "run-0", status: "completed", email: "done@example.com", startedAt: "2026-04-18T09:58:00.000Z", finishedAt: "2026-04-18T09:59:00.000Z", finalUrl: "https://chatgpt.com", errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
        { id: "run-1", status: "running", email: "run@example.com", startedAt: "2026-04-18T10:00:00.000Z", finishedAt: null, finalUrl: null, errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
      ]);
    runs.getStats.mockResolvedValue({
        total: 3,
        completed: 1,
        failed: 1,
        running: 1,
      });
    runs.getLogs.mockResolvedValue([{ message: "running" }]);

    await expect(controller.getSnapshot()).resolves.toEqual({
      worker: { intervalMs: 5000 },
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
    const { controller, jobs, runs } = createController();
    jobs.getWorkerSnapshot.mockResolvedValue({
        intervalMs: 0,
      });
    jobs.listDashboardActiveJobs.mockResolvedValue([
        { id: "job-1", status: "starting", createdAt: "2026-04-18T10:00:00.000Z", runId: "run-1" },
        { id: "job-2", status: "running", createdAt: "2026-04-18T10:01:00.000Z", runId: "run-2" },
      ]);
    runs.listDashboardRuns.mockResolvedValue([
        { id: "run-1", status: "completed", email: "first@example.com", startedAt: "2026-04-18T10:00:00.000Z", finishedAt: "2026-04-18T10:01:00.000Z", finalUrl: null, errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
        { id: "run-2", status: "completed", email: "second@example.com", startedAt: "2026-04-18T10:01:00.000Z", finishedAt: "2026-04-18T10:02:00.000Z", finalUrl: null, errorText: null, errorCategory: null, retryable: null, startUrl: "https://chatgpt.com" },
      ]);
    runs.getStats.mockResolvedValue({
        total: 2,
        completed: 2,
        failed: 0,
        running: 0,
      });
    runs.getLogs.mockResolvedValue([{ message: "fallback" }]);

    const snapshot = await controller.getSnapshot();

    expect(snapshot.logs).toEqual([{ message: "fallback" }]);
    expect(runs.getLogs).toHaveBeenCalledWith("run-2");
  });

  it("keeps only the latest 200 dashboard log entries", async () => {
    const { controller, jobs, runs } = createController();
    jobs.getWorkerSnapshot.mockResolvedValue({ intervalMs: 5000 });
    jobs.listDashboardActiveJobs.mockResolvedValue([]);
    runs.listDashboardRuns.mockResolvedValue([
      { id: "run-logs", status: "running", startedAt: "2026-04-18T10:00:00.000Z" },
    ]);
    runs.getStats.mockResolvedValue({ total: 1, completed: 0, failed: 0, running: 1 });
    runs.getLogs.mockResolvedValue(Array.from({ length: 205 }, (_, index) => ({
      message: `log-${index}`,
    })));

    const snapshot = await controller.getSnapshot();

    expect(snapshot.logs).toHaveLength(200);
    expect(snapshot.logs[0]).toEqual({ message: "log-5" });
    expect(snapshot.logs[snapshot.logs.length - 1]).toEqual({ message: "log-204" });
  });

  it("does not start takeover when the port is already ready", async () => {
    const { controller } = createController();
    const isTakeoverReady = jest.spyOn(controller as any, "isTakeoverReady").mockResolvedValue(true);
    const spawnTakeover = jest.spyOn(controller as any, "spawnTakeover");

    await expect(controller.startTakeover()).resolves.toEqual({ status: "running" });
    expect(isTakeoverReady).toHaveBeenCalled();
    expect(spawnTakeover).not.toHaveBeenCalled();
  });

  it("starts takeover and waits for readiness when needed", async () => {
    const { controller } = createController();
    jest.spyOn(controller as any, "isTakeoverReady").mockResolvedValue(false);
    jest.spyOn(controller as any, "resolveTakeoverScriptPath").mockReturnValue("/app/docker/cdp-debug.sh");
    const spawnTakeover = jest.spyOn(controller as any, "spawnTakeover").mockImplementation(() => {});
    const waitForTakeoverReady = jest.spyOn(controller as any, "waitForTakeoverReady").mockResolvedValue(true);

    await expect(controller.startTakeover()).resolves.toEqual({ status: "started" });
    expect(spawnTakeover).toHaveBeenCalledWith("/app/docker/cdp-debug.sh");
    expect(waitForTakeoverReady).toHaveBeenCalled();
  });

  it("fails cleanly when the takeover script is unavailable", async () => {
    const { controller } = createController();
    jest.spyOn(controller as any, "isTakeoverReady").mockResolvedValue(false);
    jest.spyOn(controller as any, "resolveTakeoverScriptPath").mockReturnValue(null);

    await expect(controller.startTakeover()).rejects.toThrow("Takeover debug script is unavailable");
  });
});
