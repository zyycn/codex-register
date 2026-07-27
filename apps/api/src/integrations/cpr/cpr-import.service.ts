import { Injectable } from "@nestjs/common";

const DEFAULT_IMPORT_ATTEMPTS = 3;
const DEFAULT_TIMEOUT_MS = 30000;

export type CprImportConfig = {
  enabled: boolean;
  apiUrl: string;
  adminKey: string;
};

export type CprOpenAiOAuthSnapshot = {
  accessToken: string;
  refreshToken: string;
  idToken: string;
  accountId: string;
  email: string;
};

export type CprOpenAiAgentIdentitySnapshot = {
  agentRuntimeId: string;
  agentPrivateKey: string;
  accountId: string;
  chatgptUserId: string;
  email: string;
  planType: string;
  chatgptAccountIsFedramp: boolean;
  taskId: string;
};

export type CprImportResult = {
  attempted: boolean;
  ok: boolean;
  message: string;
  syncStatus?: "uploaded" | "failed";
  statusCode?: number;
  imported?: number;
  accountIds?: string[];
  provider?: "xai" | "openai";
  credentialKind?: "oauth" | "agent-identity";
};

type CprProvider = "xai" | "openai";
type CprCredentialKind = "oauth" | "agent-identity";

@Injectable()
export class CprImportService {
  resolveConfig(raw: Record<string, unknown> | null | undefined): CprImportConfig {
    const source = raw ?? {};
    return {
      enabled: Boolean(source.cprImportEnabled ?? false),
      apiUrl: String(source.cprImportApiUrl ?? "").trim(),
      adminKey: String(source.cprImportAdminKey ?? "").trim(),
    };
  }

  importXaiOAuth(params: {
    document: Record<string, unknown>;
    config: CprImportConfig;
    force?: boolean;
  }): Promise<CprImportResult> {
    return this.importDocument({
      provider: "xai",
      credentialKind: "oauth",
      document: params.document,
      config: params.config,
      force: params.force,
    });
  }

  importOpenAiOAuth(params: {
    credential: CprOpenAiOAuthSnapshot;
    config: CprImportConfig;
    force?: boolean;
  }): Promise<CprImportResult> {
    return this.importDocument({
      provider: "openai",
      credentialKind: "oauth",
      document: buildOpenAiOAuthDocument(params.credential),
      config: params.config,
      force: params.force,
    });
  }

  importOpenAiAgentIdentity(params: {
    credential: CprOpenAiAgentIdentitySnapshot;
    config: CprImportConfig;
    force?: boolean;
  }): Promise<CprImportResult> {
    return this.importDocument({
      provider: "openai",
      credentialKind: "agent-identity",
      document: buildOpenAiAgentIdentityDocument(params.credential),
      config: params.config,
      force: params.force,
    });
  }

  private async importDocument(params: {
    provider: CprProvider;
    credentialKind: CprCredentialKind;
    document: Record<string, unknown>;
    config: CprImportConfig;
    force?: boolean;
  }): Promise<CprImportResult> {
    const { config } = params;
    if (!params.force && !config.enabled) {
      return { attempted: false, ok: false, message: "CPR 同步未启用" };
    }
    if (!config.apiUrl) {
      return failedResult(params, "CPR API URL 未配置");
    }
    if (!config.adminKey) {
      return failedResult(params, "CPR Admin Key 未配置");
    }

    const baseUrl = resolveCprBaseUrl(config.apiUrl);
    const headers = cprHeaders(config.adminKey, baseUrl);
    for (let attempt = 1; attempt <= DEFAULT_IMPORT_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchWithTimeout(`${baseUrl}/api/admin/accounts/import`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            provider: params.provider,
            data: params.document,
          }),
        });

        if (response.status === 409 && attempt < DEFAULT_IMPORT_ATTEMPTS) {
          continue;
        }
        if (!response.ok) {
          const message = await extractResponseMessage(response, `CPR 导入失败: HTTP ${response.status}`);
          return failedResult(params, message, response.status);
        }

        const parsed = parseCprImportResponse(await readJsonResponse(response));
        if (!parsed.ok) {
          return failedResult(params, parsed.message, response.status);
        }
        return {
          attempted: true,
          ok: true,
          message: `CPR 已导入 ${parsed.imported} 个${providerCredentialLabel(params.provider, params.credentialKind)}账号`,
          syncStatus: "uploaded",
          statusCode: response.status,
          imported: parsed.imported,
          accountIds: parsed.accountIds,
          provider: params.provider,
          credentialKind: params.credentialKind,
        };
      } catch (error) {
        if (attempt < DEFAULT_IMPORT_ATTEMPTS && isTransientError(error)) {
          continue;
        }
        return failedResult(params, `CPR 导入异常: ${formatError(error)}`);
      }
    }

    return failedResult(params, "CPR 导入失败：重试次数耗尽");
  }
}

