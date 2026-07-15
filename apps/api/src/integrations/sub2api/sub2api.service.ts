import { Injectable } from "@nestjs/common";

const DEFAULT_GROUP_IDS = [2];
const DEFAULT_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const DEFAULT_UPLOAD_RETRY_ATTEMPTS = 3;
const DEFAULT_UPLOAD_RETRY_DELAY_MS = 2000;
const DEFAULT_EXPIRES_IN = 863999;
const DEFAULT_PLAN_TYPE = "free";
const DEFAULT_ACCOUNT_PRIORITY = 1;
const OPENAI_OAUTH_RESPONSES_WEBSOCKETS_V2_MODE = "ctx_pool";

export type Sub2ApiConfig = {
  enabled: boolean;
  apiUrl: string;
  apiKey: string;
  groupIds: string;
  accountPriority: number;
  clientId: string;
};

export type Sub2ApiGroup = {
  id: number;
  name: string;
  description: string;
  platform: string;
  status: string;
  accountCount: number;
  activeAccountCount: number;
  sortOrder: number;
};

export type Sub2ApiAccountListItem = {
  id: number;
  email: string;
  platform: string;
  type: string;
  status: string;
  errorMessage: string;
  updatedAt: string;
};

export type Sub2ApiAccountListPage = {
  items: Sub2ApiAccountListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type Sub2ApiUploadResult = {
  attempted: boolean;
  ok: boolean;
  message: string;
  syncStatus?: "uploaded" | "updated" | "failed";
  statusCode?: number;
};

export type CprImportResult = Sub2ApiUploadResult & {
  imported?: number;
  skipped?: number;
  sourceFormat?: string;
};

export type Sub2ApiAccountMutationResult = {
  ok: boolean;
  message: string;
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

type ExistingSub2ApiAccount = {
  found: boolean;
  id: number | null;
  status: string | null;
  data: Record<string, unknown> | null;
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
      accountPriority: normalizeAccountPriority(source.sub2apiAccountPriority),
      clientId: String(oauth?.clientId ?? DEFAULT_CLIENT_ID).trim() || DEFAULT_CLIENT_ID,
    };
  }

  async listGroups(config: Pick<Sub2ApiConfig, "apiUrl" | "apiKey">): Promise<Sub2ApiGroup[]> {
    if (!config.apiUrl || !config.apiKey) {
      return [];
    }
    const baseUrl = config.apiUrl.replace(/\/+$/, "");
    const response = await fetchWithTimeout(`${baseUrl}/api/v1/admin/groups`, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        Referer: `${baseUrl}/admin/groups`,
        "x-api-key": config.apiKey,
      },
    }, 30000);

    if (!response.ok) {
      const message = await extractResponseMessage(response, `读取分组失败: HTTP ${response.status}`);
      throw new Error(message);
    }

    return parseGroups(await readJsonResponse(response));
  }

  async importDataPayload(params: {
    data: Record<string, unknown>;
    config: Pick<Sub2ApiConfig, "apiUrl" | "apiKey">;
    skipDefaultGroupBind?: boolean;
  }): Promise<Sub2ApiUploadResult> {
    if (!params.config.apiUrl) {
      return { attempted: true, ok: false, message: "Sub2API API URL 未配置" };
    }
    if (!params.config.apiKey) {
      return { attempted: true, ok: false, message: "Sub2API API Key 未配置" };
    }
    const baseUrl = params.config.apiUrl.replace(/\/+$/, "");
    try {
      const response = await fetchWithTimeout(`${baseUrl}/api/v1/admin/accounts/data`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/plain, */*",
          Referer: `${baseUrl}/admin/accounts`,
          "x-api-key": params.config.apiKey,
        },
        body: JSON.stringify({
          data: params.data,
          skip_default_group_bind: params.skipDefaultGroupBind ?? true,
        }),
      }, 30000);
      if (!response.ok) {
        const message = await extractResponseMessage(response, `Grok 数据导入失败: HTTP ${response.status}`);
        return {
          attempted: true,
          ok: false,
          message,
          syncStatus: "failed",
          statusCode: response.status,
        };
      }
      return {
        attempted: true,
        ok: true,
        message: "Grok OAuth 数据已导入 Sub2API",
        syncStatus: "uploaded",
        statusCode: response.status,
      };
    } catch (error) {
      return {
        attempted: true,
        ok: false,
        message: `Grok 数据导入异常: ${formatError(error)}`,
        syncStatus: "failed",
      };
    }
  }

  async listErroredOAuthAccounts(config: Pick<Sub2ApiConfig, "apiUrl" | "apiKey"> & {
    page?: number;
    pageSize?: number;
  }): Promise<Sub2ApiAccountListPage> {
    if (!config.apiUrl || !config.apiKey) {
      return emptyAccountListPage(config.page, config.pageSize);
    }

    const pageSize = clampAccountPageSize(config.pageSize);
    const page = Math.max(1, Math.round(Number(config.page || 1)));
    const baseUrl = config.apiUrl.replace(/\/+$/, "");
    const search = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
      platform: "openai",
      type: "oauth",
      status: "error",
      sort_by: "updated_at",
      sort_order: "desc",
    });
    const response = await fetchWithTimeout(`${baseUrl}/api/v1/admin/accounts?${search.toString()}`, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        Referer: `${baseUrl}/admin/accounts`,
        "x-api-key": config.apiKey,
      },
    }, 30000);

    if (!response.ok) {
      const message = await extractResponseMessage(response, `读取异常账号失败: HTTP ${response.status}`);
      throw new Error(message);
    }

    return parseAccountListPage(await readJsonResponse(response), page, pageSize);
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
      priority: config.accountPriority,
      clientId: config.clientId || DEFAULT_CLIENT_ID,
    });

    const baseUrl = config.apiUrl.replace(/\/+$/, "");
    const existingAccount = await findExistingSub2ApiAccount({
      apiUrl: config.apiUrl,
      apiKey: config.apiKey,
      email: token.email,
    });
    if (existingAccount.found && existingAccount.id == null) {
      return {
        attempted: true,
        ok: false,
        message: "Sub2API 已存在同名账号但未返回 ID，已停止避免重复新增",
        syncStatus: "failed",
      };
    }
    const syncStatus = existingAccount.id != null ? "updated" : "uploaded";
    const target = existingAccount.id != null
      ? `${baseUrl}/api/v1/admin/accounts/${existingAccount.id}`
      : `${baseUrl}/api/v1/admin/accounts`;
    const method = existingAccount.id != null ? "PUT" : "POST";
    const requestPayload = existingAccount.id != null ? buildSub2ApiTokenRefreshPayload(token, existingAccount) : payload;
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      Referer: `${baseUrl}/admin/accounts`,
      "x-api-key": config.apiKey,
    };

    for (let attempt = 1; attempt <= DEFAULT_UPLOAD_RETRY_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchWithTimeout(target, {
          method,
          headers,
          body: JSON.stringify(requestPayload),
        }, 30000);

        if (response.ok) {
          if (existingAccount.id != null) {
            const scheduleResult = await restoreSub2ApiAccountScheduling({
              apiUrl: config.apiUrl,
              apiKey: config.apiKey,
              accountId: existingAccount.id,
            });
            if (!scheduleResult.ok) {
              return {
                attempted: true,
                ok: false,
                message: scheduleResult.message,
                syncStatus: "failed",
                statusCode: scheduleResult.statusCode,
              };
            }
          }
          return {
            attempted: true,
            ok: true,
            message: syncStatus === "updated" ? "已更新并恢复调度" : "已上传",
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

  async importCprAccount(params: {
    token: Sub2ApiTokenSnapshot;
    config: Sub2ApiConfig;
    force?: boolean;
  }): Promise<CprImportResult> {
    const { token, config, force = false } = params;
    if (!force && !config.enabled) {
      return { attempted: false, ok: false, message: "CPR 同步未启用" };
    }

    if (!config.apiUrl) {
      return { attempted: true, ok: false, message: "CPR API URL 未配置", syncStatus: "failed" };
    }
    if (!config.apiKey) {
      return { attempted: true, ok: false, message: "CPR Admin Key 未配置", syncStatus: "failed" };
    }

    const target = resolveCprImportUrl(config.apiUrl);
    const payload = buildCprSub2ApiImportPayload({
      token,
      groupIds: parseGroupIds(config.groupIds),
      priority: config.accountPriority,
      clientId: config.clientId || DEFAULT_CLIENT_ID,
    });
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      Referer: resolveCprAdminReferer(config.apiUrl),
      "x-api-key": config.apiKey,
    };

    for (let attempt = 1; attempt <= DEFAULT_UPLOAD_RETRY_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchWithTimeout(target, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        }, 30000);

        if (!response.ok) {
          const message = await extractResponseMessage(response, `导入失败: HTTP ${response.status}`);
          return { attempted: true, ok: false, message, syncStatus: "failed", statusCode: response.status };
        }

        const parsed = parseCprImportResponse(await readJsonResponse(response));
        return {
          attempted: true,
          ok: parsed.ok,
          message: parsed.message,
          syncStatus: parsed.ok ? "uploaded" : "failed",
          statusCode: response.status,
          imported: parsed.imported,
          skipped: parsed.skipped,
          sourceFormat: parsed.sourceFormat,
        };
      } catch (error) {
        if (isTransientTlsError(error) && attempt < DEFAULT_UPLOAD_RETRY_ATTEMPTS) {
          await delay(DEFAULT_UPLOAD_RETRY_DELAY_MS);
          continue;
        }
        return { attempted: true, ok: false, message: `导入异常: ${formatError(error)}`, syncStatus: "failed" };
      }
    }

    return { attempted: true, ok: false, message: "导入失败：重试次数耗尽", syncStatus: "failed" };
  }

  async markAccountPhoneVerification(input: {
    apiUrl: string;
    apiKey: string;
    accountId: number;
  }): Promise<Sub2ApiAccountMutationResult> {
    const account = await getSub2ApiAccount({
      apiUrl: input.apiUrl,
      apiKey: input.apiKey,
      accountId: input.accountId,
    });
    if (!account.ok) {
      return account;
    }

    const updateResult = await updateSub2ApiAccountStatus({
      apiUrl: input.apiUrl,
      apiKey: input.apiKey,
      accountId: input.accountId,
      account: account.data,
      status: "active",
    });
    if (!updateResult.ok) {
      return updateResult;
    }

    const scheduleResult = await setSub2ApiAccountSchedulable({
      apiUrl: input.apiUrl,
      apiKey: input.apiKey,
      accountId: input.accountId,
      schedulable: false,
    });
    if (!scheduleResult.ok) {
      return scheduleResult;
    }

    return { ok: true, message: "已标记手机号验证", statusCode: scheduleResult.statusCode };
  }
}

async function getSub2ApiAccount(input: {
  apiUrl: string;
  apiKey: string;
  accountId: number;
}): Promise<Sub2ApiAccountMutationResult & { data?: Record<string, unknown> }> {
  const baseUrl = input.apiUrl.replace(/\/+$/, "");
  const response = await fetchWithTimeout(`${baseUrl}/api/v1/admin/accounts/${input.accountId}`, {
    method: "GET",
    headers: {
      Accept: "application/json, text/plain, */*",
      Referer: `${baseUrl}/admin/accounts`,
      "x-api-key": input.apiKey,
    },
  }, 30000);

  if (!response.ok) {
    const message = await extractResponseMessage(response, `读取账号失败: HTTP ${response.status}`);
    return { ok: false, message, statusCode: response.status };
  }

  const account = extractAccountObject(await readJsonResponse(response));
  if (!account) {
    return { ok: false, message: "读取账号失败: 响应缺少账号数据", statusCode: response.status };
  }
  return { ok: true, message: "已读取账号", statusCode: response.status, data: account };
}

