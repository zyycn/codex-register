import { Injectable } from "@nestjs/common";

const DEFAULT_GROUP_IDS = [2];
const DEFAULT_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const DEFAULT_UPLOAD_RETRY_ATTEMPTS = 3;
const DEFAULT_UPLOAD_RETRY_DELAY_MS = 2000;
const DEFAULT_EXPIRES_IN = 863999;
const DEFAULT_PLAN_TYPE = "free";
const OPENAI_OAUTH_RESPONSES_WEBSOCKETS_V2_MODE = "ctx_pool";

export type Sub2ApiConfig = {
  enabled: boolean;
  apiUrl: string;
  apiKey: string;
  groupIds: string;
  clientId: string;
};

export type Sub2ApiUploadResult = {
  attempted: boolean;
  ok: boolean;
  message: string;
  syncStatus?: "uploaded" | "updated" | "failed";
  statusCode?: number;
};

export type Sub2ApiTokenSnapshot = {
  accessToken: string;
  refreshToken: string;
  idToken: string;
  accountId: string;
  email: string;
};

type JwtAuthClaim = {
  chatgpt_account_id?: unknown;
  chatgpt_user_id?: unknown;
  organization_id?: unknown;
  organizations?: unknown;
};

type JwtPayload = Record<string, unknown> & {
  exp?: unknown;
  email?: unknown;
  "https://api.openai.com/auth"?: JwtAuthClaim | unknown;
};

@Injectable()
export class Sub2ApiService {
  resolveConfig(raw: Record<string, unknown> | null | undefined): Sub2ApiConfig {
    const source = raw ?? {};
    const oauth = readObject(source.oauth);
    return {
      enabled: Boolean(source.sub2apiEnabled ?? false),
      apiUrl: String(source.sub2apiApiUrl ?? "").trim(),
      apiKey: String(source.sub2apiApiKey ?? "").trim(),
      groupIds: String(source.sub2apiGroupIds ?? "").trim(),
      clientId: String(oauth?.clientId ?? DEFAULT_CLIENT_ID).trim() || DEFAULT_CLIENT_ID,
    };
  }

  async uploadAccount(params: {
    token: Sub2ApiTokenSnapshot;
    config: Sub2ApiConfig;
    force?: boolean;
  }): Promise<Sub2ApiUploadResult> {
    const { token, config, force = false } = params;
    if (!force && !config.enabled) {
      return { attempted: false, ok: false, message: "Sub2API 未启用" };
    }

    if (!config.apiUrl) {
      return { attempted: true, ok: false, message: "Sub2API API URL 未配置" };
    }
    if (!config.apiKey) {
      return { attempted: true, ok: false, message: "Sub2API API Key 未配置" };
    }

    const payload = buildSub2ApiPayload({
      token,
      groupIds: parseGroupIds(config.groupIds),
      clientId: config.clientId || DEFAULT_CLIENT_ID,
    });

    const target = `${config.apiUrl.replace(/\/+$/, "")}/api/v1/admin/accounts`;
    const existingAccount = await checkExistingSub2ApiAccount({
      apiUrl: config.apiUrl,
      apiKey: config.apiKey,
      email: token.email,
    });
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      Referer: `${config.apiUrl.replace(/\/+$/, "")}/admin/accounts`,
      "x-api-key": config.apiKey,
    };

    for (let attempt = 1; attempt <= DEFAULT_UPLOAD_RETRY_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchWithTimeout(target, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        }, 30000);

        if (response.ok) {
          const syncStatus = existingAccount ? "updated" : "uploaded";
          return {
            attempted: true,
            ok: true,
            message: syncStatus === "updated" ? "已更新" : "已上传",
            syncStatus,
            statusCode: response.status,
          };
        }

        const message = await extractResponseMessage(response, `上传失败: HTTP ${response.status}`);
        return { attempted: true, ok: false, message, syncStatus: "failed", statusCode: response.status };
      } catch (error) {
        if (isTransientTlsError(error) && attempt < DEFAULT_UPLOAD_RETRY_ATTEMPTS) {
          await delay(DEFAULT_UPLOAD_RETRY_DELAY_MS);
          continue;
        }
        return { attempted: true, ok: false, message: `上传异常: ${formatError(error)}`, syncStatus: "failed" };
      }
    }

    return { attempted: true, ok: false, message: "上传失败：重试次数耗尽", syncStatus: "failed" };
  }
}

async function checkExistingSub2ApiAccount(input: {
  apiUrl: string;
  apiKey: string;
  email: string;
}): Promise<boolean> {
  const email = String(input.email || "").trim().toLowerCase();
  if (!email) {
    return false;
  }
  const baseUrl = input.apiUrl.replace(/\/+$/, "");
  const url = `${baseUrl}/api/v1/admin/accounts?search=${encodeURIComponent(email)}`;
  try {
    const response = await fetchWithTimeout(url, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        Referer: `${baseUrl}/admin/accounts`,
        "x-api-key": input.apiKey,
      },
    }, 30000);
    if (!response.ok) {
      return false;
    }
    return payloadContainsEmail(await readJsonResponse(response), email);
  } catch {
    return false;
  }
}

