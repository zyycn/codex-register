import { Injectable } from "@nestjs/common";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { nowIso } from "../common/datetime";
import { DrizzleService } from "../database/drizzle.service";
import { accounts, smsActivationBindings, tokens } from "../database/schema";

type AccountRow = typeof accounts.$inferSelect;
type TokenRow = typeof tokens.$inferSelect;

type AccountListItem = {
  id: string;
  email: string;
  password: string;
  status: string;
  updatedAt: string;
  source: string;
  credentialType: string;
  credentialPresent: boolean;
  phoneNumber: string | null;
  refreshToken: string | null;
  sub2apiStatus: string | null;
  sub2apiMessage: string | null;
  sub2apiUpdatedAt: string | null;
};

export type AccountListPage = {
  items: AccountListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

type Sub2ApiImportAccount = {
  token: string;
  refreshToken: string;
  label: string;
};

export type Sub2ApiImportPayload = {
  accounts: Sub2ApiImportAccount[];
};

@Injectable()
export class AccountsService {
  constructor(private readonly drizzle: DrizzleService) {}

  async findById(id: string): Promise<AccountRow | null> {
    const [account] = await this.drizzle.db.select().from(accounts).where(eq(accounts.id, id)).limit(1);
    return account ?? null;
  }

  async list(options: { page?: number; pageSize?: number; search?: string } = {}): Promise<AccountListPage> {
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

    const totalResult = await this.drizzle.db
      .select({ count: sql<number>`count(*)` })
      .from(accounts)
      .where(filterClause);
    const total = Number(totalResult[0]?.count || 0);

    const rows = await this.drizzle.db
      .select()
      .from(accounts)
      .where(filterClause)
      .orderBy(desc(accounts.createdAt), desc(accounts.id))
      .limit(pageSize)
      .offset(offset);
    const runIds = rows.map((item) => item.runId).filter(Boolean);
    const openAiOauthRunIds = rows
      .filter(isOpenAiOAuthAccount)
      .map((item) => item.runId)
      .filter(Boolean);
    const tokenRows = openAiOauthRunIds.length
      ? await this.drizzle.db
        .select({
          runId: tokens.runId,
          refreshToken: tokens.refreshToken,
        })
        .from(tokens)
        .where(inArray(tokens.runId, openAiOauthRunIds))
      : [];
    const refreshTokenByRunId = new Map<string, string>();
    for (const row of tokenRows) {
      if (!refreshTokenByRunId.has(row.runId)) {
        refreshTokenByRunId.set(row.runId, row.refreshToken);
      }
    }
    const smsBindingRows = runIds.length
      ? await this.drizzle.db
        .select({
          runId: smsActivationBindings.runId,
          phoneNumber: smsActivationBindings.phoneNumber,
        })
        .from(smsActivationBindings)
        .where(inArray(smsActivationBindings.runId, runIds))
      : [];
    const phoneNumberByRunId = new Map<string, string>();
    for (const row of smsBindingRows) {
      if (!phoneNumberByRunId.has(row.runId)) {
        phoneNumberByRunId.set(row.runId, row.phoneNumber);
      }
    }

    return {
      items: rows.map((account) => {
        const isOpenAiOauth = isOpenAiOAuthAccount(account);
        return {
          id: account.id,
          email: account.email,
          password: account.password,
          status: account.status,
          updatedAt: account.updatedAt,
          source: account.source,
          credentialType: account.credentialType,
          credentialPresent: Boolean(account.credentialPresent),
          phoneNumber: phoneNumberByRunId.get(account.runId) || null,
          refreshToken: isOpenAiOauth ? refreshTokenByRunId.get(account.runId) || null : null,
          sub2apiStatus: account.sub2apiStatus,
          sub2apiMessage: account.sub2apiMessage,
          sub2apiUpdatedAt: account.sub2apiUpdatedAt,
        };
      }),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async findTokenByRunId(runId: string): Promise<TokenRow | null> {
    const [token] = await this.drizzle.db.select().from(tokens).where(eq(tokens.runId, runId)).limit(1);
    return token ?? null;
  }

  async exportSub2ApiAccounts(accountIds: string[]): Promise<Sub2ApiImportPayload> {
    const selectedIds = dedupeAccountIds(accountIds);
    if (selectedIds.length === 0) {
      return { accounts: [] };
    }

    const rows = await this.drizzle.db
      .select({
        id: accounts.id,
        email: accounts.email,
        token: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      })
      .from(accounts)
      .innerJoin(tokens, eq(tokens.runId, accounts.runId))
      .where(and(
        inArray(accounts.id, selectedIds),
        eq(accounts.status, "completed"),
        eq(accounts.source, "openai-codex"),
        eq(accounts.credentialType, "oauth_refresh_token"),
      ));
    const rowById = new Map(rows.map((row) => [row.id, row]));

    return {
      accounts: selectedIds
        .map((id) => rowById.get(id))
        .filter((row): row is NonNullable<typeof row> => Boolean(row))
        .map((row) => ({
          token: row.token,
          refreshToken: row.refreshToken,
          label: row.email,
        })),
    };
  }

  async updateSub2ApiStatus(
    id: string,
    params: { status: string; message: string },
  ): Promise<void> {
    const account = await this.findById(id);
    if (!account) {
      return;
    }
    await this.writeSub2ApiStatus(id, params);
  }

  async writeSub2ApiStatus(
    id: string,
    params: { status: string; message: string; updatedAt?: string },
  ): Promise<void> {
    const updatedAt = params.updatedAt || nowIso();
    await this.drizzle.db
      .update(accounts)
      .set({
        sub2apiStatus: params.status,
        sub2apiMessage: params.message,
        sub2apiUpdatedAt: updatedAt,
        updatedAt,
      })
      .where(eq(accounts.id, id));
  }
}

function dedupeAccountIds(accountIds: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of accountIds) {
    const value = String(id || "").trim();
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    result.push(value);
  }
  return result;
}

function isOpenAiOAuthAccount(account: Pick<AccountRow, "source" | "credentialType">): boolean {
  return account.source === "openai-codex" && account.credentialType === "oauth_refresh_token";
}
