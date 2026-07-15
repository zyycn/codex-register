import { randomUUID } from "crypto";
import { and, asc, eq, sql } from "drizzle-orm";

import type { LoggerEntry } from "../automation/automation.types";
import type { DrizzleService } from "../../platform/persistence/sqlite/drizzle.service";
import { runEvents } from "../../platform/persistence/sqlite/schema";
import { nowIso } from "../../platform/time/datetime";

export type RunEventType = "log" | "browser" | "status" | "step" | "artifact" | "page" | "integration" | "network";

export type RunEventRecord = {
  id?: string;
  runId: string;
  eventType: RunEventType;
  sequence?: number;
  timestamp: string;
  level: string;
  emoji: string;
  message: string;
  meta: Record<string, unknown>;
};

const LOG_EVENT_TYPE = "log";
const DISPLAY_META_FIELDS = [
  ["displayEmoji", "__displayEmoji"],
  ["displayMessage", "__displayMessage"],
  ["displayLevel", "__displayLevel"],
  ["displayDetail", "__displayDetail"],
] as const;
type RunsDb = DrizzleService["db"];

export async function listRunEvents(
  db: RunsDb,
  runId: string,
  eventType?: RunEventType,
): Promise<RunEventRecord[]> {
  const clauses = [eq(runEvents.runId, runId)];
  if (eventType) {
    clauses.push(eq(runEvents.eventType, eventType));
  }

  const rows = await db
    .select()
    .from(runEvents)
    .where(and(...clauses))
    .orderBy(asc(runEvents.timestamp), asc(runEvents.eventType), asc(runEvents.sequence), asc(runEvents.createdAt));

  return rows.map((row) => ({
    id: String(row.id || ""),
    runId: String(row.runId || ""),
    eventType: normalizeEventType(row.eventType),
    sequence: Number(row.sequence || 0),
    timestamp: String(row.timestamp || ""),
    level: String(row.level || ""),
    emoji: String(row.emoji || ""),
    message: String(row.message || ""),
    meta: parseMetaJson(row.metaJson),
  }));
}

export async function listRunLogEntries(db: RunsDb, runId: string): Promise<LoggerEntry[]> {
  const rows = await listRunEvents(db, runId, LOG_EVENT_TYPE);
  return rows.map((row) => ({
    timestamp: row.timestamp,
    level: row.level,
    emoji: row.emoji,
    message: row.message,
    displayEmoji: optionalDisplayValue(row.meta.__displayEmoji),
    displayMessage: optionalDisplayValue(row.meta.__displayMessage),
    displayLevel: optionalDisplayValue(row.meta.__displayLevel),
    displayDetail: optionalDisplayValue(row.meta.__displayDetail),
    meta: stripDisplayMeta(row.meta),
  }));
}

export async function syncRunLogEvents(db: RunsDb, runId: string, entries: LoggerEntry[]): Promise<void> {
  if (!runId || !Array.isArray(entries) || !entries.length) {
    return;
  }

  const existingCount = await getSyncedLogEventCount(db, runId);
  if (existingCount >= entries.length) {
    return;
  }

  const pending = entries.slice(existingCount).map((entry, index) =>
    buildRunEvent({
      runId,
      eventType: LOG_EVENT_TYPE,
      sequence: existingCount + index,
      timestamp: String(entry.timestamp || nowIso()),
      level: String(entry.level || ""),
      emoji: String(entry.emoji || ""),
      message: String(entry.message || ""),
      meta: buildEventMeta(entry),
    }),
  );
  if (!pending.length) {
    return;
  }

  db
    .insert(runEvents)
    .values(pending)
    .onConflictDoNothing({
      target: [runEvents.runId, runEvents.eventType, runEvents.sequence],
    })
    .run();
}

export function appendRunLogEvent(db: RunsDb, runId: string, entry: LoggerEntry, sequence: number): void {
  if (!runId || !Number.isFinite(sequence)) {
    return;
  }

  insertRunEvent(db, {
    runId,
    eventType: LOG_EVENT_TYPE,
    sequence,
    timestamp: String(entry.timestamp || nowIso()),
    level: String(entry.level || ""),
    emoji: String(entry.emoji || ""),
    message: String(entry.message || ""),
    meta: buildEventMeta(entry),
  });
}

export async function appendSequencedRunEvent(
  db: RunsDb,
  event: Omit<RunEventRecord, "sequence" | "id">,
): Promise<void> {
  const sequence = await getEventCount(db, event.runId, event.eventType);
  insertRunEvent(db, {
    ...event,
    sequence,
  });
}

function buildEventMeta(entry: LoggerEntry): Record<string, unknown> {
  const meta = { ...entry.meta };
  for (const [entryKey, metaKey] of DISPLAY_META_FIELDS) {
    const value = entry[entryKey];
    if (value) {
      meta[metaKey] = value;
    }
  }
  return meta;
}

function stripDisplayMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const next = { ...(meta ?? {}) };
  for (const [, metaKey] of DISPLAY_META_FIELDS) {
    delete next[metaKey];
  }
  return next;
}

function optionalDisplayValue(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  return text || undefined;
}

function insertRunEvent(
  db: RunsDb,
  event: Omit<RunEventRecord, "id">,
): void {
  db
    .insert(runEvents)
    .values(buildRunEvent(event))
    .onConflictDoNothing({
      target: [runEvents.runId, runEvents.eventType, runEvents.sequence],
    })
    .run();
}

async function getEventCount(db: RunsDb, runId: string, eventType: RunEventType): Promise<number> {
  const [existingRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(runEvents)
    .where(and(eq(runEvents.runId, runId), eq(runEvents.eventType, eventType)));
  return Number(existingRow?.count ?? 0);
}

async function getSyncedLogEventCount(db: RunsDb, runId: string): Promise<number> {
  const [existingRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(runEvents)
    .where(and(
      eq(runEvents.runId, runId),
      eq(runEvents.eventType, LOG_EVENT_TYPE),
      sql`${runEvents.sequence} >= 0`,
    ));
  return Number(existingRow?.count ?? 0);
}

function buildRunEvent(event: Omit<RunEventRecord, "id">) {
  const createdAt = nowIso();
  return {
    id: randomUUID(),
    runId: event.runId,
    eventType: event.eventType,
    sequence: Number(event.sequence ?? 0),
    timestamp: String(event.timestamp || createdAt),
    level: String(event.level || ""),
    emoji: String(event.emoji || ""),
    message: String(event.message || ""),
    metaJson: JSON.stringify(event.meta ?? {}),
    createdAt,
  };
}

function normalizeEventType(raw: unknown): RunEventType {
  const value = String(raw || "").trim().toLowerCase();
  if (
    value === "browser"
    || value === "status"
    || value === "step"
    || value === "artifact"
    || value === "page"
    || value === "integration"
    || value === "network"
  ) {
    return value;
  }
  return "log";
}

function parseMetaJson(raw: string | null): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch (error) {
    return {};
  }
}
