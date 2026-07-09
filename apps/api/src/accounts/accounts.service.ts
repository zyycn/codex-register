import { Injectable } from "@nestjs/common";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { loadConfigFromEnv } from "../common/automation-config";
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
  accessToken: string | null;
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

type Sub2ApiExportAccount = {
  name: string;
  platform: "openai";
  type: "oauth";
  credentials: {
    access_token: string;
    chatgpt_account_id: string;
    chatgpt_user_id: string;
    client_id: string;
    email: string;
    expires_at: number;
    id_token: string;
    organization_id: string;
    plan_type: string;
    refresh_token: string;
    session_token: string;
  };
  extra: Record<string, unknown>;
  concurrency: number;
  priority: number;
  rate_multiplier: number;
  auto_pause_on_expired: true;
};

export type Sub2ApiImportPayload = {
  exported_at: string;
  proxies: unknown[];
  accounts: Sub2ApiExportAccount[];
  sourceFormat: "sub2api";
};

type JwtPayload = Record<string, unknown> & {
  exp?: unknown;
  iat?: unknown;
  email?: unknown;
  client_id?: unknown;
  "https://api.openai.com/auth"?: Record<string, unknown> | unknown;
  "https://api.openai.com/profile"?: Record<string, unknown> | unknown;
};

