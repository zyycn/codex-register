import fs from "fs";
import path from "path";

import { Injectable } from "@nestjs/common";
import { count, desc, eq, or, sql } from "drizzle-orm";

import { DrizzleService } from "../database/drizzle.service";
import { runs } from "../database/schema";
import { readErrorInfoFromResult } from "../common/automation-error-info";
import { buildFrontendLogEntries } from "../common/logger.service";
import { listRunEvents, listRunLogEntries } from "./run-events";

@Injectable()
export class RunsService {
  constructor(private readonly drizzle: DrizzleService) {}

  async list(options?: {
    page?: number;
    pageSize?: number;
    search?: string;
  }): Promise<{
    items: any[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>;
  async list(limit?: number): Promise<any[]>;
  async list(
    optionsOrLimit: number | {
      page?: number;
      pageSize?: number;
      search?: string;
    } = 50,
  ): Promise<any[] | {
    items: any[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    if (typeof optionsOrLimit === "number") {
      const limit = Math.max(1, Math.round(optionsOrLimit || 50));
      const rows = await this.drizzle.db.select().from(runs).orderBy(desc(runs.startedAt)).limit(limit);
      return Promise.all(rows.map((run) => hydrateRunForApi(this.drizzle.db, run)));
    }

    const pageSize = Number.isFinite(optionsOrLimit.pageSize)
      ? Math.max(1, Math.min(Math.round(optionsOrLimit.pageSize || 0), 100))
      : 20;
    const page = Number.isFinite(optionsOrLimit.page)
      ? Math.max(1, Math.round(optionsOrLimit.page || 0))
      : 1;
    const search = String(optionsOrLimit.search || "").trim().toLowerCase();
    const offset = (page - 1) * pageSize;
    const searchClause = search
      ? or(
          sql`lower(${runs.id}) like ${`%${search}%`}`,
          sql`lower(coalesce(${runs.email}, '')) like ${`%${search}%`}`,
          sql`lower(coalesce(${runs.errorText}, '')) like ${`%${search}%`}`,
        )
      : undefined;

    const countQuery = this.drizzle.db.select({ count: sql<number>`count(*)` }).from(runs);
    const totalResult = searchClause ? await countQuery.where(searchClause) : await countQuery;
    const total = Number(totalResult[0]?.count || 0);

    const query = this.drizzle.db.select().from(runs);
    const rows = searchClause
      ? await query
          .where(searchClause)
          .orderBy(desc(runs.startedAt), desc(runs.id))
          .limit(pageSize)
          .offset(offset)
      : await query
          .orderBy(desc(runs.startedAt), desc(runs.id))
          .limit(pageSize)
          .offset(offset);

    return {
      items: await Promise.all(rows.map((run) => hydrateRunForApi(this.drizzle.db, run))),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getStats(): Promise<{ total: number; completed: number; failed: number; running: number }> {
    const [totals] = await this.drizzle.db
      .select({
        total: count(),
      })
      .from(runs);

    const [completed] = await this.drizzle.db
      .select({
        completed: count(),
      })
      .from(runs)
      .where(eq(runs.status, "completed"));

    const [failed] = await this.drizzle.db
      .select({
        failed: count(),
      })
      .from(runs)
      .where(eq(runs.status, "failed"));

    const [running] = await this.drizzle.db
      .select({
        running: count(),
      })
      .from(runs)
      .where(eq(runs.status, "running"));

    return {
      total: Number(totals?.total ?? 0) || 0,
      completed: Number(completed?.completed ?? 0) || 0,
      failed: Number(failed?.failed ?? 0) || 0,
      running: Number(running?.running ?? 0) || 0,
    };
  }

  async get(runId: string): Promise<any | null> {
    const [run] = await this.drizzle.db.select().from(runs).where(eq(runs.id, runId)).limit(1);
    return run ? hydrateRunForApi(this.drizzle.db, run) : null;
  }

  async getLogs(runId: string): Promise<any[]> {
    const eventLogs = await listRunLogEntries(this.drizzle.db, runId);
    return buildFrontendLogEntries(eventLogs);
  }

  async getEvents(runId: string): Promise<any[]> {
    return listRunEvents(this.drizzle.db, runId);
  }

  async getPreviewPath(runId: string): Promise<string | null> {
    const run = await this.get(runId);
    if (!run?.artifactsDir || run.status !== "running") {
      return null;
    }

    const livePath = path.join(run.artifactsDir, "live.png");
    if (fs.existsSync(livePath)) {
      return livePath;
    }

    return findLatestScreenshot(run.artifactsDir);
  }
}

async function hydrateRunForApi(db: any, run: any): Promise<any> {
  const eventLogs = await listRunLogEntries(db, run.id);
  const liveLogs = eventLogs.length
    ? buildFrontendLogEntries(eventLogs)
    : (run?.status === "running" ? buildFrontendLogEntries(readLogsFromRunFile(run.artifactsDir)) : []);
  const parsedResult = safeParseObject(run?.resultJson);
  const errorInfo = readErrorInfoFromResult(parsedResult, run?.errorText ?? null);
  return {
    ...run,
    finishedAt: run?.status === "running" ? null : run?.finishedAt ?? null,
    logsJson: liveLogs.length ? JSON.stringify(liveLogs) : run?.logsJson ?? "[]",
    resultJson: parsedResult ? JSON.stringify(parsedResult) : run?.resultJson ?? null,
    errorCode: errorInfo?.code ?? null,
    errorCategory: errorInfo?.category ?? null,
    retryable: errorInfo?.retryable ?? null,
    ...readRunMeta(run?.artifactsDir ?? null),
  };
}

function readLogsFromRunFile(artifactsDir: string | null): any[] {
  const parsed = readRunRecord(artifactsDir);
  return Array.isArray(parsed?.logs) ? parsed.logs : [];
}

function readRunMeta(artifactsDir: string | null): {
  startUrl?: string;
  signupScenario?: string;
  mode?: string;
} {
  const parsed = readRunRecord(artifactsDir);
  return {
    startUrl: typeof parsed?.startUrl === "string" ? parsed.startUrl : undefined,
    signupScenario: typeof parsed?.signupScenario === "string" ? parsed.signupScenario : undefined,
    mode: typeof parsed?.mode === "string" ? parsed.mode : undefined,
  };
}

function readRunRecord(artifactsDir: string | null): Record<string, unknown> | null {
  if (!artifactsDir) {
    return null;
  }
  const runFile = path.join(artifactsDir, "run.json");
  if (!fs.existsSync(runFile)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(runFile, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch (error) {
    return null;
  }
}

function safeParseArray(raw: string | null): any[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function safeParseObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch (error) {
    return null;
  }
}

function findLatestScreenshot(artifactsDir: string): string | null {
  if (!fs.existsSync(artifactsDir)) {
    return null;
  }
  const candidates = fs
    .readdirSync(artifactsDir)
    .filter((file) => file.endsWith(".png"))
    .map((file) => path.join(artifactsDir, file))
    .map((filePath) => ({ filePath, mtime: fs.statSync(filePath).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);

  return candidates[0]?.filePath ?? null;
}
