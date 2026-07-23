import fs from "fs";
import path from "path";

import { Injectable } from "@nestjs/common";
import { count, desc, eq, or, sql } from "drizzle-orm";

import type { LoggerEntry } from "../automation/automation.types";
import { readErrorInfoFromResult } from "../../platform/logging/automation-error-info";
import { buildFrontendLogEntries } from "../../platform/logging/logger.service";
import { DrizzleService } from "../../platform/persistence/sqlite/drizzle.service";
import { jobs, runs } from "../../platform/persistence/sqlite/schema";
import { resolveRuntimeArtifactDirectory } from "../../platform/runtime/runtime-artifact-path";
import { listRunEvents, listRunLogEntries } from "./run-events";

@Injectable()
export class RunsService {
  constructor(private readonly drizzle: DrizzleService) {}

  async listDashboardRuns(limit = 20): Promise<DashboardRunSummary[]> {
    const rows = await this.drizzle.db
      .select()
      .from(runs)
      .orderBy(desc(runs.startedAt), desc(runs.id))
      .limit(Math.max(1, Math.round(limit || 20)));

    return rows.map((run) => hydrateRunSummaryForDashboard(run));
  }

  async list(limit: number): Promise<ApiRunRecord[]>;
  async list(options?: RunListOptions): Promise<RunListPage>;
  async list(options?: RunListOptions | number): Promise<RunListPage | ApiRunRecord[]> {
    if (typeof options === "number") {
      return this.listRecent(options);
    }
    const listOptions = options ?? {};
    const pageSize = Number.isFinite(listOptions.pageSize)
      ? Math.max(1, Math.min(Math.round(listOptions.pageSize || 0), 100))
      : 20;
    const page = Number.isFinite(listOptions.page)
      ? Math.max(1, Math.round(listOptions.page || 0))
      : 1;
    const search = String(listOptions.search || "").trim().toLowerCase();
    const offset = (page - 1) * pageSize;
    const searchClause = search
      ? or(
          sql`lower(${runs.id}) like ${`%${search}%`}`,
          sql`lower(coalesce(${runs.email}, '')) like ${`%${search}%`}`,
          sql`lower(coalesce(${runs.errorText}, '')) like ${`%${search}%`}`,
        )
      : undefined;

    const totalResult = searchClause
      ? await this.drizzle.db.select({ count: sql<number>`count(*)` }).from(runs).where(searchClause)
      : await this.drizzle.db.select({ count: sql<number>`count(*)` }).from(runs);
    const total = Number(totalResult[0]?.count || 0);

    const rows = searchClause
      ? await this.drizzle.db
          .select()
          .from(runs)
          .where(searchClause)
          .orderBy(desc(runs.startedAt), desc(runs.id))
          .limit(pageSize)
          .offset(offset)
      : await this.drizzle.db
          .select()
          .from(runs)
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

  async listRecent(limit = 50): Promise<ApiRunRecord[]> {
    const normalizedLimit = Math.max(1, Math.round(limit || 50));
    const rows = await this.drizzle.db.select().from(runs).orderBy(desc(runs.startedAt)).limit(normalizedLimit);
    return Promise.all(rows.map((run) => hydrateRunForApi(this.drizzle.db, run)));
  }

  async listByProvider(providerIdInput: string, limit = 12): Promise<ApiRunRecord[]> {
    const providerId = normalizeRunProviderId(providerIdInput);
    const normalizedLimit = Math.max(1, Math.min(Math.round(limit || 12), 50));
    const candidates = await this.drizzle.db
      .select({
        run: runs,
        jobMode: jobs.mode,
        jobPayloadJson: jobs.payloadJson,
      })
      .from(runs)
      .leftJoin(jobs, eq(jobs.id, runs.jobId))
      .orderBy(desc(runs.startedAt), desc(runs.id))
      .limit(Math.max(normalizedLimit * 8, 100));

    const selected = candidates
      .map((candidate) => ({
        ...candidate,
        target: readProviderTarget(candidate.jobPayloadJson, candidate.jobMode),
      }))
      .filter(candidate => candidate.target.providerId === providerId)
      .slice(0, normalizedLimit);

    return Promise.all(selected.map(candidate => hydrateRunForApi(this.drizzle.db, candidate.run, candidate.target)));
  }

  async getStats(): Promise<{ total: number; completed: number; failed: number; running: number }> {
    const [totals] = await this.drizzle.db
      .select({
        total: count(),
        completed: sql<number>`sum(case when ${runs.status} = 'completed' then 1 else 0 end)`,
        failed: sql<number>`sum(case when ${runs.status} = 'failed' then 1 else 0 end)`,
        running: sql<number>`sum(case when ${runs.status} = 'running' then 1 else 0 end)`,
      })
      .from(runs);

    return {
      total: Number(totals?.total ?? 0) || 0,
      completed: Number(totals?.completed ?? 0) || 0,
      failed: Number(totals?.failed ?? 0) || 0,
      running: Number(totals?.running ?? 0) || 0,
    };
  }

  async get(runId: string): Promise<ApiRunRecord | null> {
    const [run] = await this.drizzle.db.select().from(runs).where(eq(runs.id, runId)).limit(1);
    return run ? hydrateRunForApi(this.drizzle.db, run) : null;
  }

  async getLogs(runId: string): Promise<ReturnType<typeof buildFrontendLogEntries>> {
    const eventLogs = await listRunLogEntries(this.drizzle.db, runId);
    return buildFrontendLogEntries(eventLogs);
  }

  async getEvents(runId: string): Promise<Awaited<ReturnType<typeof listRunEvents>>> {
    return listRunEvents(this.drizzle.db, runId);
  }

  async getPreviewState(runId: string): Promise<RunPreviewState | null> {
    const [run] = await this.drizzle.db
      .select({
        id: runs.id,
        status: runs.status,
        artifactsDir: runs.artifactsDir,
      })
      .from(runs)
      .where(eq(runs.id, runId))
      .limit(1);

    return run ?? null;
  }

  async getPreviewPath(runId: string): Promise<string | null> {
    const run = await this.getPreviewState(runId);
    if (!run?.artifactsDir || run.status !== "running") {
      return null;
    }

    const artifactsDir = resolveRuntimeArtifactDirectory(run.artifactsDir);
    if (!artifactsDir) {
      return null;
    }

    const livePath = path.join(artifactsDir, "live.png");
    if (fs.existsSync(livePath)) {
      return livePath;
    }

    return findLatestScreenshot(artifactsDir);
  }
}

export type RunListOptions = {
  page?: number;
  pageSize?: number;
  search?: string;
};

type RunRow = typeof runs.$inferSelect;

export type RunListPage = {
  items: ApiRunRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type DashboardRunSummary = {
  id: string;
  status: string;
  email: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  finalUrl: string | null;
  errorText: string | null;
  errorCategory: string | null;
  retryable: boolean | null;
  startUrl: string | null;
};

export type RunPreviewState = Pick<RunRow, "id" | "status" | "artifactsDir">;

export type ApiRunRecord = Omit<RunRow, "finishedAt"> & {
  finishedAt: string | null;
  logsJson: string;
  resultJson: string | null;
  errorCode: string | null;
  errorCategory: string | null;
  retryable: boolean | null;
  startUrl?: string;
  signupScenario?: string;
  mode?: string;
  providerId?: "openai" | "grok";
  providerFlow?: string;
};

function hydrateRunSummaryForDashboard(run: RunRow): DashboardRunSummary {
  const parsedResult = safeParseObject(run?.resultJson);
  const errorInfo = readErrorInfoFromResult(parsedResult, run?.errorText ?? null);
  const meta = readRunMeta(run?.artifactsDir ?? null);

  return {
    id: String(run.id),
    status: String(run.status),
    email: run.email ? String(run.email) : null,
    startedAt: run.startedAt ? String(run.startedAt) : null,
    finishedAt: run.status === "running" ? null : run.finishedAt ? String(run.finishedAt) : null,
    finalUrl: run.finalUrl ? String(run.finalUrl) : null,
    errorText: run.errorText ? String(run.errorText) : null,
    errorCategory: errorInfo?.category ?? null,
    retryable: errorInfo?.retryable ?? null,
    startUrl: meta.startUrl ?? null,
  };
}

async function hydrateRunForApi(
  db: DrizzleService["db"],
  run: RunRow,
  providerTarget?: { providerId: "openai" | "grok"; providerFlow: string },
): Promise<ApiRunRecord> {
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
    ...(providerTarget ?? {}),
  };
}

function readProviderTarget(
  payloadJson: string | null,
  jobMode: string | null,
): { providerId: "openai" | "grok"; providerFlow: string } {
  const payload = safeParseObject(payloadJson);
  const providerId = normalizeRunProviderId(payload?.providerId);
  const requestedFlow = String(payload?.providerFlow || "").trim();
  if (providerId === "grok") {
    return {
      providerId,
      providerFlow: requestedFlow === "full" ? "full" : "oauth-only",
    };
  }
  return {
    providerId,
    providerFlow: requestedFlow === "oauth-only" || jobMode === "oauth-only"
      ? "oauth-only"
      : "codex-oauth",
  };
}

function normalizeRunProviderId(value: unknown): "openai" | "grok" {
  return String(value || "").trim().toLowerCase() === "grok" ? "grok" : "openai";
}

function readLogsFromRunFile(artifactsDir: string | null): LoggerEntry[] {
  const parsed = readRunRecord(artifactsDir);
  const logs = parsed?.logs;
  return Array.isArray(logs) ? logs.filter(isLoggerEntry) : [];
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
  const resolvedDirectory = resolveRuntimeArtifactDirectory(artifactsDir);
  if (!resolvedDirectory) {
    return null;
  }
  const runFile = path.join(resolvedDirectory, "run.json");
  if (!fs.existsSync(runFile)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(runFile, "utf8");
    return readObject(JSON.parse(raw));
  } catch (error) {
    return null;
  }
}

function safeParseObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) {
    return null;
  }
  try {
    return readObject(JSON.parse(raw));
  } catch (error) {
    return null;
  }
}

function isLoggerEntry(value: unknown): value is LoggerEntry {
  const entry = readObject<Partial<LoggerEntry>>(value);
  return Boolean(
    entry
      && typeof entry.timestamp === "string"
      && typeof entry.level === "string"
      && typeof entry.emoji === "string"
      && typeof entry.message === "string",
  );
}

function readObject<T extends Record<string, unknown> = Record<string, unknown>>(value: unknown): T | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as T
    : null;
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
