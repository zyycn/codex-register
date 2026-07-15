import {
  ProxyAgent,
  fetch as undiciFetch,
  type Dispatcher,
  type RequestInit as UndiciRequestInit,
  type Response as UndiciResponse,
} from "undici";

import {
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_REDIRECT_URI,
  XAI_OAUTH_TOKEN_URL,
} from "./xai-pkce-oauth";

const XAI_OAUTH_DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 6 * 60 * 60;
const XAI_OAUTH_REQUEST_TIMEOUT_MS = 60 * 1000;
const XAI_OAUTH_USER_AGENT = "sub2api-grok-oauth/1.0";

export type XaiOAuthTokenResponse = Readonly<{
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
}>;

export type XaiOAuthToken = Readonly<{
  accessToken: string;
  refreshToken: string;
  idToken: string;
  tokenType: string;
  expiresIn: number;
  expiresAt: number;
  scope: string;
}>;

export type XaiOAuthFetch = (
  input: string | URL,
  init: UndiciRequestInit,
) => Promise<UndiciResponse>;

export type XaiOAuthErrorCode =
  | "GROK_OAUTH_CLIENT_INIT_FAILED"
  | "GROK_OAUTH_INVALID_INPUT"
  | "GROK_OAUTH_REQUEST_FAILED"
  | "GROK_OAUTH_TOKEN_EXCHANGE_FAILED"
  | "GROK_OAUTH_TOKEN_REFRESH_FAILED"
  | "GROK_OAUTH_ENTITLEMENT_DENIED"
  | "GROK_OAUTH_TOKEN_RESPONSE_INVALID";

export class XaiOAuthError extends Error {
  readonly code: XaiOAuthErrorCode;
  readonly httpStatus: number;
  readonly upstreamStatus?: number;

  constructor(
    code: XaiOAuthErrorCode,
    message: string,
    options: Readonly<{
      httpStatus?: number;
      upstreamStatus?: number;
      cause?: unknown;
    }> = {},
  ) {
    super(message);
    this.name = "XaiOAuthError";
    this.code = code;
    this.httpStatus = options.httpStatus ?? 502;
    this.upstreamStatus = options.upstreamStatus;
    if (options.cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = options.cause;
    }
  }
}

export type XaiPkceOAuthClientOptions = Readonly<{
  tokenUrl?: string;
  requestTimeoutMs?: number;
  fetchImpl?: XaiOAuthFetch;
  dispatcherFactory?: (proxyUrl: string) => Dispatcher;
  now?: () => number;
}>;

export class XaiPkceOAuthClient {
  private readonly tokenUrl: string;
  private readonly requestTimeoutMs: number;
  private readonly fetchImpl: XaiOAuthFetch;
  private readonly dispatcherFactory: (proxyUrl: string) => Dispatcher;
  private readonly now: () => number;

  constructor(options: XaiPkceOAuthClientOptions = {}) {
    this.tokenUrl = String(options.tokenUrl || XAI_OAUTH_TOKEN_URL).trim() || XAI_OAUTH_TOKEN_URL;
    this.requestTimeoutMs = positiveInteger(
      options.requestTimeoutMs,
      XAI_OAUTH_REQUEST_TIMEOUT_MS,
    );
    this.fetchImpl = options.fetchImpl ?? undiciFetch;
    this.dispatcherFactory = options.dispatcherFactory ?? createProxyDispatcher;
    this.now = options.now ?? Date.now;
  }

  async exchangeAuthorizationCode(input: Readonly<{
    code: string;
    codeVerifier: string;
    redirectUri?: string;
    proxyUrl?: string;
    clientId?: string;
    signal?: AbortSignal;
  }>): Promise<XaiOAuthToken> {
    const form = new URLSearchParams();
    form.set("grant_type", "authorization_code");
    form.set("client_id", optionalText(input.clientId) || XAI_OAUTH_CLIENT_ID);
    form.set("code", requiredInput(input.code, "authorization code"));
    form.set("redirect_uri", optionalText(input.redirectUri) || XAI_OAUTH_REDIRECT_URI);
    form.set("code_verifier", requiredInput(input.codeVerifier, "code verifier"));

    return this.requestToken({
      form,
      proxyUrl: input.proxyUrl,
      signal: input.signal,
      failureCode: "GROK_OAUTH_TOKEN_EXCHANGE_FAILED",
      failureMessage: "xAI OAuth token exchange failed",
    });
  }

  async refreshToken(input: Readonly<{
    refreshToken: string;
    proxyUrl?: string;
    clientId?: string;
    signal?: AbortSignal;
  }>): Promise<XaiOAuthToken> {
    const form = new URLSearchParams();
    form.set("grant_type", "refresh_token");
    form.set("client_id", optionalText(input.clientId) || XAI_OAUTH_CLIENT_ID);
    form.set("refresh_token", requiredInput(input.refreshToken, "refresh token"));

    return this.requestToken({
      form,
      proxyUrl: input.proxyUrl,
      signal: input.signal,
      failureCode: "GROK_OAUTH_TOKEN_REFRESH_FAILED",
      failureMessage: "xAI OAuth token refresh failed",
    });
  }

