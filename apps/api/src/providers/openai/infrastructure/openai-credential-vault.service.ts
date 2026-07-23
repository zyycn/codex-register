import { Injectable } from "@nestjs/common";
import { desc, eq, or, sql } from "drizzle-orm";

import type { SourceCredentialSnapshot } from "../../../registration/automation/automation.types";
import type { ProviderCredentialVault } from "../../../registration/providers/provider-plugin";
import { DrizzleService } from "../../../platform/persistence/sqlite/drizzle.service";
import {
  accounts,
  openAiAgentIdentities,
  tokens,
} from "../../../platform/persistence/sqlite/schema";

export type OpenAiDeliveryListItem = {
  runId: string;
  accountId: string;
  email: string;
  credentialType: "oauth_refresh_token" | "agent_identity";
  status: string;
  sub2apiStatus: string | null;
  credentialPresent: boolean;
  taskIdPresent: boolean;
  sessionExpiresAt: string | null;
  createdAt: string;
};

export type OpenAiDeliveryListPage = {
  items: OpenAiDeliveryListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type OpenAiDeliveryDetail = {
  runId: string;
  credentialType: "oauth_refresh_token" | "agent_identity";
  account: {
    id: string;
    email: string;
    password: string;
    name: string;
    birthdate: string;
    finalUrl: string;
    source: string;
    sourceAccountId: string | null;
    status: string;
    sub2apiStatus: string | null;
    sub2apiMessage: string | null;
    createdAt: string;
    updatedAt: string;
  };
  credential: Record<string, unknown>;
  rawJson: string;
};

@Injectable()
export class OpenAiCredentialVaultService implements ProviderCredentialVault {
  constructor(private readonly drizzle: DrizzleService) {}

  async save(snapshot: SourceCredentialSnapshot): Promise<{ sourceAccountId: string }> {
    if (snapshot.source !== "openai" || !["oauth", "session", "agent-identity"].includes(snapshot.kind)) {
      throw new Error(`OpenAI 凭据类型无效: ${snapshot.kind}`);
    }

    if (snapshot.kind === "agent-identity") {
      return this.saveAgentIdentity(snapshot);
    }

    const payload = snapshot.payload;
    const accountId = String(payload.accountId || snapshot.sourceAccountId || "").trim();
    const createdAt = String(payload.createdAt || "").trim() || new Date().toISOString();
    const values = {
      id: snapshot.runId,
      runId: snapshot.runId,
      email: snapshot.email,
      accessToken: String(payload.accessToken || ""),
      refreshToken: String(payload.refreshToken || ""),
      idToken: String(payload.idToken || ""),
      expiresIn: normalizeNonNegativeInteger(payload.expiresIn),
      accountId,
      createdAt,
    };

    this.drizzle.db
      .insert(tokens)
      .values(values)
      .onConflictDoUpdate({
        target: tokens.id,
        set: values,
      })
      .run();

    return {
      sourceAccountId: accountId || snapshot.sourceAccountId,
    };
  }

  async listDeliveries(options: {
    page?: number;
    pageSize?: number;
    search?: string;
  } = {}): Promise<OpenAiDeliveryListPage> {
    const pageSize = Math.max(1, Math.min(Math.round(Number(options.pageSize || 20)), 100));
    const requestedPage = Math.max(1, Math.round(Number(options.page || 1)));
    const search = String(options.search || "").trim().toLowerCase();
    const searchClause = search
      ? or(
          sql`lower(${accounts.runId}) like ${`%${search}%`}`,
          sql`lower(${accounts.email}) like ${`%${search}%`}`,
          sql`lower(coalesce(${accounts.sourceAccountId}, '')) like ${`%${search}%`}`,
        )
      : undefined;
    const totalRow = this.drizzle.db
      .select({ count: sql<number>`count(*)` })
      .from(accounts)
      .where(searchClause)
      .get();
    const total = Number(totalRow?.count || 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const rows = this.drizzle.db
      .select({
        runId: accounts.runId,
        sourceAccountId: accounts.sourceAccountId,
        email: accounts.email,
        credentialType: accounts.credentialType,
        status: accounts.status,
        sub2apiStatus: accounts.sub2apiStatus,
        credentialPresent: accounts.credentialPresent,
        accountCreatedAt: accounts.createdAt,
        oauthAccountId: tokens.accountId,
        oauthCreatedAt: tokens.createdAt,
        agentAccountId: openAiAgentIdentities.accountId,
        agentTaskId: openAiAgentIdentities.taskId,
        agentSessionExpiresAt: openAiAgentIdentities.sessionExpiresAt,
        agentCreatedAt: openAiAgentIdentities.createdAt,
      })
      .from(accounts)
      .leftJoin(tokens, eq(tokens.runId, accounts.runId))
      .leftJoin(openAiAgentIdentities, eq(openAiAgentIdentities.runId, accounts.runId))
      .where(searchClause)
      .orderBy(desc(accounts.createdAt), desc(accounts.runId))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all();

    return {
      items: rows.map((row) => {
        const credentialType = normalizeOpenAiCredentialType(row.credentialType);
        return {
          runId: row.runId,
          accountId: String(row.agentAccountId || row.oauthAccountId || row.sourceAccountId || ""),
          email: row.email,
          credentialType,
          status: row.status,
          sub2apiStatus: row.sub2apiStatus,
          credentialPresent: Boolean(row.credentialPresent),
          taskIdPresent: Boolean(row.agentTaskId),
          sessionExpiresAt: row.agentSessionExpiresAt,
          createdAt: String(row.agentCreatedAt || row.oauthCreatedAt || row.accountCreatedAt),
        };
      }),
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async getDelivery(runIdInput: string): Promise<OpenAiDeliveryDetail | null> {
    const runId = String(runIdInput || "").trim();
    if (!runId) {
      return null;
    }
    const row = this.drizzle.db
      .select({
        account: accounts,
        oauth: tokens,
        agentIdentity: openAiAgentIdentities,
      })
      .from(accounts)
      .leftJoin(tokens, eq(tokens.runId, accounts.runId))
      .leftJoin(openAiAgentIdentities, eq(openAiAgentIdentities.runId, accounts.runId))
      .where(eq(accounts.runId, runId))
      .get();
    if (!row?.account) {
      return null;
    }

    const credentialType = normalizeOpenAiCredentialType(row.account.credentialType);
    const credential = credentialType === "agent_identity"
      ? parseAgentIdentityAuthJson(row.agentIdentity?.authJson)
      : buildOAuthDelivery(row.oauth);
    const rawJson = credentialType === "agent_identity" && row.agentIdentity?.authJson
      ? row.agentIdentity.authJson
      : `${JSON.stringify(credential, null, 2)}\n`;

    return {
      runId,
      credentialType,
      account: {
        id: row.account.id,
        email: row.account.email,
        password: row.account.password,
        name: row.account.name,
        birthdate: row.account.birthdate,
        finalUrl: row.account.finalUrl,
        source: row.account.source,
        sourceAccountId: row.account.sourceAccountId,
        status: row.account.status,
        sub2apiStatus: row.account.sub2apiStatus,
        sub2apiMessage: row.account.sub2apiMessage,
        createdAt: row.account.createdAt,
        updatedAt: row.account.updatedAt,
      },
      credential,
      rawJson,
    };
  }

  private saveAgentIdentity(snapshot: SourceCredentialSnapshot): { sourceAccountId: string } {
    const payload = snapshot.payload;
    const accountId = String(payload.accountId || snapshot.sourceAccountId || "").trim();
    const agentRuntimeId = String(payload.agentRuntimeId || "").trim();
    const agentPrivateKey = String(payload.agentPrivateKey || "").trim();
    const chatgptUserId = String(payload.chatgptUserId || "").trim();
    if (!accountId || !agentRuntimeId || !agentPrivateKey || !chatgptUserId) {
      throw new Error("OpenAI Agent Identity 凭据字段不完整");
    }

    const now = new Date().toISOString();
    const createdAt = String(payload.createdAt || "").trim() || now;
    const email = String(payload.email || snapshot.email || "").trim();
    const planType = String(payload.planType || "unknown").trim() || "unknown";
    const chatgptAccountIsFedramp = Boolean(payload.chatgptAccountIsFedramp);
    const taskId = String(payload.taskId || "").trim() || null;
    const values = {
      id: snapshot.runId,
      runId: snapshot.runId,
      accountId,
      chatgptUserId,
      email,
      planType,
      chatgptAccountIsFedramp,
      agentRuntimeId,
      agentPrivateKey,
      taskId,
      authJson: serializeAgentIdentityAuthJson({
        agentRuntimeId,
        agentPrivateKey,
        accountId,
        chatgptUserId,
        email,
        planType,
        chatgptAccountIsFedramp,
        taskId,
      }),
      sessionExpiresAt: String(payload.sessionExpiresAt || "").trim() || null,
      createdAt,
      updatedAt: now,
    };

    this.drizzle.db
      .insert(openAiAgentIdentities)
      .values(values)
      .onConflictDoUpdate({
        target: openAiAgentIdentities.id,
        set: values,
      })
      .run();

    return { sourceAccountId: accountId };
  }
}

function serializeAgentIdentityAuthJson(input: {
  agentRuntimeId: string;
  agentPrivateKey: string;
  accountId: string;
  chatgptUserId: string;
  email: string;
  planType: string;
  chatgptAccountIsFedramp: boolean;
  taskId: string | null;
}): string {
  const agentIdentity: Record<string, unknown> = {
    agent_runtime_id: input.agentRuntimeId,
    agent_private_key: input.agentPrivateKey,
    account_id: input.accountId,
    chatgpt_user_id: input.chatgptUserId,
    email: input.email,
    plan_type: input.planType,
    chatgpt_account_is_fedramp: input.chatgptAccountIsFedramp,
  };
  if (input.taskId) {
    agentIdentity.task_id = input.taskId;
  }
  return `${JSON.stringify({
    auth_mode: "agentIdentity",
    agent_identity: agentIdentity,
  }, null, 2)}\n`;
}

function normalizeNonNegativeInteger(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
}

function normalizeOpenAiCredentialType(value: unknown): "oauth_refresh_token" | "agent_identity" {
  return String(value || "").trim() === "agent_identity" ? "agent_identity" : "oauth_refresh_token";
}

function parseAgentIdentityAuthJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function buildOAuthDelivery(row: typeof tokens.$inferSelect | null): Record<string, unknown> {
  if (!row) {
    return {};
  }
  return {
    auth_mode: "oauth",
    oauth: {
      access_token: row.accessToken,
      refresh_token: row.refreshToken,
      id_token: row.idToken,
      expires_in: row.expiresIn,
      account_id: row.accountId,
      email: row.email,
      created_at: row.createdAt,
    },
  };
}
