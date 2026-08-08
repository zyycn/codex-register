import { spawn } from "child_process";
import fs from "fs";
import net from "net";
import path from "path";

import { Controller, Get, InternalServerErrorException, MessageEvent, Post, Req, ServiceUnavailableException, Sse } from "@nestjs/common";
import type { Request } from "express";
import { Observable } from "rxjs";

import { JobsService } from "../../registration/jobs/jobs.service";
import { RunsService } from "../../registration/runs/runs.service";

const DASHBOARD_STREAM_POLL_MS = 1000;
const DASHBOARD_HEARTBEAT_MS = 15000;
const DASHBOARD_LOG_LIMIT = 200;
const TAKEOVER_PORT = 6080;
const TAKEOVER_READY_TIMEOUT_MS = 5000;
const TAKEOVER_POLL_MS = 200;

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
        intervalMs: worker.intervalMs,
      },
      jobs,
      runs,
      stats,
      logs: Array.isArray(logs) ? logs.slice(-DASHBOARD_LOG_LIMIT) : [],
    };
  }

  @Post("takeover/start")
  async startTakeover() {
    if (await this.isTakeoverReady()) {
      return { status: "running" as const };
    }

    const command = this.resolveTakeoverScriptPath();
    if (!command) {
      throw new ServiceUnavailableException("Takeover debug script is unavailable");
    }

    try {
      this.spawnTakeover(command);
    }
    catch (error) {
      throw new InternalServerErrorException(
        `Failed to start takeover debug: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    }

    const ready = await this.waitForTakeoverReady();
    if (!ready) {
      throw new ServiceUnavailableException("Takeover debug did not become ready in time");
    }

    return { status: "started" as const };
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

  protected resolveTakeoverScriptPath(): string | null {
    for (const candidate of [
      process.env.CDP_DEBUG_SCRIPT,
      "/usr/local/bin/start-codex-cdp-debug",
      "/app/docker/cdp-debug.sh",
      path.resolve(process.cwd(), "docker/cdp-debug.sh"),
      path.resolve(process.cwd(), "../docker/cdp-debug.sh"),
      path.resolve(process.cwd(), "../../docker/cdp-debug.sh"),
    ]) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }

    return null;
  }

  protected spawnTakeover(command: string): void {
    const child = spawn("sh", [command, "takeover"], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  }

  protected async isTakeoverReady(): Promise<boolean> {
    return isLocalPortListening(TAKEOVER_PORT);
  }

  protected async waitForTakeoverReady(): Promise<boolean> {
    return waitForLocalPort(TAKEOVER_PORT, TAKEOVER_READY_TIMEOUT_MS);
  }
}

function waitForLocalPort(port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve) => {
    const check = async () => {
      if (await isLocalPortListening(port)) {
        resolve(true);
        return;
      }

      if (Date.now() >= deadline) {
        resolve(false);
        return;
      }

      setTimeout(() => {
        void check();
      }, TAKEOVER_POLL_MS);
    };

    void check();
  });
}

function isLocalPortListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const finish = (value: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };

    socket.setTimeout(300);
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });
}