function buildOpenAiOAuthDocument(credential: CprOpenAiOAuthSnapshot): Record<string, unknown> {
  const auth = extractOpenAiAuthClaim(credential.accessToken);
  return {
    exported_at: new Date().toISOString(),
    proxies: [],
    accounts: [{
      name: credential.email,
      platform: "openai",
      type: "oauth",
      credentials: {
        access_token: credential.accessToken,
        refresh_token: credential.refreshToken,
        id_token: credential.idToken,
        email: credential.email,
        chatgpt_account_id: String(auth.chatgpt_account_id || credential.accountId || "").trim(),
        chatgpt_user_id: String(auth.chatgpt_user_id || "").trim(),
        plan_type: "free",
      },
    }],
  };
}

function buildOpenAiAgentIdentityDocument(
  credential: CprOpenAiAgentIdentitySnapshot,
): Record<string, unknown> {
  const identity: Record<string, unknown> = {
    agent_runtime_id: credential.agentRuntimeId,
    agent_private_key: credential.agentPrivateKey,
    account_id: credential.accountId,
    chatgpt_user_id: credential.chatgptUserId,
    email: credential.email,
    plan_type: credential.planType || "free",
    chatgpt_account_is_fedramp: credential.chatgptAccountIsFedramp,
  };
  if (credential.taskId) {
    identity.task_id = credential.taskId;
  }
  return {
    accounts: [{
      name: credential.email,
      platform: "openai",
      type: "oauth",
      auth_mode: "agentIdentity",
      agent_identity: identity,
    }],
  };
}

function parseCprImportResponse(payload: unknown): {
  ok: boolean;
  imported: number;
  accountIds: string[];
  message: string;
} {
  const envelope = readObject(payload);
  const data = readObject(envelope?.data) ?? envelope;
  const code = Number(envelope?.code ?? 0);
  const imported = Math.max(0, Math.round(Number(data?.importedCount ?? data?.imported_count ?? 0) || 0));
  const rawAccountIds = data?.accountIds ?? data?.account_ids;
  const accountIds = Array.isArray(rawAccountIds)
    ? rawAccountIds
      .map(value => String(value || "").trim())
      .filter(Boolean)
    : [];
  if ((Number.isFinite(code) && code !== 0 && code !== 200) || imported <= 0) {
    return {
      ok: false,
      imported,
      accountIds,
      message: String(envelope?.message || "CPR 导入未生效").trim(),
    };
  }
  return { ok: true, imported, accountIds, message: "" };
}

function cprHeaders(adminKey: string, baseUrl: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Accept: "application/json, text/plain, */*",
    Referer: `${baseUrl}/admin/accounts`,
    "x-api-key": adminKey,
  };
}

function resolveCprBaseUrl(apiUrl: string): string {
  const value = String(apiUrl || "").trim().replace(/\/+$/, "");
  const suffix = "/admin/accounts/import";
  if (!value.endsWith(suffix)) {
    return value;
  }
  const baseUrl = value.slice(0, -suffix.length);
  return baseUrl.endsWith("/api") ? baseUrl.slice(0, -"/api".length) : baseUrl;
}

function extractOpenAiAuthClaim(token: string): Record<string, unknown> {
  try {
    const payload = String(token || "").split(".")[1] || "";
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = JSON.parse(Buffer.from(normalized, "base64").toString("utf8"));
    return readObject(readObject(decoded)?.["https://api.openai.com/auth"]) ?? {};
  } catch {
    return {};
  }
}

function failedResult(
  params: { provider: CprProvider; credentialKind: CprCredentialKind },
  message: string,
  statusCode?: number,
): CprImportResult {
  return {
    attempted: true,
    ok: false,
    message,
    syncStatus: "failed",
    statusCode,
    provider: params.provider,
    credentialKind: params.credentialKind,
  };
}

function providerCredentialLabel(provider: CprProvider, credentialKind: CprCredentialKind): string {
  if (provider === "xai") {
    return " xAI OAuth ";
  }
  return credentialKind === "agent-identity" ? " OpenAI Agent Identity " : " OpenAI OAuth ";
}

function isTransientError(error: unknown): boolean {
  const message = formatError(error).toLowerCase();
  return message.includes("fetch failed")
    || message.includes("timeout")
    || message.includes("econnreset")
    || message.includes("socket");
}

async function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function extractResponseMessage(response: Response, fallback: string): Promise<string> {
  const payload = readObject(await readJsonResponse(response.clone()));
  return String(payload?.message || payload?.error || fallback).trim() || fallback;
}

async function readJsonResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text.trim()) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function readObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
