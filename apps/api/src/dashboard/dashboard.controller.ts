import { Controller, Get, MessageEvent, Req, Sse } from "@nestjs/common";
import type { Request } from "express";
import { Observable } from "rxjs";

import { DashboardService } from "./dashboard.service";

const DASHBOARD_STREAM_POLL_MS = 1000;
const DASHBOARD_HEARTBEAT_MS = 15000;

@Controller("dashboard")
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get("snapshot")
  async getSnapshot(): Promise<any> {
    return this.dashboard.getSnapshot();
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

        const snapshot = await this.dashboard.getSnapshot().catch(() => null);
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