async function updateSub2ApiAccountStatus(input: {
  apiUrl: string;
  apiKey: string;
  accountId: number;
  account?: Record<string, unknown>;
  status: string;
}): Promise<Sub2ApiAccountMutationResult> {
  const baseUrl = input.apiUrl.replace(/\/+$/, "");
  const payload = stripReadonlyAccountFields({
    ...(input.account ?? {}),
    status: input.status,
  });
  const response = await fetchWithTimeout(`${baseUrl}/api/v1/admin/accounts/${input.accountId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      Referer: `${baseUrl}/admin/accounts`,
      "x-api-key": input.apiKey,
    },
    body: JSON.stringify(payload),
  }, 30000);

  if (response.ok) {
    return { ok: true, message: "已更新账号状态", statusCode: response.status };
  }

  const message = await extractResponseMessage(response, `更新账号状态失败: HTTP ${response.status}`);
  return { ok: false, message, statusCode: response.status };
}

async function findExistingSub2ApiAccount(input: {
  apiUrl: string;
  apiKey: string;
  email: string;
}): Promise<ExistingSub2ApiAccount> {
  const email = String(input.email || "").trim().toLowerCase();
  if (!email) {
    return { found: false, id: null, status: null, data: null };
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
      return { found: false, id: null, status: null, data: null };
    }
    return findAccountInPayload(await readJsonResponse(response), email);
  } catch {
    return { found: false, id: null, status: null, data: null };
  }
}

function buildSub2ApiPayload(params: {
  token: Sub2ApiTokenSnapshot;
  groupIds: number[];
  priority: number;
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
    priority: normalizeAccountPriority(params.priority),
    auto_pause_on_expired: true,
  };
}

function buildCprSub2ApiImportPayload(params: {
  token: Sub2ApiTokenSnapshot;
  groupIds: number[];
  priority: number;
  clientId: string;
}): Record<string, unknown> {
  const account = buildSub2ApiPayload(params);
  const credentials = readObject(account.credentials) ?? {};
  account.credentials = {
    ...credentials,
    email: params.token.email,
    session_token: "",
  };
  return {
    exported_at: new Date().toISOString(),
    proxies: [],
    accounts: [account],
    sourceFormat: "sub2api",
  };
}

function buildSub2ApiTokenRefreshPayload(
  token: Sub2ApiTokenSnapshot,
  existingAccount: ExistingSub2ApiAccount,
): Record<string, unknown> {
  const source = existingAccount.data ?? {};
  const sourceCredentials = readObject(source.credentials) ?? {};
  const payload = stripReadonlyAccountFields({
    ...source,
    credentials: {
      ...sourceCredentials,
      access_token: token.accessToken,
      refresh_token: token.refreshToken || String(sourceCredentials.refresh_token ?? "").trim(),
    },
  });
  if (existingAccount.status === "error") {
    payload.status = "active";
  }
  return payload;
}

function stripReadonlyAccountFields(source: Record<string, unknown>): Record<string, unknown> {
  const {
    id,
    platform,
    created_at,
    createdAt,
    updated_at,
    updatedAt,
    last_used_at,
    lastUsedAt,
    error_message,
    errorMessage,
    ...payload
  } = source;
  return payload;
}

async function restoreSub2ApiAccountScheduling(input: {
  apiUrl: string;
  apiKey: string;
  accountId: number;
}): Promise<{ ok: boolean; message: string; statusCode?: number }> {
  return setSub2ApiAccountSchedulable({
    ...input,
    schedulable: true,
  });
}

async function setSub2ApiAccountSchedulable(input: {
  apiUrl: string;
  apiKey: string;
  accountId: number;
  schedulable: boolean;
}): Promise<{ ok: boolean; message: string; statusCode?: number }> {
  const baseUrl = input.apiUrl.replace(/\/+$/, "");
  const response = await fetchWithTimeout(`${baseUrl}/api/v1/admin/accounts/${input.accountId}/schedulable`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      Referer: `${baseUrl}/admin/accounts`,
      "x-api-key": input.apiKey,
    },
    body: JSON.stringify({ schedulable: input.schedulable }),
  }, 30000);

  if (response.ok) {
    return { ok: true, message: input.schedulable ? "已恢复调度" : "已设为不可调度", statusCode: response.status };
  }

  const message = await extractResponseMessage(response, `${input.schedulable ? "恢复调度" : "禁用调度"}失败: HTTP ${response.status}`);
  return { ok: false, message, statusCode: response.status };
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

function resolveCprImportUrl(apiUrl: string): string {
  const trimmed = String(apiUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "";
  }
  try {
    const parsed = new URL(trimmed);
    const path = parsed.pathname.replace(/\/+$/, "");
    if (path.endsWith("/api/admin/accounts/import")) {
      return trimmed;
    }
  } catch {
    // fall through to simple path append
  }
  return `${trimmed}/api/admin/accounts/import`;
}

function resolveCprAdminReferer(apiUrl: string): string {
  try {
    const parsed = new URL(String(apiUrl || "").trim());
    return `${parsed.origin}/admin/accounts`;
  } catch {
    return `${String(apiUrl || "").trim().replace(/\/+$/, "")}/admin/accounts`;
  }
}

function parseCprImportResponse(payload: unknown): {
  ok: boolean;
  imported: number;
  skipped: number;
  sourceFormat: string;
  message: string;
} {
  const envelope = readObject(payload);
  const data = readObject(envelope?.data) ?? readObject(payload);
  const code = envelope && "code" in envelope ? Number(envelope.code) : 200;
  const codeOk = !Number.isFinite(code) || code === 0 || code === 200;
  const imported = readNonNegativeInteger(data?.imported);
  const skipped = readNonNegativeInteger(data?.skipped);
  const sourceFormat = String(data?.sourceFormat ?? data?.source_format ?? "").trim();
  const responseMessage = String(envelope?.message ?? data?.message ?? "").trim();

  if (!codeOk) {
    return {
      ok: false,
      imported,
      skipped,
      sourceFormat,
      message: responseMessage || `导入失败: code=${code}`,
    };
  }
  if (imported <= 0) {
    return {
      ok: false,
      imported,
      skipped,
      sourceFormat,
      message: responseMessage || `导入未生效: imported=${imported}, skipped=${skipped}`,
    };
  }
  return {
    ok: true,
    imported,
    skipped,
    sourceFormat,
    message: `已导入 ${imported} 个账号${skipped > 0 ? `，跳过 ${skipped} 个` : ""}`,
  };
}

function normalizeAccountPriority(value: unknown): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) {
    return DEFAULT_ACCOUNT_PRIORITY;
  }
  return Math.max(0, parsed);
}

function clampAccountPageSize(value: unknown): number {
  const parsed = Math.round(Number(value || 20));
  if (!Number.isFinite(parsed)) {
    return 20;
  }
  return Math.max(1, Math.min(parsed, 100));
}

function parseGroups(payload: unknown): Sub2ApiGroup[] {
  return extractGroupItems(payload)
    .map(parseGroup)
    .filter((group): group is Sub2ApiGroup => Boolean(group));
}

function emptyAccountListPage(pageInput?: number, pageSizeInput?: number): Sub2ApiAccountListPage {
  const pageSize = clampAccountPageSize(pageSizeInput);
  const page = Math.max(1, Math.round(Number(pageInput || 1)));
  return {
    items: [],
    total: 0,
    page,
    pageSize,
    totalPages: 1,
  };
}

function parseAccountListPage(payload: unknown, page: number, pageSize: number): Sub2ApiAccountListPage {
  const object = readObject(payload);
  const data = readObject(object?.data) ?? readObject(object?.result) ?? object;
  const items = extractAccountItems(payload)
    .map(parseAccountListItem)
    .filter((item): item is Sub2ApiAccountListItem => Boolean(item));
  const total = readNonNegativeInteger(
    data?.total
    ?? data?.total_count
    ?? data?.totalCount
    ?? object?.total
    ?? items.length,
  );

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

function extractAccountItems(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  const object = readObject(payload);
  if (!object) {
    return [];
  }

  for (const key of ["items", "accounts", "records", "rows", "list"]) {
    if (Array.isArray(object[key])) {
      return object[key] as unknown[];
    }
  }

  for (const key of ["data", "result"]) {
    const nested = extractAccountItems(object[key]);
    if (nested.length) {
      return nested;
    }
  }

  return [];
}

function parseAccountListItem(value: unknown): Sub2ApiAccountListItem | null {
  const source = readObject(value);
  if (!source) {
    return null;
  }
  const id = readPositiveInteger(source.id);
  if (id === null) {
    return null;
  }
  const email = String(source.email ?? source.name ?? readObject(source.extra)?.email ?? "").trim().toLowerCase();
  if (!email) {
    return null;
  }
  return {
    id,
    email,
    platform: String(source.platform ?? "").trim(),
    type: String(source.type ?? "").trim(),
    status: String(source.status ?? "").trim(),
    errorMessage: String(source.error_message ?? source.errorMessage ?? source.message ?? "").trim(),
    updatedAt: String(source.updated_at ?? source.updatedAt ?? "").trim(),
  };
}

function extractAccountObject(payload: unknown): Record<string, unknown> | null {
  const object = readObject(payload);
  if (!object) {
    return null;
  }
  const data = readObject(object.data) ?? readObject(object.result) ?? object;
  if (readPositiveInteger(data.id) !== null) {
    return data;
  }
  const nested = readObject(data.account) ?? readObject(data.item);
  return nested && readPositiveInteger(nested.id) !== null ? nested : null;
}

function extractGroupItems(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  const object = readObject(payload);
  if (!object) {
    return [];
  }

  for (const key of ["items", "groups", "records", "rows", "list"]) {
    if (Array.isArray(object[key])) {
      return object[key] as unknown[];
    }
  }

  for (const key of ["data", "result"]) {
    const nested = extractGroupItems(object[key]);
    if (nested.length) {
      return nested;
    }
  }

  return [];
}

function parseGroup(value: unknown): Sub2ApiGroup | null {
  const source = readObject(value);
  if (!source) {
    return null;
  }
  const id = readPositiveInteger(source.id);
  if (id === null) {
    return null;
  }
  return {
    id,
    name: String(source.name ?? source.title ?? `#${id}`).trim() || `#${id}`,
    description: String(source.description ?? "").trim(),
    platform: String(source.platform ?? "").trim(),
    status: String(source.status ?? "").trim(),
    accountCount: readNonNegativeInteger(source.account_count ?? source.accountCount),
    activeAccountCount: readNonNegativeInteger(source.active_account_count ?? source.activeAccountCount),
    sortOrder: readNonNegativeInteger(source.sort_order ?? source.sortOrder),
  };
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

function findAccountInPayload(payload: unknown, email: string): ExistingSub2ApiAccount {
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const matched = findAccountInPayload(item, email);
      if (matched.found) {
        return matched;
      }
    }
    return { found: false, id: null, status: null, data: null };
  }
  const object = readObject(payload);
  if (!object) {
    return { found: false, id: null, status: null, data: null };
  }

  for (const key of ["email", "name"]) {
    if (String(object[key] || "").trim().toLowerCase() === email) {
      return { found: true, id: readAccountId(object), status: readAccountStatus(object), data: { ...object } };
    }
  }

  for (const key of ["extra", "account", "item", "data"]) {
    const matched = findAccountInPayload(object[key], email);
    if (matched.found) {
      return matched;
    }
  }

  for (const key of ["items", "records", "accounts", "list", "rows", "data"]) {
    const value = object[key];
    if (!Array.isArray(value)) {
      continue;
    }
    const matched = findAccountInPayload(value, email);
    if (matched.found) {
      return matched;
    }
  }

  return { found: false, id: null, status: null, data: null };
}

function readAccountId(object: Record<string, unknown>): number | null {
  return readPositiveInteger(object.id);
}

function readAccountStatus(object: Record<string, unknown>): string | null {
  const status = String(object.status || "").trim().toLowerCase();
  return status || null;
}

function readPositiveInteger(value: unknown): number | null {
  const id = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function readNonNegativeInteger(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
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
