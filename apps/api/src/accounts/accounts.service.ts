import { randomUUID } from "crypto";
import { Injectable } from "@nestjs/common";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { nowIso } from "../common/datetime";
import { DrizzleService } from "../database/drizzle.service";
import { accounts, runSyncRecords, tokens } from "../database/schema";

type AccountListOptions = {
  page?: number;
  pageSize?: number;
  search?: string;
};

@Injectable()
export class AccountsService {
  constructor(private readonly drizzle: DrizzleService) {}

  async findById(id: string): Promise<any | null> {
    const [account] = await this.drizzle.db.select().from(accounts).where(eq(accounts.id, id)).limit(1);
    return account ?? null;
  }

  async list(options: AccountListOptions = {}): Promise<{
    items: any[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const pageSize = Number.isFinite(options.pageSize)
      ? Math.max(1, Math.min(Math.round(options.pageSize || 0), 100))
      : 20;
    const page = Number.isFinite(options.page)
      ? Math.max(1, Math.round(options.page || 0))
      : 1;
    const search = String(options.search || "").trim().toLowerCase();
    const offset = (page - 1) * pageSize;
    const searchClause = search ? sql`lower(${accounts.email}) like ${`%${search}%`}` : undefined;
    const completedClause = eq(accounts.status, "completed");
    const filterClause = searchClause ? and(completedClause, searchClause) : completedClause;

    const countQuery = this.drizzle.db.select({ count: sql<number>`count(*)` }).from(accounts);
    const totalResult = await countQuery.where(filterClause);
    const total = Number(totalResult[0]?.count || 0);

    const query = this.drizzle.db.select().from(accounts);
    const rows = await query
      .where(filterClause)
      .orderBy(desc(accounts.createdAt), desc(accounts.id))
      .limit(pageSize)
      .offset(offset);
    const accountIds = rows.map((item) => item.id).filter(Boolean);
    const runIds = rows.map((item) => item.runId).filter(Boolean);
    const syncRows = accountIds.length
      ? await this.drizzle.db
        .select()
        .from(runSyncRecords)
        .where(inArray(runSyncRecords.accountId, accountIds))
      : [];
    const syncByAccountId = new Map<string, any>();
    for (const row of syncRows) {
      const existing = syncByAccountId.get(row.accountId);
      if (!existing || String(row.updatedAt || "") > String(existing.updatedAt || "")) {
        syncByAccountId.set(row.accountId, row);
      }
    }
    const tokenRows = runIds.length
      ? await this.drizzle.db
        .select({
          runId: tokens.runId,
          refreshToken: tokens.refreshToken,
        })
        .from(tokens)
        .where(inArray(tokens.runId, runIds))
      : [];
    const refreshTokenByRunId = new Map<string, string>();
    for (const row of tokenRows) {
      if (!refreshTokenByRunId.has(row.runId)) {
        refreshTokenByRunId.set(row.runId, row.refreshToken);
      }
    }

    return {
      items: rows.map((account) => {
        const sync = syncByAccountId.get(account.id);
        return {
          id: account.id,
          email: account.email,
          password: account.password,
          status: account.status,
          updatedAt: account.updatedAt,
          refreshToken: refreshTokenByRunId.get(account.runId) || null,
          sub2apiStatus: sync?.provider === "sub2api" ? sync.status : null,
          sub2apiMessage: sync?.provider === "sub2api" ? sync.message : null,
          sub2apiUpdatedAt: sync?.provider === "sub2api" ? sync.updatedAt : null,
        };
      }),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async findTokenByRunId(runId: string): Promise<any | null> {
    const [token] = await this.drizzle.db.select().from(tokens).where(eq(tokens.runId, runId)).limit(1);
    return token ?? null;
  }

  async upsertSyncRecord(
    params: {
      accountId: string;
      runId: string;
      provider: string;
      status: string;
      message: string;
    },
  ): Promise<void> {
    const now = nowIso();
    await this.drizzle.db
      .insert(runSyncRecords)
      .values({
        id: randomUUID(),
        runId: params.runId,
        accountId: params.accountId,
        provider: params.provider,
        status: params.status,
        message: params.message,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [runSyncRecords.accountId, runSyncRecords.provider],
        set: {
          runId: params.runId,
          status: params.status,
          message: params.message,
          updatedAt: now,
        },
      });
  }

  async updateSub2ApiStatus(
    id: string,
    params: { status: string; message: string },
  ): Promise<void> {
    const account = await this.findById(id);
    if (!account) {
      return;
    }
    await this.upsertSyncRecord({
      accountId: id,
      runId: account.runId,
      provider: "sub2api",
      status: params.status,
      message: params.message,
    });
  }
}
