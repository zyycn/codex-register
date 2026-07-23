import fs from "fs";
import os from "os";
import path from "path";

import { syncRunLogEvents } from "../../../src/registration/runs/run-events";
import { RunsService } from "../../../src/registration/runs/runs.service";
import { createInMemoryDb } from "../../../src/platform/persistence/sqlite/sqlite";
import * as schema from "../../../src/platform/persistence/sqlite/schema";

describe("RunsService", () => {
  it("reports aggregate run stats", async () => {
    const { db } = createInMemoryDb();
    await db.insert(schema.runs).values([
      {
        id: "run-stats-1",
        jobId: "job-stats-1",
        status: "completed",
        startedAt: "2026-04-15T03:34:24.338Z",
        finishedAt: "2026-04-15T03:35:24.338Z",
        email: "user1@example.com",
        finalUrl: "https://chatgpt.com/",
        artifactsDir: "/tmp/run-stats-1",
        browserJson: "{}",
        resultJson: "{}",
        errorText: "",
        logsJson: "[]",
      },
      {
        id: "run-stats-2",
        jobId: "job-stats-2",
        status: "failed",
        startedAt: "2026-04-15T03:36:24.338Z",
        finishedAt: "2026-04-15T03:37:24.338Z",
        email: "user2@example.com",
        finalUrl: "",
        artifactsDir: "/tmp/run-stats-2",
        browserJson: "{}",
        resultJson: "{}",
        errorText: "failed",
        logsJson: "[]",
      },
      {
        id: "run-stats-3",
        jobId: "job-stats-3",
        status: "running",
        startedAt: "2026-04-15T03:38:24.338Z",
        finishedAt: "2026-04-15T03:38:24.338Z",
        email: "user3@example.com",
        finalUrl: "",
        artifactsDir: "/tmp/run-stats-3",
        browserJson: "{}",
        resultJson: "{}",
        errorText: "",
        logsJson: "[]",
      },
    ]);

    const service = new RunsService({ db } as any);

    await expect(service.getStats()).resolves.toEqual({
      total: 3,
      completed: 1,
      failed: 1,
      running: 1,
    });
  });

  it("returns dashboard summaries without a duplicate createdAt field", async () => {
    const { db } = createInMemoryDb();
    await db.insert(schema.runs).values({
      id: "run-dashboard-1",
      jobId: "job-dashboard-1",
      status: "running",
      startedAt: "2026-04-15T03:38:24.338Z",
      finishedAt: "2026-04-15T03:38:24.338Z",
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-dashboard-1",
      browserJson: "{}",
      resultJson: "{}",
      errorText: "",
      logsJson: "[]",
    });

    const service = new RunsService({ db } as any);
    const [summary] = await service.listDashboardRuns(1);

    expect(summary).toEqual({
      id: "run-dashboard-1",
      status: "running",
      email: "user@example.com",
      startedAt: "2026-04-15T03:38:24.338Z",
      finishedAt: null,
      finalUrl: null,
      errorText: null,
      errorCategory: null,
      retryable: null,
      startUrl: null,
    });
  });

  it("hydrates running runs with event-backed live logs and a null finishedAt", async () => {
    const { db } = createInMemoryDb();
    const startedAt = "2026-04-15T03:34:24.338Z";
    const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), "run-service-"));
    fs.writeFileSync(path.join(artifactsDir, "run.json"), JSON.stringify({
      startUrl: "https://chatgpt.com",
      signupScenario: "chatgpt",
      mode: "run",
      logs: [{ message: "artifact log entry" }],
    }), "utf8");

    await db.insert(schema.runs).values({
      id: "run-1",
      jobId: "job-1",
      status: "running",
      startedAt,
      finishedAt: startedAt,
      email: "user@example.com",
      finalUrl: null,
      artifactsDir,
      browserJson: "{}",
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });
    await syncRunLogEvents(db, "run-1", [{
      timestamp: "2026-04-15T03:34:25.000Z",
      level: "info",
      emoji: "ℹ️",
      message: "event log entry",
      meta: {},
    }]);

    const service = new RunsService({ db } as any);
    const [listed] = await service.list(1);
    const fetched = await service.get("run-1");

    expect(listed.finishedAt).toBeNull();
    expect(listed.logsJson).toBe(JSON.stringify([{
      timestamp: "2026-04-15T03:34:25.000Z",
      level: "info",
      emoji: "ℹ️",
      message: "event log entry",
      displayEmoji: "ℹ️",
      displayMessage: "event log entry",
      displayLevel: "info",
      meta: {},
    }]));
    expect(listed.startUrl).toBe("https://chatgpt.com");
    expect(listed.errorCode).toBeNull();
    expect(fetched?.finishedAt).toBeNull();
    expect(fetched?.logsJson).toBe(JSON.stringify([{
      timestamp: "2026-04-15T03:34:25.000Z",
      level: "info",
      emoji: "ℹ️",
      message: "event log entry",
      displayEmoji: "ℹ️",
      displayMessage: "event log entry",
      displayLevel: "info",
      meta: {},
    }]));
  });

  it("filters noisy network and polling logs from frontend run logs", async () => {
    const { db } = createInMemoryDb();
    await db.insert(schema.runs).values({
      id: "run-filter-1",
      jobId: "job-filter-1",
      status: "running",
      startedAt: "2026-04-15T03:34:24.338Z",
      finishedAt: "2026-04-15T03:34:24.338Z",
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-filter-1",
      browserJson: "{}",
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });
    await syncRunLogEvents(db, "run-filter-1", [
      {
        timestamp: "2026-04-15T03:34:25.000Z",
        level: "warn",
        emoji: "⚠️",
        message: "网络请求失败",
        meta: { url: "https://chatgpt.com/api/auth" },
      },
      {
        timestamp: "2026-04-15T03:34:26.000Z",
        level: "wait",
        emoji: "⏳",
        message: "轮询邮箱收件箱",
        meta: {},
      },
      {
        timestamp: "2026-04-15T03:34:27.000Z",
        level: "success",
        emoji: "✅",
        message: "流程执行完成",
        displayMessage: "这一轮顺利跑完了",
        displayLevel: "success",
        meta: {},
      },
    ]);

    const service = new RunsService({ db } as any);
    const logs = await service.getLogs("run-filter-1");
    const run = await service.get("run-filter-1");
    const parsedLogs = JSON.parse(String(run?.logsJson || "[]"));

    expect(logs).toEqual([
      expect.objectContaining({
        message: "流程执行完成",
        displayMessage: "这一轮顺利跑完了",
        displayDetail: "主流程已经稳稳收尾，关键结果也已经拿到手。",
      }),
    ]);
    expect(parsedLogs).toEqual([
      expect.objectContaining({
        message: "流程执行完成",
        displayMessage: "这一轮顺利跑完了",
        displayDetail: "主流程已经稳稳收尾，关键结果也已经拿到手。",
      }),
    ]);
  });

  it("reads run logs only from run_events and ignores file/db summaries", async () => {
    const { db } = createInMemoryDb();
    const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), "run-service-db-only-"));
    fs.writeFileSync(path.join(artifactsDir, "run.json"), JSON.stringify({
      logs: [{ message: "artifact log entry" }],
    }), "utf8");
    await db.insert(schema.runs).values({
      id: "run-db-only-1",
      jobId: "job-db-only-1",
      status: "completed",
      startedAt: "2026-04-15T03:34:24.338Z",
      finishedAt: "2026-04-15T03:35:24.338Z",
      email: "user@example.com",
      finalUrl: null,
      artifactsDir,
      browserJson: "{}",
      resultJson: null,
      errorText: null,
      logsJson: JSON.stringify([{ message: "summary log entry" }]),
    });

    const service = new RunsService({ db } as any);

    await expect(service.getLogs("run-db-only-1")).resolves.toEqual([]);
  });

  it("supports paginated run search by email, id, and error text", async () => {
    const { db } = createInMemoryDb();
    await db.insert(schema.runs).values([
      {
        id: "run-search-1",
        jobId: "job-search-1",
        status: "completed",
        startedAt: "2026-04-15T03:40:24.338Z",
        finishedAt: "2026-04-15T03:41:24.338Z",
        email: "alpha@example.com",
        finalUrl: "https://chatgpt.com/",
        artifactsDir: "/tmp/run-search-1",
        browserJson: "{}",
        resultJson: "{}",
        errorText: "",
        logsJson: "[]",
      },
      {
        id: "run-search-2",
        jobId: "job-search-2",
        status: "failed",
        startedAt: "2026-04-15T03:42:24.338Z",
        finishedAt: "2026-04-15T03:43:24.338Z",
        email: "beta@example.com",
        finalUrl: "",
        artifactsDir: "/tmp/run-search-2",
        browserJson: "{}",
        resultJson: "{}",
        errorText: "about-you 提交后未进入下一步页面",
        logsJson: "[]",
      },
      {
        id: "special-run-id",
        jobId: "job-search-3",
        status: "completed",
        startedAt: "2026-04-15T03:44:24.338Z",
        finishedAt: "2026-04-15T03:45:24.338Z",
        email: "gamma@example.com",
        finalUrl: "https://chatgpt.com/",
        artifactsDir: "/tmp/run-search-3",
        browserJson: "{}",
        resultJson: "{}",
        errorText: "",
        logsJson: "[]",
      },
    ]);

    const service = new RunsService({ db } as any);

    await expect(service.list({
      page: 1,
      pageSize: 2,
      search: "example.com",
    })).resolves.toMatchObject({
      total: 3,
      page: 1,
      pageSize: 2,
      totalPages: 2,
    });

    await expect(service.list({
      page: 2,
      pageSize: 2,
      search: "example.com",
    })).resolves.toMatchObject({
      total: 3,
      page: 2,
      pageSize: 2,
      totalPages: 2,
      items: [
        expect.objectContaining({ email: "alpha@example.com" }),
      ],
    });

    await expect(service.list({
      page: 1,
      pageSize: 20,
      search: "about-you",
    })).resolves.toMatchObject({
      total: 1,
      items: [
        expect.objectContaining({ id: "run-search-2" }),
      ],
    });

    await expect(service.list({
      page: 1,
      pageSize: 20,
      search: "special-run-id",
    })).resolves.toMatchObject({
      total: 1,
      items: [
        expect.objectContaining({ id: "special-run-id" }),
      ],
    });
  });

  it("returns ordered run events across event types", async () => {
    const { db } = createInMemoryDb();
    await db.insert(schema.runs).values({
      id: "run-events-1",
      jobId: "job-events-1",
      status: "completed",
      startedAt: "2026-04-15T03:34:24.338Z",
      finishedAt: "2026-04-15T03:35:24.338Z",
      email: "user@example.com",
      finalUrl: "https://chatgpt.com/",
      artifactsDir: "/tmp/run-events-1",
      browserJson: "{}",
      resultJson: null,
      errorText: null,
      logsJson: "[]",
    });
    await syncRunLogEvents(db, "run-events-1", [{
      timestamp: "2026-04-15T03:34:25.000Z",
      level: "info",
      emoji: "ℹ️",
      message: "event log entry",
      meta: {},
    }]);
    await db.insert(schema.runEvents).values([
      {
        id: "evt-status-1",
        runId: "run-events-1",
        eventType: "status",
        sequence: 0,
        timestamp: "2026-04-15T03:34:24.000Z",
        level: "info",
        emoji: "▶️",
        message: "运行开始",
        metaJson: JSON.stringify({ phase: "starting" }),
        createdAt: "2026-04-15T03:34:24.000Z",
      },
      {
        id: "evt-browser-1",
        runId: "run-events-1",
        eventType: "browser",
        sequence: 0,
        timestamp: "2026-04-15T03:35:24.000Z",
        level: "success",
        emoji: "🧭",
        message: "浏览器已连接",
        metaJson: JSON.stringify({ debugPort: 9222 }),
        createdAt: "2026-04-15T03:35:24.000Z",
      },
    ]);

    const service = new RunsService({ db } as any);
    const events = await service.getEvents("run-events-1");

    expect(events.map((item) => item.message)).toEqual([
      "运行开始",
      "event log entry",
      "浏览器已连接",
    ]);
    expect(events.map((item) => item.eventType)).toEqual([
      "status",
      "log",
      "browser",
    ]);
  });

  it("surfaces structured error info from resultJson or errorText", async () => {
    const { db } = createInMemoryDb();
    await db.insert(schema.runs).values({
      id: "run-2",
      jobId: "job-2",
      status: "failed",
      startedAt: "2026-04-15T03:34:24.338Z",
      finishedAt: "2026-04-15T03:35:24.338Z",
      email: "user@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-2",
      browserJson: "{}",
      resultJson: JSON.stringify({
        errorInfo: {
          code: "phone_required",
          category: "phone",
          retryable: false,
          detail: "OAuth 流程进入 add-phone（电话号码必填），当前实现未接入手机号验证",
        },
      }),
      errorText: "OAuth 流程进入 add-phone（电话号码必填），当前实现未接入手机号验证",
      logsJson: "[]",
    });

    const service = new RunsService({ db } as any);
    const [listed] = await service.list(1);

    expect(listed.errorCode).toBe("phone_required");
    expect(listed.errorCategory).toBe("phone");
    expect(listed.retryable).toBe(false);
  });

  it("lists only runs owned by the requested provider and exposes their flow", async () => {
    const { db } = createInMemoryDb();
    await db.insert(schema.jobs).values([
      {
        id: "job-openai",
        batchId: null,
        sequenceIndex: null,
        mode: "run",
        status: "completed",
        payloadJson: JSON.stringify({ providerId: "openai", providerFlow: "codex-oauth" }),
        createdAt: "2026-07-22T00:00:00.000Z",
        startedAt: null,
        finishedAt: null,
        runId: "run-openai",
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
      {
        id: "job-grok",
        batchId: null,
        sequenceIndex: null,
        mode: "oauth-only",
        status: "completed",
        payloadJson: JSON.stringify({ providerId: "grok", providerFlow: "oauth-only" }),
        createdAt: "2026-07-22T00:00:01.000Z",
        startedAt: null,
        finishedAt: null,
        runId: "run-grok",
        artifactsDir: null,
        finalUrl: null,
        errorText: null,
      },
    ]);
    await db.insert(schema.runs).values([
      runRecord("run-openai", "job-openai", "2026-07-22T00:00:00.000Z"),
      runRecord("run-grok", "job-grok", "2026-07-22T00:00:01.000Z"),
    ]);

    const service = new RunsService({ db } as any);

    await expect(service.listByProvider("grok")).resolves.toEqual([
      expect.objectContaining({
        id: "run-grok",
        providerId: "grok",
        providerFlow: "oauth-only",
      }),
    ]);
    await expect(service.listByProvider("openai")).resolves.toEqual([
      expect.objectContaining({
        id: "run-openai",
        providerId: "openai",
        providerFlow: "codex-oauth",
      }),
    ]);
  });
});

function runRecord(id: string, jobId: string, startedAt: string) {
  return {
    id,
    jobId,
    status: "completed",
    startedAt,
    finishedAt: startedAt,
    email: `${id}@example.com`,
    finalUrl: null,
    artifactsDir: `/tmp/${id}`,
    browserJson: "{}",
    resultJson: "{}",
    errorText: null,
    logsJson: "[]",
  };
}
