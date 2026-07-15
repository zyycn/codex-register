import { appendRunLogEvent, appendSequencedRunEvent, listRunEvents, listRunLogEntries, syncRunLogEvents } from "../../../src/registration/runs/run-events";
import { createInMemoryDb } from "../../../src/platform/persistence/sqlite/sqlite";

describe("run-events helpers", () => {
  it("appends log entries in sequence and ignores duplicates", async () => {
    const { db } = createInMemoryDb();
    appendRunLogEvent(db, "run-1", {
      timestamp: "2026-04-15T11:00:00.000Z",
      level: "info",
      emoji: "ℹ️",
      message: "first",
      meta: { step: 1 },
    }, 0);
    appendRunLogEvent(db, "run-1", {
      timestamp: "2026-04-15T11:00:00.000Z",
      level: "info",
      emoji: "ℹ️",
      message: "first",
      meta: { step: 1 },
    }, 0);
    appendRunLogEvent(db, "run-1", {
      timestamp: "2026-04-15T11:00:01.000Z",
      level: "success",
      emoji: "✅",
      message: "second",
      meta: { step: 2 },
    }, 1);

    const events = await listRunLogEntries(db, "run-1");
    expect(events).toEqual([
      {
        timestamp: "2026-04-15T11:00:00.000Z",
        level: "info",
        emoji: "ℹ️",
        message: "first",
        meta: { step: 1 },
      },
      {
        timestamp: "2026-04-15T11:00:01.000Z",
        level: "success",
        emoji: "✅",
        message: "second",
        meta: { step: 2 },
      },
    ]);
  });

  it("syncs only the missing tail of log entries", async () => {
    const { db } = createInMemoryDb();
    await syncRunLogEvents(db, "run-2", [{
      timestamp: "2026-04-15T11:00:00.000Z",
      level: "info",
      emoji: "ℹ️",
      message: "first",
      meta: {},
    }]);
    await syncRunLogEvents(db, "run-2", [
      {
        timestamp: "2026-04-15T11:00:00.000Z",
        level: "info",
        emoji: "ℹ️",
        message: "first",
        meta: {},
      },
      {
        timestamp: "2026-04-15T11:00:01.000Z",
        level: "warn",
        emoji: "⚠️",
        message: "second",
        meta: { retry: 1 },
      },
    ]);

    const events = await listRunLogEntries(db, "run-2");
    expect(events).toHaveLength(2);
    expect(events[1]).toEqual({
      timestamp: "2026-04-15T11:00:01.000Z",
      level: "warn",
      emoji: "⚠️",
      message: "second",
      meta: { retry: 1 },
    });
  });

  it("stores browser and status events with independent sequences", async () => {
    const { db } = createInMemoryDb();
    await appendSequencedRunEvent(db, {
      runId: "run-3",
      eventType: "status",
      timestamp: "2026-04-15T11:00:00.000Z",
      level: "info",
      emoji: "▶️",
      message: "运行开始",
      meta: { phase: "starting" },
    });
    await appendSequencedRunEvent(db, {
      runId: "run-3",
      eventType: "browser",
      timestamp: "2026-04-15T11:00:01.000Z",
      level: "success",
      emoji: "🧭",
      message: "浏览器已连接",
      meta: { debugPort: 9222 },
    });
    await appendSequencedRunEvent(db, {
      runId: "run-3",
      eventType: "status",
      timestamp: "2026-04-15T11:00:02.000Z",
      level: "success",
      emoji: "✅",
      message: "运行完成",
      meta: { phase: "completed" },
    });

    const events = await listRunEvents(db, "run-3");
    expect(events.map((item) => ({
      type: item.eventType,
      sequence: item.sequence,
      message: item.message,
    }))).toEqual([
      { type: "status", sequence: 0, message: "运行开始" },
      { type: "browser", sequence: 0, message: "浏览器已连接" },
      { type: "status", sequence: 1, message: "运行完成" },
    ]);
  });

  it("stores page and integration events as first-class event types", async () => {
    const { db } = createInMemoryDb();
    await appendSequencedRunEvent(db, {
      runId: "run-4",
      eventType: "page",
      timestamp: "2026-04-15T11:00:00.000Z",
      level: "warn",
      emoji: "🧾",
      message: "页面快照",
      meta: { label: "oauth-add-phone", url: "https://auth.openai.com/add-phone" },
    });
    await appendSequencedRunEvent(db, {
      runId: "run-4",
      eventType: "integration",
      timestamp: "2026-04-15T11:00:01.000Z",
      level: "warn",
      emoji: "⚠️",
      message: "Sub2API 同步失败",
      meta: { provider: "sub2api", status: "failed" },
    });

    const events = await listRunEvents(db, "run-4");
    expect(events.map((item) => item.eventType)).toEqual(["page", "integration"]);
    expect(events[0]?.meta.label).toBe("oauth-add-phone");
    expect(events[1]?.meta.provider).toBe("sub2api");
  });
});
