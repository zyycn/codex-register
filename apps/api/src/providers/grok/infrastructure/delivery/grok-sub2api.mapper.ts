const DEFAULT_PRIORITY = 1;

export const GROK_SUB2API_BASE_URL = "https://cli-chat-proxy.grok.com/v1";

export type GrokOAuthCredential = Readonly<{
  email: string;
  access: string;
  refresh: string;
  id?: string | null;
  expiresAt: Date | string | number;
  tokenType?: string | null;
  clientId?: string | null;
  scope?: string | null;
  baseUrl?: string | null;
  headers?: Readonly<Record<string, string>> | null;
}>;

export type GrokSub2ApiSerializeOptions = Readonly<{
  priority?: number;
  exportedAt?: Date | string | number;
}>;

export type GrokSub2ApiCredentials = {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_at: string;
  email: string;
  base_url: typeof GROK_SUB2API_BASE_URL;
  id_token?: string;
  client_id?: string;
  scope?: string;
  headers?: Record<string, string>;
};

export type GrokSub2ApiAccount = {
  name: string;
  platform: "grok";
  type: "oauth";
  credentials: GrokSub2ApiCredentials;
  extra: {
    email: string;
  };
  concurrency: 1;
  priority: number;
};

export type GrokSub2ApiDataPayload = {
  type: "sub2api-data";
  version: 1;
  exported_at: string;
  proxies: [];
  accounts: GrokSub2ApiAccount[];
};

export function serializeGrokOAuthToSub2Api(
  credential: GrokOAuthCredential,
  options: GrokSub2ApiSerializeOptions = {},
): GrokSub2ApiDataPayload {
  const email = requireEmail(credential?.email);
  const accessToken = requireSecret(credential?.access, "access token");
  const refreshToken = requireSecret(credential?.refresh, "refresh token");
  const expiresAt = toRfc3339Seconds(credential?.expiresAt, "expiresAt");
  const priority = normalizePriority(options.priority);

  const credentials: GrokSub2ApiCredentials = {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: cleanOptionalString(credential.tokenType) || "Bearer",
    expires_at: expiresAt,
    email,
    base_url: GROK_SUB2API_BASE_URL,
  };

  const idToken = cleanOptionalString(credential.id);
  if (idToken) {
    credentials.id_token = idToken;
  }
  const clientId = cleanOptionalString(credential.clientId);
  if (clientId) {
    credentials.client_id = clientId;
  }
  const scope = cleanOptionalString(credential.scope);
  if (scope) {
    credentials.scope = scope;
  }
  const headers = normalizeHeaders(credential.headers);
  if (headers) {
    credentials.headers = headers;
  }

  return {
    type: "sub2api-data",
    version: 1,
    exported_at: toRfc3339Seconds(options.exportedAt ?? new Date(), "exportedAt"),
    proxies: [],
    accounts: [{
      name: email,
      platform: "grok",
      type: "oauth",
      credentials,
      extra: { email },
      concurrency: 1,
      priority,
    }],
  };
}

export function serializeGrokOAuthBatchToSub2Api(
  credentials: readonly GrokOAuthCredential[],
  options: GrokSub2ApiSerializeOptions = {},
): GrokSub2ApiDataPayload {
  if (!Array.isArray(credentials) || credentials.length === 0) {
    throw new Error("At least one Grok OAuth credential is required.");
  }
  const exportedAt = options.exportedAt ?? new Date();
  return {
    type: "sub2api-data",
    version: 1,
    exported_at: toRfc3339Seconds(exportedAt, "exportedAt"),
    proxies: [],
    accounts: credentials.map((credential) => serializeGrokOAuthToSub2Api(credential, {
      ...options,
      exportedAt,
    }).accounts[0]!),
  };
}

function requireEmail(value: unknown): string {
  const email = cleanOptionalString(value);
  if (!email) {
    throw new Error("Grok OAuth email is required.");
  }
  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Grok OAuth email is invalid.");
  }
  return email;
}

function requireSecret(value: unknown, label: "access token" | "refresh token"): string {
  const secret = cleanOptionalString(value);
  if (!secret) {
    throw new Error(`Grok OAuth ${label} is required.`);
  }
  return secret;
}

function cleanOptionalString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizePriority(value: number | undefined): number {
  const priority = value ?? DEFAULT_PRIORITY;
  if (!Number.isSafeInteger(priority) || priority < 0) {
    throw new Error("Sub2API account priority must be a non-negative integer.");
  }
  return priority;
}

function normalizeHeaders(
  value: Readonly<Record<string, string>> | null | undefined,
): Record<string, string> | undefined {
  if (value == null) {
    return undefined;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Grok OAuth headers must be an object of strings.");
  }

  const entries: Array<[string, string]> = [];
  for (const [rawName, rawValue] of Object.entries(value)) {
    if (typeof rawValue !== "string") {
      throw new Error("Grok OAuth headers must be an object of strings.");
    }
    const name = rawName.trim();
    const headerValue = rawValue.trim();
    if (!name || !headerValue) {
      continue;
    }
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || /[\r\n]/.test(headerValue)) {
      throw new Error("Grok OAuth headers contain an invalid entry.");
    }
    entries.push([name, headerValue]);
  }

  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function toRfc3339Seconds(value: Date | string | number | undefined, field: string): string {
  const epochMs = parseEpochMilliseconds(value);
  if (!Number.isFinite(epochMs) || epochMs <= 0) {
    throw new Error(`Grok OAuth ${field} is invalid.`);
  }
  const date = new Date(epochMs);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`Grok OAuth ${field} is invalid.`);
  }
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function parseEpochMilliseconds(value: Date | string | number | undefined): number {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === "number") {
    return normalizeEpochNumber(value);
  }
  if (typeof value !== "string") {
    return Number.NaN;
  }

  const text = value.trim();
  if (!text) {
    return Number.NaN;
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    return normalizeEpochNumber(Number(text));
  }
  return Date.parse(text);
}

function normalizeEpochNumber(value: number): number {
  if (!Number.isFinite(value)) {
    return Number.NaN;
  }
  return value < 100_000_000_000 ? value * 1000 : value;
}
