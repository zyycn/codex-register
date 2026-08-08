import type { Response } from "express";
import fs from "fs";

import { Controller, Get, Param, Query, Res } from "@nestjs/common";

import type { ApiRunRecord, RunListPage } from "./runs.service";
import { RunsService } from "./runs.service";

@Controller("runs")
export class RunsController {
  constructor(private readonly runs: RunsService) {}

  @Get("stats")
  async stats(): Promise<{ total: number; completed: number; failed: number; running: number }> {
    return this.runs.getStats();
  }

  @Get()
  async list(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
  ): Promise<RunListPage> {
    return this.runs.list({
      page: page ? Number.parseInt(page, 10) : undefined,
      pageSize: pageSize ? Number.parseInt(pageSize, 10) : undefined,
      search,
    });
  }

  @Get(":id")
  async get(@Param("id") id: string): Promise<ApiRunRecord | null> {
    return this.runs.get(id);
  }

  @Get(":id/logs")
  async logs(@Param("id") id: string): Promise<Awaited<ReturnType<RunsService["getLogs"]>>> {
    return this.runs.getLogs(id);
  }

  @Get(":id/events")
  async events(@Param("id") id: string): Promise<Awaited<ReturnType<RunsService["getEvents"]>>> {
    return this.runs.getEvents(id);
  }

  @Get(":id/preview")
  async preview(@Param("id") id: string, @Res() res: Response): Promise<void> {
    const filePath = await this.runs.getPreviewPath(id);
    if (!filePath) {
      res.status(404).end();
      return;
    }
    res.set({
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });
    res.sendFile(filePath);
  }

  @Get(":id/stream")
  async stream(@Param("id") id: string, @Res() res: Response): Promise<void> {
    res.writeHead(200, {
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
      Connection: "keep-alive",
      "Content-Type": "multipart/x-mixed-replace; boundary=frame",
    });

    let interval: NodeJS.Timeout | null = null;
    let closed = false;
    let lastFrameSignature = "";

    const tick = async (): Promise<void> => {
      if (closed || res.writableEnded || res.destroyed) {
        return;
      }

      const run = await this.runs.getPreviewState(id).catch(() => null);
      if (!run || run.status !== "running") {
        closed = true;
        if (interval) {
          clearInterval(interval);
        }
        res.end();
        return;
      }

      const target = await this.runs.getPreviewPath(id).catch(() => null);
      if (!target || !fs.existsSync(target)) {
        return;
      }

      const metadata = fs.statSync(target);
      if (!metadata.isFile()) {
        return;
      }
      const frameSignature = `${metadata.mtimeMs}:${metadata.size}`;
      if (frameSignature === lastFrameSignature) {
        return;
      }

      const image = fs.readFileSync(target);
      lastFrameSignature = frameSignature;
      res.write(`--frame\r\nContent-Type: image/png\r\nContent-Length: ${image.length}\r\n\r\n`);
      res.write(image);
      res.write("\r\n");
    };

    interval = setInterval(() => {
      void tick().catch(() => {});
    }, 1000);

    void tick().catch(() => {});

    res.on("close", () => {
      closed = true;
      if (interval) {
        clearInterval(interval);
      }
    });
  }
}
