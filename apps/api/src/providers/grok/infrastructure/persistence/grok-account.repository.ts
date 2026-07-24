import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { and, asc, desc, eq, gt, inArray, isNull, like, lte, ne, or, sql } from "drizzle-orm";

import { nowIso, toIso } from "../../../../platform/time/datetime";
import { DrizzleService } from "../../../../platform/persistence/sqlite/drizzle.service";
import {
  grokAccounts,
  grokAccountRuns,
  grokAccountImports,
  grokCredentialDeliveries,
  grokLoginCredentials,
  grokOAuthCredentials,
  grokSsoCredentials,
} from "../../../../platform/persistence/sqlite/schema";
import type {
  GrokAccountImportInput,
  GrokAccountListPage,
  GrokAccountAvailability,
  GrokApiAccessResult,
  GrokApiAccessStatus,
  GrokClaimedAccount,
  GrokImportResult,
  GrokOAuthCredentialSnapshot,
} from "../../domain/grok-account.types";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const CLAIM_STALE_MS = 2 * 60 * 60 * 1000;

@Injectable()
export class GrokAccountRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async list(options: {
    page?: number;
    pageSize?: number;
    search?: string;
    availability?: string;
  } = {}): Promise<GrokAccountListPage> {
    this.releaseTerminalRunClaims();
    const pageSize = clampPageSize(options.pageSize);
    const requestedPage = Math.max(1, Math.round(Number(options.page || 1)));
    const search = normalizeOptionalText(options.search).toLowerCase();
    const availability = normalizeOptionalAvailability(options.availability);
    const conditions = [];
    if (search) {
      conditions.push(or(
        like(sql`lower(${grokAccounts.email})`, `%${search}%`),
        like(sql`lower(coalesce(${grokAccounts.note}, ''))`, `%${search}%`),
      ));
    }
    if (availability) {
      conditions.push(eq(grokAccounts.availability, availability));
    }
    const where = conditions.length > 1
      ? and(...conditions)
      : conditions[0];
    const latestCredentialUpdatedAt = sql<string>`max(
      coalesce(${grokLoginCredentials.updatedAt}, ''),
      coalesce(${grokSsoCredentials.updatedAt}, ''),
      coalesce(${grokOAuthCredentials.updatedAt}, '')
    )`;
    const totalRow = this.drizzle.db
      .select({ count: sql<number>`count(*)` })
      .from(grokAccounts)
      .where(where)
      .get();
    const total = Number(totalRow?.count || 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const rows = this.drizzle.db
      .select({
        id: grokAccounts.id,
        email: grokAccounts.email,
        availability: grokAccounts.availability,
        apiAccessStatus: grokAccounts.apiAccessStatus,
        apiAccessMessage: grokAccounts.apiAccessMessage,
        apiAccessTestedAt: grokAccounts.apiAccessTestedAt,
        origin: grokAccounts.origin,
        note: grokAccounts.note,
        password: grokLoginCredentials.password,
        ssoCookie: grokSsoCredentials.ssoCookie,
        oauthAccountId: grokOAuthCredentials.accountId,
        oauthExpiresAt: grokOAuthCredentials.expiresAt,
        latestCredentialUpdatedAt,
        lastUsedAt: grokAccounts.lastUsedAt,
        createdAt: grokAccounts.createdAt,
        updatedAt: grokAccounts.updatedAt,
      })
      .from(grokAccounts)
      .leftJoin(grokLoginCredentials, eq(grokLoginCredentials.accountId, grokAccounts.id))
      .leftJoin(grokSsoCredentials, eq(grokSsoCredentials.accountId, grokAccounts.id))
      .leftJoin(grokOAuthCredentials, eq(grokOAuthCredentials.accountId, grokAccounts.id))
      .where(where)
      .orderBy(desc(latestCredentialUpdatedAt), desc(grokAccounts.updatedAt), desc(grokAccounts.createdAt), desc(grokAccounts.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all();

    return {
      items: rows.map((row) => ({
        id: row.id,
        email: row.email,
        availability: normalizeStoredAvailability(row.availability),
        apiAccessStatus: normalizeStoredApiAccessStatus(row.apiAccessStatus),
        apiAccessMessage: row.apiAccessMessage,
        apiAccessTestedAt: row.apiAccessTestedAt,
        credentialState: resolveCredentialState({
          ssoPresent: Boolean(row.ssoCookie),
          oauthPresent: Boolean(row.oauthAccountId),
          oauthExpiresAt: row.oauthExpiresAt,
        }),
        origin: row.origin,
        note: row.note,
        passwordPresent: Boolean(row.password),
        ssoPresent: Boolean(row.ssoCookie),
        oauthPresent: Boolean(row.oauthAccountId),
        oauthExpiresAt: row.oauthExpiresAt || null,
        lastUsedAt: row.lastUsedAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async importAccounts(inputs: GrokAccountImportInput[], source = "manual-import"): Promise<GrokImportResult> {
    const normalizedInputs = normalizeImportInputs(inputs);
    const counters = this.drizzle.db.transaction((tx) => {
      let imported = 0;
      let updated = 0;
      const now = nowIso();

      for (const input of normalizedInputs.items) {
        const existing = tx
          .select({ id: grokAccounts.id })
          .from(grokAccounts)
          .where(eq(grokAccounts.email, input.email))
          .get();
        const accountId = existing?.id || randomUUID();
        if (existing) {
          tx.update(grokAccounts)
            .set({
              origin: normalizeOptionalText(source) || "manual-import",
              ...(input.note ? { note: input.note } : {}),
              updatedAt: now,
            })
            .where(eq(grokAccounts.id, accountId))
            .run();
          updated += 1;
        } else {
          tx.insert(grokAccounts).values({
            id: accountId,
            email: input.email,
            availability: "available",
            origin: normalizeOptionalText(source) || "manual-import",
            note: input.note || null,
            claimedRunId: null,
            claimedAt: null,
            lastUsedAt: null,
            createdAt: now,
            updatedAt: now,
          }).run();
          imported += 1;
        }

        tx.insert(grokLoginCredentials).values({
          accountId,
          password: input.password,
          createdAt: now,
          updatedAt: now,
        }).onConflictDoUpdate({
          target: grokLoginCredentials.accountId,
          set: {
            password: input.password,
            updatedAt: now,
          },
        }).run();

        if (input.ssoCookie) {
          tx.insert(grokSsoCredentials).values({
            accountId,
            ssoCookie: input.ssoCookie,
            createdAt: now,
            updatedAt: now,
          }).onConflictDoUpdate({
            target: grokSsoCredentials.accountId,
            set: {
              ssoCookie: input.ssoCookie,
              updatedAt: now,
            },
          }).run();
        }
      }
      return { imported, updated };
    });

    return {
      ...counters,
      skipped: normalizedInputs.skipped,
      total: normalizedInputs.items.length + normalizedInputs.skipped,
    };
  }

  async claimNextAccount(runIdInput: string, accountIdInput?: string): Promise<GrokClaimedAccount | null> {
    const runId = requireText(runIdInput, "runId");
    const accountId = normalizeOptionalText(accountIdInput);
    const staleBefore = toIso(Date.now() - CLAIM_STALE_MS);

    return this.drizzle.db.transaction((tx) => {
      tx.update(grokAccounts)
        .set({
          availability: "available",
          claimedRunId: null,
          claimedAt: null,
          updatedAt: nowIso(),
        })
        .where(and(
          eq(grokAccounts.availability, "claimed"),
          sql`exists (
            select 1
            from registration_runs terminal_run
            where terminal_run.id = ${grokAccounts.claimedRunId}
              and terminal_run.status in ('completed', 'failed', 'warning')
          )`,
        ))
        .run();

      tx.update(grokAccounts)
        .set({
          availability: "available",
          claimedRunId: null,
          claimedAt: null,
          updatedAt: nowIso(),
        })
        .where(and(
          eq(grokAccounts.availability, "claimed"),
          sql`${grokAccounts.claimedAt} IS NULL OR ${grokAccounts.claimedAt} < ${staleBefore}`,
        ))
        .run();

      const candidate = tx
        .select({
          id: grokAccounts.id,
          email: grokAccounts.email,
          password: grokLoginCredentials.password,
          ssoCookie: grokSsoCredentials.ssoCookie,
        })
        .from(grokAccounts)
        .innerJoin(grokLoginCredentials, eq(grokLoginCredentials.accountId, grokAccounts.id))
        .leftJoin(grokSsoCredentials, eq(grokSsoCredentials.accountId, grokAccounts.id))
        .leftJoin(grokOAuthCredentials, eq(grokOAuthCredentials.accountId, grokAccounts.id))
        .where(and(
          eq(grokAccounts.availability, "available"),
          or(
            isNull(grokOAuthCredentials.accountId),
            lte(grokOAuthCredentials.expiresAt, nowIso()),
          ),
          ...(accountId ? [eq(grokAccounts.id, accountId)] : []),
        ))
        .orderBy(asc(grokAccounts.createdAt), asc(grokAccounts.id))
        .get();
      if (!candidate) {
        return null;
      }
      const now = nowIso();
      const claimed = tx.update(grokAccounts)
        .set({
          availability: "claimed",
          claimedRunId: runId,
          claimedAt: now,
          updatedAt: now,
        })
        .where(and(
          eq(grokAccounts.id, candidate.id),
          eq(grokAccounts.availability, "available"),
        ))
        .run();
      if (claimed.changes !== 1) {
        return null;
      }
      return {
        id: candidate.id,
        email: candidate.email,
        password: candidate.password,
        ssoCookie: candidate.ssoCookie || "",
      };
    });
  }

  async releaseClaim(accountIdInput: string, runIdInput: string): Promise<boolean> {
    const accountId = requireText(accountIdInput, "accountId");
    const runId = requireText(runIdInput, "runId");
    const result = this.drizzle.db.update(grokAccounts)
      .set({
        availability: "available",
        claimedRunId: null,
        claimedAt: null,
        updatedAt: nowIso(),
      })
      .where(and(
        eq(grokAccounts.id, accountId),
        eq(grokAccounts.availability, "claimed"),
        eq(grokAccounts.claimedRunId, runId),
      ))
      .run();
    return result.changes === 1;
  }

  async disableClaim(accountIdInput: string, runIdInput: string): Promise<boolean> {
    const accountId = requireText(accountIdInput, "accountId");
    const runId = requireText(runIdInput, "runId");
    const result = this.drizzle.db.update(grokAccounts)
      .set({
        availability: "disabled",
        claimedRunId: null,
        claimedAt: null,
        updatedAt: nowIso(),
      })
      .where(and(
        eq(grokAccounts.id, accountId),
        eq(grokAccounts.availability, "claimed"),
        eq(grokAccounts.claimedRunId, runId),
      ))
      .run();
    return result.changes === 1;
  }

  private releaseTerminalRunClaims(): void {
    this.drizzle.db.update(grokAccounts)
      .set({
        availability: "available",
        claimedRunId: null,
        claimedAt: null,
        updatedAt: nowIso(),
      })
      .where(and(
        eq(grokAccounts.availability, "claimed"),
        sql`exists (
          select 1
          from registration_runs terminal_run
          where terminal_run.id = ${grokAccounts.claimedRunId}
            and terminal_run.status in ('completed', 'failed', 'warning')
        )`,
      ))
      .run();
  }

  async updateAvailability(accountIdInput: string, availabilityInput: string): Promise<boolean> {
    const accountId = requireText(accountIdInput, "accountId");
    const availability = normalizeOptionalAvailability(availabilityInput);
    if (!availability || availability === "claimed") {
      throw new Error("Grok 账号可用性只允许 available / disabled");
    }
    const result = this.drizzle.db.update(grokAccounts)
      .set({
        availability,
        claimedRunId: null,
        claimedAt: null,
        updatedAt: nowIso(),
      })
      .where(eq(grokAccounts.id, accountId))
      .run();
    return result.changes === 1;
  }

  async delete(accountIdInput: string): Promise<boolean> {
    const accountId = requireText(accountIdInput, "accountId");
    const result = this.drizzle.db.delete(grokAccounts)
      .where(eq(grokAccounts.id, accountId))
      .run();
    return result.changes === 1;
  }

  async saveOAuthCredential(snapshot: GrokOAuthCredentialSnapshot): Promise<string> {
    validateCredentialSnapshot(snapshot);
    return this.drizzle.db.transaction((tx) => {
      const now = nowIso();
      const existingById = tx
        .select({ id: grokAccounts.id })
        .from(grokAccounts)
        .where(eq(grokAccounts.id, snapshot.accountId))
        .get();
      const existingByEmail = existingById ? null : tx
        .select({ id: grokAccounts.id })
        .from(grokAccounts)
        .where(eq(grokAccounts.email, normalizeEmail(snapshot.email)))
        .get();
      const accountId = existingById?.id || existingByEmail?.id || snapshot.accountId;

      if (existingById || existingByEmail) {
        tx.update(grokAccounts).set({
          availability: "available",
          apiAccessStatus: "unchecked",
          apiAccessMessage: null,
          apiAccessTestedAt: null,
          claimedRunId: null,
          claimedAt: null,
          lastUsedAt: now,
          updatedAt: now,
        }).where(eq(grokAccounts.id, accountId)).run();
      } else {
        tx.insert(grokAccounts).values({
          id: accountId,
          email: normalizeEmail(snapshot.email),
          availability: "available",
          apiAccessStatus: "unchecked",
          apiAccessMessage: null,
          apiAccessTestedAt: null,
          origin: "registration",
          note: null,
          claimedRunId: null,
          claimedAt: null,
          lastUsedAt: now,
          createdAt: now,
          updatedAt: now,
        }).run();
      }

      tx.insert(grokLoginCredentials).values({
        accountId,
        password: snapshot.password,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: grokLoginCredentials.accountId,
        set: { password: snapshot.password, updatedAt: now },
      }).run();

      if (snapshot.ssoCookie) {
        tx.insert(grokSsoCredentials).values({
          accountId,
          ssoCookie: snapshot.ssoCookie,
          createdAt: now,
          updatedAt: now,
        }).onConflictDoUpdate({
          target: grokSsoCredentials.accountId,
          set: { ssoCookie: snapshot.ssoCookie, updatedAt: now },
        }).run();
      }

      tx.insert(grokOAuthCredentials).values({
        accountId,
        runId: snapshot.runId,
        email: normalizeEmail(snapshot.email),
        accessToken: snapshot.accessToken,
        refreshToken: snapshot.refreshToken,
        idToken: snapshot.idToken,
        tokenType: snapshot.tokenType,
        expiresIn: Math.max(0, Math.round(snapshot.expiresIn)),
        expiresAt: snapshot.expiresAt,
        clientId: snapshot.clientId,
        scope: snapshot.scope,
        baseUrl: snapshot.baseUrl,
        headersJson: JSON.stringify(snapshot.headers),
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: grokOAuthCredentials.accountId,
        set: {
          runId: snapshot.runId,
          email: normalizeEmail(snapshot.email),
          accessToken: snapshot.accessToken,
          refreshToken: snapshot.refreshToken,
          idToken: snapshot.idToken,
          tokenType: snapshot.tokenType,
          expiresIn: Math.max(0, Math.round(snapshot.expiresIn)),
          expiresAt: snapshot.expiresAt,
          clientId: snapshot.clientId,
          scope: snapshot.scope,
          baseUrl: snapshot.baseUrl,
          headersJson: JSON.stringify(snapshot.headers),
          updatedAt: now,
        },
      }).run();

      tx.insert(grokAccountRuns).values({
        runId: snapshot.runId,
        accountId,
        flowId: snapshot.flowId,
        status: snapshot.runStatus,
        errorText: snapshot.errorText,
        startedAt: snapshot.startedAt,
        finishedAt: snapshot.finishedAt,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: grokAccountRuns.runId,
        set: {
          accountId,
          flowId: snapshot.flowId,
          status: snapshot.runStatus,
          errorText: snapshot.errorText,
          startedAt: snapshot.startedAt,
          finishedAt: snapshot.finishedAt,
          updatedAt: now,
        },
      }).run();
      return accountId;
    });
  }

  async findOAuthCredentialByRunId(runIdInput: string): Promise<(typeof grokOAuthCredentials.$inferSelect) | null> {
    const runId = requireText(runIdInput, "runId");
    const row = this.drizzle.db
      .select()
      .from(grokOAuthCredentials)
      .where(eq(grokOAuthCredentials.runId, runId))
      .get();
    return row ?? null;
  }

  async updateApiAccessStatus(
    accountIdInput: string,
    result: GrokApiAccessResult,
  ): Promise<boolean> {
    const accountId = requireText(accountIdInput, "accountId");
    const status = normalizeStoredApiAccessStatus(result.status);
    const update = this.drizzle.db.update(grokAccounts)
      .set({
        apiAccessStatus: status,
        apiAccessMessage: normalizeOptionalText(result.message) || null,
        apiAccessTestedAt: nowIso(),
        updatedAt: nowIso(),
      })
      .where(eq(grokAccounts.id, accountId))
      .run();
    return update.changes === 1;
  }

  async findOAuthCredentialByAccountId(accountIdInput: string): Promise<(typeof grokOAuthCredentials.$inferSelect) | null> {
    const accountId = requireText(accountIdInput, "accountId");
    const row = this.drizzle.db
      .select()
      .from(grokOAuthCredentials)
      .where(eq(grokOAuthCredentials.accountId, accountId))
      .get();
    return row ?? null;
  }

  async recordImport(input: {
    origin: string;
    contentSha256: string;
    result: GrokImportResult;
  }): Promise<void> {
    this.drizzle.db.insert(grokAccountImports).values({
      id: randomUUID(),
      origin: normalizeOptionalText(input.origin) || "manual-import",
      contentSha256: requireText(input.contentSha256, "contentSha256"),
      importedCount: input.result.imported,
      updatedCount: input.result.updated,
      skippedCount: input.result.skipped,
      totalCount: input.result.total,
      createdAt: nowIso(),
    }).run();
  }

  async listValidOAuthCredentials(accountIds: string[] = []): Promise<Array<typeof grokOAuthCredentials.$inferSelect>> {
    const normalizedIds = [...new Set(accountIds.map((value) => String(value || "").trim()).filter(Boolean))];
    const where = and(
      ne(grokAccounts.availability, "disabled"),
      gt(grokOAuthCredentials.expiresAt, nowIso()),
      ...(normalizedIds.length > 0 ? [inArray(grokAccounts.id, normalizedIds)] : []),
    );
    const rows = this.drizzle.db
      .select({ credential: grokOAuthCredentials })
      .from(grokOAuthCredentials)
      .innerJoin(grokAccounts, eq(grokAccounts.id, grokOAuthCredentials.accountId))
      .where(where)
      .orderBy(asc(grokAccounts.email))
      .all();
    return rows.map((row) => row.credential);
  }

  async recordDeliveries(input: {
    accountIds: string[];
    target: string;
    status: "completed" | "failed";
    errorText?: string;
  }): Promise<void> {
    const accountIds = [...new Set(input.accountIds.map((value) => String(value || "").trim()).filter(Boolean))];
    if (accountIds.length === 0) {
      return;
    }
    const now = nowIso();
    this.drizzle.db.insert(grokCredentialDeliveries).values(accountIds.map((accountId) => ({
      id: randomUUID(),
      accountId,
      target: normalizeOptionalText(input.target) || "unknown",
      status: input.status,
      errorText: normalizeOptionalText(input.errorText) || null,
      attemptedAt: now,
      deliveredAt: input.status === "completed" ? now : null,
      createdAt: now,
      updatedAt: now,
    }))).run();
  }

}

function normalizeImportInputs(inputs: GrokAccountImportInput[]): { items: GrokAccountImportInput[]; skipped: number } {
  const byEmail = new Map<string, GrokAccountImportInput>();
  let skipped = 0;
  for (const input of Array.isArray(inputs) ? inputs : []) {
    const email = normalizeEmail(input?.email);
    const password = String(input?.password || "");
    if (!isEmail(email) || !password) {
      skipped += 1;
      continue;
    }
    byEmail.set(email, {
      email,
      password,
      ssoCookie: normalizeOptionalText(input?.ssoCookie),
      note: normalizeOptionalText(input?.note),
    });
  }
  return { items: [...byEmail.values()], skipped };
}

function validateCredentialSnapshot(snapshot: GrokOAuthCredentialSnapshot): void {
  requireText(snapshot.accountId, "accountId");
  requireText(snapshot.runId, "runId");
  if (!isEmail(snapshot.email)) {
    throw new Error("Grok OAuth email 无效");
  }
  requireText(snapshot.password, "password");
  requireText(snapshot.accessToken, "accessToken");
  requireText(snapshot.refreshToken, "refreshToken");
  requireText(snapshot.expiresAt, "expiresAt");
  requireText(snapshot.clientId, "clientId");
  requireText(snapshot.scope, "scope");
  requireText(snapshot.baseUrl, "baseUrl");
}

function clampPageSize(value: unknown): number {
  const parsed = Math.round(Number(value || DEFAULT_PAGE_SIZE));
  return Math.max(1, Math.min(Number.isFinite(parsed) ? parsed : DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE));
}

function normalizeEmail(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}

function isEmail(value: unknown): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
}

function normalizeOptionalText(value: unknown): string {
  return String(value || "").trim();
}

function requireText(value: unknown, field: string): string {
  const normalized = normalizeOptionalText(value);
  if (!normalized) {
    throw new Error(`Grok ${field} 不能为空`);
  }
  return normalized;
}

function normalizeOptionalAvailability(value: unknown): GrokAccountAvailability | "" {
  const availability = normalizeOptionalText(value).toLowerCase();
  return ["available", "claimed", "disabled"].includes(availability)
    ? availability as GrokAccountAvailability
    : "";
}

function normalizeStoredAvailability(value: unknown): GrokAccountAvailability {
  return normalizeOptionalAvailability(value) || "available";
}

function normalizeStoredApiAccessStatus(value: unknown): GrokApiAccessStatus {
  const status = normalizeOptionalText(value).toLowerCase();
  return ["unchecked", "normal", "no-permission", "test-failed"].includes(status)
    ? status as GrokApiAccessStatus
    : "unchecked";
}

function resolveCredentialState(input: {
  ssoPresent: boolean;
  oauthPresent: boolean;
  oauthExpiresAt: string | null;
}): "login-only" | "sso-ready" | "oauth-valid" | "oauth-expiring" | "oauth-expired" {
  if (!input.oauthPresent || !input.oauthExpiresAt) {
    return input.ssoPresent ? "sso-ready" : "login-only";
  }
  const expiresAt = Date.parse(input.oauthExpiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return "oauth-expired";
  }
  return expiresAt - Date.now() <= 24 * 60 * 60 * 1000
    ? "oauth-expiring"
    : "oauth-valid";
}
