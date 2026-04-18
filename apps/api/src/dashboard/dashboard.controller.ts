import { Controller, Get, MessageEvent, Req, Sse } from "@nestjs/common";
import type { Request } from "express";
import { Observable } from "rxjs";

import { JobsService } from "../jobs/jobs.service";
import { RunsService } from "../runs/runs.service";

const DASHBOARD_STREAM_POLL_MS = 1000;
const DASHBOARD_HEARTBEAT_MS = 15000;

@Controller("dashboard")
export class DashboardController {
  constructor(
    private readonly jobs: JobsService,
    private readonly runs: RunsService,
  ) {}

  @Get("snapshot")
  async getSnapshot() {
    const [worker, jobs, runPage, stats] = await Promise.all([
      this.jobs.getWorkerSnapshot(),
      this.jobs.listDashboardActiveJobs(),
      this.runs.listDashboardRuns(20),
      this.runs.getStats(),
    ]);

    const runs = Array.isArray(runPage) ? runPage : [];
    const activeRun = [...runs]
      .filter((run) => String(run?.status || "") === "running")
      .sort((a, b) => String(b.startedAt || b.id).localeCompare(String(a.startedAt || a.id)))[0];
    const activeRunId = activeRun?.id
      ? String(activeRun.id)
      : String(
          [...jobs]
            .filter((job) => job?.createdAt)
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
            .find((job) => {
              const status = String(job?.status || "");
              return status === "starting" || status === "running";
            })?.runId || "",
        );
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

  @Sse("stream")
  stream(@Req() req: Request): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      let closed = false;
      let lastPayload = "";
      let heartbeatAt = Date.now();

      const emitSnapshot = async () => {
        if (closed) {
          return;
        }

        const snapshot = await this.getSnapshot().catch(() => null);
        if (snapshot) {
          const payload = JSON.stringify(snapshot);
          if (payload !== lastPayload) {
            lastPayload = payload;
            heartbeatAt = Date.now();
            subscriber.next({
              type: "snapshot",
              data: snapshot,
            });
            return;
          }
        }

        if (Date.now() - heartbeatAt >= DASHBOARD_HEARTBEAT_MS) {
          heartbeatAt = Date.now();
          subscriber.next({
            type: "heartbeat",
            data: { now: heartbeatAt },
          });
        }
      };

      const interval = setInterval(() => {
        void emitSnapshot();
      }, DASHBOARD_STREAM_POLL_MS);

      void emitSnapshot();

      const cleanup = () => {
        if (closed) {
          return;
        }
        closed = true;
        clearInterval(interval);
        req.off("close", cleanup);
        req.off("aborted", cleanup);
        subscriber.complete();
      };

      req.on("close", cleanup);
      req.on("aborted", cleanup);

      return cleanup;
    });
  }
}