function buildSub2ApiPayload(params: {
  token: Sub2ApiTokenSnapshot;
  groupIds: number[];
  clientId: string;
}): Record<string, unknown> {
  const accessPayload = decodeJwtPayload(params.token.accessToken);
  const accessAuth = extractAuth(accessPayload);
  const expiresAt = resolveExpiresAt(accessPayload);
  const organizationId = extractOrganizationId(decodeJwtPayload(params.token.idToken));

  return {
    name: params.token.email,
    notes: "",
    platform: "openai",
    type: "oauth",
    credentials: {
      access_token: params.token.accessToken,
      refresh_token: params.token.refreshToken,
      expires_in: DEFAULT_EXPIRES_IN,
      expires_at: expiresAt,
      chatgpt_account_id: String(accessAuth.chatgpt_account_id || params.token.accountId || "").trim(),
      chatgpt_user_id: String(accessAuth.chatgpt_user_id || "").trim(),
      organization_id: organizationId,
      client_id: params.clientId || DEFAULT_CLIENT_ID,
      id_token: params.token.idToken,
      plan_type: DEFAULT_PLAN_TYPE,
    },
    extra: {
      email: params.token.email,
      plan_type: DEFAULT_PLAN_TYPE,
      openai_oauth_responses_websockets_v2_mode: OPENAI_OAUTH_RESPONSES_WEBSOCKETS_V2_MODE,
      openai_oauth_responses_websockets_v2_enabled: true,
    },
    group_ids: params.groupIds,
    concurrency: 10,
    priority: 1,
    auto_pause_on_expired: true,
  };
}

function parseGroupIds(raw: unknown): number[] {
  const candidates: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",").map((item) => item.trim())
      : raw == null
        ? []
        : [raw];

  const values: number[] = [];
  for (const item of candidates) {
    const text = String(item ?? "").trim();
    if (!text) {
      continue;
    }
    const parsed = Number.parseInt(text, 10);
    if (!Number.isNaN(parsed)) {
      values.push(parsed);
    }
  }

  return values.length ? values : [...DEFAULT_GROUP_IDS];
}

function decodeJwtPayload(token: string): JwtPayload {
  try {
    const parts = String(token || "").split(".");
    if (parts.length < 2) {
      return {};
    }
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const decoded = Buffer.from(padded, "base64").toString("utf8");
    const data = JSON.parse(decoded);
    return readObject(data) ?? {};
  } catch (error) {
    return {};
  }
}

function extractAuth(payload: JwtPayload): JwtAuthClaim {
  const auth = payload["https://api.openai.com/auth"];
  return readObject(auth) ?? {};
}

function extractOrganizationId(payload: JwtPayload): string {
  const auth = extractAuth(payload);
  const orgId = String(auth.organization_id || "").trim();
  if (orgId) {
    return orgId;
  }

  const organizations = Array.isArray(auth.organizations) ? auth.organizations : [];
  for (const item of organizations) {
    const organization = readObject(item);
    const value = String(organization?.id || "").trim();
    if (value) {
      return value;
    }
  }

  return "";
}

function resolveExpiresAt(payload: JwtPayload): number {
  const exp = Number(payload.exp);
  if (Number.isFinite(exp) && exp > 0) {
    return Math.floor(exp);
  }
  return Math.floor(Date.now() / 1000) + DEFAULT_EXPIRES_IN;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function extractResponseMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = await response.clone().json();
    if (data && typeof data === "object") {
      return String(data.message || data.msg || data.error || fallback);
    }
  } catch (error) {
    // ignore
  }

  try {
    const text = await response.text();
    if (text) {
      return `${fallback} - ${text.slice(0, 200)}`;
    }
  } catch (error) {
    // ignore
  }

  return fallback;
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

function payloadContainsEmail(payload: unknown, email: string): boolean {
  if (Array.isArray(payload)) {
    return payload.some((item) => payloadContainsEmail(item, email));
  }
  const object = readObject(payload);
  if (!object) {
    return false;
  }

  for (const key of ["email", "name"]) {
    if (String(object[key] || "").trim().toLowerCase() === email) {
      return true;
    }
  }

  for (const key of ["extra", "account", "item", "data"]) {
    if (payloadContainsEmail(object[key], email)) {
      return true;
    }
  }

  for (const key of ["items", "records", "accounts", "list", "rows", "data"]) {
    const value = object[key];
    if (Array.isArray(value) && value.some((item) => payloadContainsEmail(item, email))) {
      return true;
    }
  }

  return false;
}

function isTransientTlsError(error: unknown): boolean {
  const message = formatError(error).toLowerCase();
  if (!message) {
    return false;
  }
  return (
    message.includes("curl: (35)")
    || message.includes("tls connect error")
    || message.includes("ssl connect error")
    || message.includes("tls handshake")
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "");
}
