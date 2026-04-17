import { Injectable } from "@nestjs/common";

import { JobsService } from "../jobs/jobs.service";
import { RunsService } from "../runs/runs.service";

type DashboardWorkerSnapshot = {
  concurrency: number;
  intervalMs: number;
};

type DashboardSnapshot = {
  worker: DashboardWorkerSnapshot;
  jobs: any[];
  runs: any[];
  stats: { total: number; completed: number; failed: number; running: number };
  logs: any[];
};

@Injectable()
export class DashboardService {
  constructor(
    private readonly jobs: JobsService,
    private readonly runs: RunsService,
  ) {}

  async getSnapshot(): Promise<DashboardSnapshot> {
    const [worker, jobs, runPage, stats] = await Promise.all([
      this.jobs.getWorkerSnapshot(),
      this.jobs.listActiveJobs(),
      this.runs.list({ page: 1, pageSize: 20 }),
      this.runs.getStats(),
    ]);

    const runs = Array.isArray(runPage.items) ? runPage.items : [];
    const activeRunId = resolveActiveRunId(runs, jobs);
    const logs = activeRunId ? await this.runs.getLogs(activeRunId).catch(() => []) : [];

    return {
      worker: {
        concurrency: worker.concurrency,
        intervalMs: worker.intervalMs,
      },
      jobs,
      runs,
      stats,
      logs: Array.isArray(logs) ? logs : [],
    };
  }
}

function resolveActiveRunId(runList: any[], jobList: any[]): string {
  const activeRun = runList
    .filter(run => String(run?.status || "") === "running")
    .sort((a, b) => String(b.startedAt || b.createdAt || b.id).localeCompare(String(a.startedAt || a.createdAt || a.id)))[0];

  if (activeRun?.id) {
    return String(activeRun.id);
  }

  const orderedJobs = jobList
    .filter(job => job?.createdAt)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const nextJob = orderedJobs.find(job => {
    const status = String(job?.status || "");
    return status === "starting" || status === "running";
  });

  return String(nextJob?.runId || "");
}