const DEFAULT_EXPORT_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const DEFAULT_PLAN_TYPE = "free";
const DEFAULT_CONCURRENCY = 10;
const DEFAULT_PRIORITY = 1;
const DEFAULT_RATE_MULTIPLIER = 1;
const DEFAULT_PRIVACY_MODE = "training_off";
const COMPAT_ID_TOKEN_SIGNATURE = "local_compat_signature";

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
    const openAiTokenRunIds = rows
      .filter(isOpenAiTokenAccount)
      .map((item) => item.runId)
      .filter(Boolean);
    const tokenRows = openAiTokenRunIds.length
      ? await this.drizzle.db
        .select({
          runId: tokens.runId,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
        })
        .from(tokens)
        .where(inArray(tokens.runId, openAiTokenRunIds))
      : [];
    const accessTokenByRunId = new Map<string, string>();
    const refreshTokenByRunId = new Map<string, string>();
    for (const row of tokenRows) {
      if (!accessTokenByRunId.has(row.runId)) {
        accessTokenByRunId.set(row.runId, row.accessToken);
      }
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
        const isOpenAiSession = isOpenAiSessionAccount(account);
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
          accessToken: isOpenAiSession ? accessTokenByRunId.get(account.runId) || null : null,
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
      return {
        exported_at: nowIso(),
        proxies: [],
        accounts: [],
        sourceFormat: "sub2api",
      };
    }

    const config = loadConfigFromEnv();
    const clientId = String(config.oauth.clientId || DEFAULT_EXPORT_CLIENT_ID).trim() || DEFAULT_EXPORT_CLIENT_ID;
    const rows = await this.drizzle.db
      .select({
        id: accounts.id,
        email: accounts.email,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        idToken: tokens.idToken,
        accountId: tokens.accountId,
        source: accounts.source,
        credentialType: accounts.credentialType,
      })
      .from(accounts)
      .innerJoin(tokens, eq(tokens.runId, accounts.runId))
      .where(and(
        inArray(accounts.id, selectedIds),
        eq(accounts.status, "completed"),
        inArray(accounts.source, ["openai-codex", "openai-chatgpt"]),
        inArray(accounts.credentialType, ["oauth_refresh_token", "session_access_token"]),
      ));
    const rowById = new Map(rows.map((row) => [row.id, row]));

    return {
      exported_at: nowIso(),
      proxies: [],
      accounts: selectedIds
        .map((id) => rowById.get(id))
        .filter((row): row is NonNullable<typeof row> => Boolean(row))
        .map((row) => buildSub2ExportAccount(row, clientId)),
      sourceFormat: "sub2api",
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

function isOpenAiSessionAccount(account: Pick<AccountRow, "source" | "credentialType">): boolean {
  return account.source === "openai-chatgpt" && account.credentialType === "session_access_token";
}

function isOpenAiTokenAccount(account: Pick<AccountRow, "source" | "credentialType">): boolean {
  return isOpenAiOAuthAccount(account) || isOpenAiSessionAccount(account);
}

function buildSub2ExportAccount(
  row: {
    email: string;
    accessToken: string;
    refreshToken: string;
    idToken: string;
    accountId: string;
    source: string;
    credentialType: string;
  },
  clientId: string,
): Sub2ApiExportAccount {
  const accessPayload = decodeJwtPayload(row.accessToken);
  const auth = readObject(accessPayload["https://api.openai.com/auth"]) ?? {};
  const profile = readObject(accessPayload["https://api.openai.com/profile"]) ?? {};
  const planType = String(auth.chatgpt_plan_type ?? DEFAULT_PLAN_TYPE).trim() || DEFAULT_PLAN_TYPE;
  const chatgptAccountId = String(auth.chatgpt_account_id ?? row.accountId ?? "").trim();
  const chatgptUserId = String(auth.chatgpt_user_id ?? auth.chatgpt_userid ?? auth.user_id ?? "").trim();
  const expiresAt = normalizeUnixSeconds(accessPayload.exp);
  const email = String(profile.email ?? accessPayload.email ?? row.email ?? "").trim() || row.email;
  const organizationId = extractOrganizationId(auth);
  const isSessionAccount = row.credentialType === "session_access_token";
  const idToken = String(row.idToken || "").trim() || buildCompatIdToken({
    accessPayload,
    clientId,
    email,
    accountId: chatgptAccountId,
    userId: chatgptUserId,
    organizationId,
    planType,
  });

  return {
    name: row.email,
    platform: "openai",
    type: "oauth",
    credentials: {
      access_token: row.accessToken,
      chatgpt_account_id: chatgptAccountId,
      chatgpt_user_id: chatgptUserId,
      client_id: clientId,
      email,
      expires_at: expiresAt,
      id_token: idToken,
      organization_id: organizationId,
      plan_type: planType,
      refresh_token: isSessionAccount ? "" : String(row.refreshToken || ""),
      session_token: isSessionAccount ? String(row.refreshToken || "") : "",
    },
    extra: buildExportExtra({
      email,
      source: row.source,
    }),
    concurrency: DEFAULT_CONCURRENCY,
    priority: DEFAULT_PRIORITY,
    rate_multiplier: DEFAULT_RATE_MULTIPLIER,
    auto_pause_on_expired: true,
  };
}

function buildExportExtra(params: {
  email: string;
  source: string;
}): Record<string, unknown> {
  const sessionSource = params.source === "openai-chatgpt" ? "chatgpt_web_session" : "openai_oauth";
  return {
    email: params.email,
    auth_provider: "openai",
    source: sessionSource,
    openai_oauth_responses_websockets_v2_enabled: false,
    openai_oauth_responses_websockets_v2_mode: "off",
    privacy_mode: DEFAULT_PRIVACY_MODE,
  };
}

function buildCompatIdToken(params: {
  accessPayload: JwtPayload;
  clientId: string;
  email: string;
  accountId: string;
  userId: string;
  organizationId: string;
  planType: string;
}): string {
  const payload = {
    aud: [params.clientId],
    email: params.email,
    exp: normalizeUnixSeconds(params.accessPayload.exp),
    iat: normalizeUnixSeconds(params.accessPayload.iat),
    iss: "https://auth.openai.com",
    "https://api.openai.com/auth": {
      account_id: params.accountId,
      chatgpt_account_id: params.accountId,
      chatgpt_user_id: params.userId,
      user_id: params.userId,
      organization_id: params.organizationId,
      project_id: "",
      chatgpt_plan_type: params.planType,
    },
    sub: params.userId,
  };

  return [
    base64UrlEncodeJson({ alg: "RS256", typ: "JWT", kid: "compat" }),
    base64UrlEncodeJson(payload),
    base64UrlEncodeString(COMPAT_ID_TOKEN_SIGNATURE),
  ].join(".");
}

function decodeJwtPayload(token: string): JwtPayload {
  const parts = String(token || "").split(".");
  if (parts.length < 2) {
    return {};
  }
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(normalized, "base64").toString("utf8");
    const payload = JSON.parse(json);
    return readObject(payload) ?? {};
  } catch {
    return {};
  }
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function normalizeUnixSeconds(value: unknown): number {
  const parsed = Math.round(Number(value || 0));
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function extractOrganizationId(auth: Record<string, unknown>): string {
  const direct = String(auth.organization_id ?? "").trim();
  if (direct) {
    return direct;
  }
  const organizations = Array.isArray(auth.organizations) ? auth.organizations : [];
  for (const item of organizations) {
    const object = readObject(item);
    const value = String(object?.id ?? object?.organization_id ?? "").trim();
    if (value) {
      return value;
    }
  }
  return "";
}

function base64UrlEncodeJson(value: unknown): string {
  return base64UrlEncodeString(JSON.stringify(value));
}

function base64UrlEncodeString(value: string): string {
  return Buffer
    .from(String(value || ""), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}