  private async requestToken(input: Readonly<{
    form: URLSearchParams;
    proxyUrl?: string;
    signal?: AbortSignal;
    failureCode: "GROK_OAUTH_TOKEN_EXCHANGE_FAILED" | "GROK_OAUTH_TOKEN_REFRESH_FAILED";
    failureMessage: string;
  }>): Promise<XaiOAuthToken> {
    const proxyUrl = optionalText(input.proxyUrl);
    let dispatcher: Dispatcher | undefined;
    if (proxyUrl) {
      try {
        dispatcher = this.dispatcherFactory(proxyUrl);
      } catch (error) {
        throw new XaiOAuthError(
          "GROK_OAUTH_CLIENT_INIT_FAILED",
          "Failed to create the xAI OAuth proxy client.",
          { cause: error },
        );
      }
    }

    const controller = new AbortController();
    const abortFromCaller = () => controller.abort(input.signal?.reason);
    input.signal?.addEventListener("abort", abortFromCaller, { once: true });
    if (input.signal?.aborted) {
      abortFromCaller();
    }
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    timeout.unref?.();

    try {
      const response = await this.fetchImpl(this.tokenUrl, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": XAI_OAUTH_USER_AGENT,
        },
        body: input.form.toString(),
        signal: controller.signal,
        ...(dispatcher ? { dispatcher } : {}),
      });
      const body = await response.text();
      if (!response.ok) {
        throw statusError(input.failureCode, input.failureMessage, response.status, body);
      }
      return normalizeTokenResponse(body, this.now());
    } catch (error) {
      if (error instanceof XaiOAuthError) {
        throw error;
      }
      throw new XaiOAuthError(
        "GROK_OAUTH_REQUEST_FAILED",
        `xAI OAuth request failed: ${safeErrorMessage(error)}`,
        { cause: error },
      );
    } finally {
      clearTimeout(timeout);
      input.signal?.removeEventListener("abort", abortFromCaller);
      await closeDispatcher(dispatcher);
    }
  }
}

function createProxyDispatcher(proxyUrl: string): Dispatcher {
  return new ProxyAgent({ uri: proxyUrl });
}

function normalizeTokenResponse(body: string, nowMs: number): XaiOAuthToken {
  let payload: XaiOAuthTokenResponse;
  try {
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("response is not a JSON object");
    }
    payload = parsed as XaiOAuthTokenResponse;
  } catch (error) {
    throw new XaiOAuthError(
      "GROK_OAUTH_TOKEN_RESPONSE_INVALID",
      "xAI OAuth token response is not valid JSON.",
      { cause: error },
    );
  }

  const accessToken = optionalText(payload.access_token);
  if (!accessToken) {
    throw new XaiOAuthError(
      "GROK_OAUTH_TOKEN_RESPONSE_INVALID",
      "xAI OAuth token response omitted access_token.",
    );
  }
  const expiresIn = positiveInteger(
    payload.expires_in,
    XAI_OAUTH_DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  );

  return {
    accessToken,
    refreshToken: optionalText(payload.refresh_token),
    idToken: optionalText(payload.id_token),
    tokenType: optionalText(payload.token_type) || "Bearer",
    expiresIn,
    expiresAt: Math.floor(nowMs / 1000) + expiresIn,
    scope: optionalText(payload.scope),
  };
}

function statusError(
  code: "GROK_OAUTH_TOKEN_EXCHANGE_FAILED" | "GROK_OAUTH_TOKEN_REFRESH_FAILED",
  message: string,
  upstreamStatus: number,
  body: string,
): XaiOAuthError {
  const entitlementDenied = upstreamStatus === 403;
  return new XaiOAuthError(
    entitlementDenied ? "GROK_OAUTH_ENTITLEMENT_DENIED" : code,
    `${message}: status ${upstreamStatus}, body: ${String(body || "").trim()}`,
    {
      httpStatus: entitlementDenied ? 403 : 502,
      upstreamStatus,
    },
  );
}

async function closeDispatcher(dispatcher: Dispatcher | undefined): Promise<void> {
  if (!dispatcher) {
    return;
  }
  try {
    await dispatcher.close();
  } catch {
    // Closing a per-request proxy connection must not hide the OAuth result.
  }
}

function requiredInput(value: unknown, field: string): string {
  const normalized = optionalText(value);
  if (!normalized) {
    throw new XaiOAuthError(
      "GROK_OAUTH_INVALID_INPUT",
      `xAI OAuth ${field} is required.`,
      { httpStatus: 400 },
    );
  }
  return normalized;
}

function optionalText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function positiveInteger(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || error.name || "request error").slice(0, 300)
    : "request error";
}
