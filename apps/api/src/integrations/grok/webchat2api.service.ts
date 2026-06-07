const WEBCHAT2API_INJECT_PATH = "/api/remote-account/inject";
const DEFAULT_SOURCE_ID = "flowpilot-grok-sso";
const DEFAULT_SOURCE_NAME = "FlowPilot Grok SSO";

type FetchLike = (input: string, init?: {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}) => Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  text(): Promise<string>;
}>;

export type GrokWebchat2ApiUploadResult = {
  endpointUrl: string;
  message: string;
  raw: unknown;
};

export function buildGrokSsoInjectPayload(ssoCookie: string): Record<string, unknown> {
  const token = cleanString(ssoCookie);
  if (!token) {
    throw new Error("缺少 Grok SSO Cookie，请先完成 Grok 注册。");
  }
  return {
    accounts: [{
      token,
      provider: "grok",
      type: "sso",
    }],
    strategy: "merge",
    source_id: DEFAULT_SOURCE_ID,
    source_name: DEFAULT_SOURCE_NAME,
    provider: "grok",
  };
}

export function buildWebchat2ApiInjectUrl(baseUrl: string): string {
  return `${normalizeWebchat2ApiBaseUrl(baseUrl)}${WEBCHAT2API_INJECT_PATH}`;
}

export function normalizeWebchat2ApiBaseUrl(value: string): string {
  const rawUrl = cleanString(value);
  if (!rawUrl) {
    throw new Error("缺少 webchat2api 地址。");
  }
  const withProtocol = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new Error("webchat2api 地址格式无效，请检查配置。");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("webchat2api 地址只支持 http 或 https。");
  }
  if (parsed.protocol === "http:" && !isLocalWebchat2ApiHost(parsed.hostname)) {
    throw new Error("webchat2api HTTP 地址仅允许 localhost 或 127.0.0.1。远程地址请使用 HTTPS。");
  }
  return parsed.origin;
}

export async function uploadGrokSsoToWebchat2Api(options: {
  baseUrl: string;
  adminKey: string;
  ssoCookie: string;
  fetchImpl?: FetchLike;
}): Promise<GrokWebchat2ApiUploadResult> {
  const endpointUrl = buildWebchat2ApiInjectUrl(options.baseUrl);
  const adminKey = cleanString(options.adminKey);
  if (!adminKey) {
    throw new Error("缺少 webchat2api 管理密钥。");
  }
  const fetchImpl = options.fetchImpl ?? defaultFetchImpl();
  const response = await fetchImpl(endpointUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${adminKey}`,
    },
    body: JSON.stringify(buildGrokSsoInjectPayload(options.ssoCookie)),
  });
  const body = await readResponse(response);
  if (!response.ok) {
    const message = readWebchat2ApiResponseMessage(body, response.statusText) || `HTTP ${response.status}`;
    throw new Error(`webchat2api SSO 上传失败：${message}`);
  }
  if (isPlainObject(body.json) && Object.prototype.hasOwnProperty.call(body.json, "code") && Number(body.json.code) !== 0) {
    const message = readWebchat2ApiResponseMessage(body, `code=${body.json.code}`);
    throw new Error(`webchat2api SSO 上传失败：${message}`);
  }
  return {
    endpointUrl,
    message: readWebchat2ApiResponseMessage(body, "") || "上传成功",
    raw: body.json,
  };
}

function defaultFetchImpl(): FetchLike {
  if (typeof fetch !== "function") {
    throw new Error("当前 Node 环境不支持 fetch，无法上传 Grok SSO。");
  }
  return fetch as FetchLike;
}

async function readResponse(response: Awaited<ReturnType<FetchLike>>): Promise<{ text: string; json: unknown }> {
  const text = await response.text();
  try {
    return { text, json: text ? JSON.parse(text) : null };
  } catch {
    return { text, json: null };
  }
}

function readWebchat2ApiResponseMessage(body: { text: string; json: unknown }, fallback: string): string {
  const json = isPlainObject(body.json) ? body.json : {};
  const error = isPlainObject(json.error) ? json.error : {};
  return cleanString(
    error.message
    || json.error
    || json.message
    || fallback,
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanString(value: unknown): string {
  return String(value ?? "").trim();
}

function isLocalWebchat2ApiHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}
