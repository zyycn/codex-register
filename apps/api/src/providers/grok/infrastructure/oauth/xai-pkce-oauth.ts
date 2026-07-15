import { createHash, randomBytes } from "node:crypto";

export const XAI_OAUTH_ISSUER = "https://auth.x.ai";
export const XAI_OAUTH_AUTHORIZE_URL = `${XAI_OAUTH_ISSUER}/oauth2/authorize`;
export const XAI_OAUTH_TOKEN_URL = `${XAI_OAUTH_ISSUER}/oauth2/token`;
export const XAI_CLI_BASE_URL = "https://cli-chat-proxy.grok.com/v1";
export const XAI_OAUTH_CLIENT_ID = "b1a00492-073a-47ea-816f-4c329264a828";
export const XAI_OAUTH_SCOPE = "openid profile email offline_access grok-cli:access api:access";
export const XAI_OAUTH_REDIRECT_URI = "http://127.0.0.1:56121/callback";
export const XAI_OAUTH_SESSION_TTL_MS = 30 * 60 * 1000;

export type XaiRandomBytes = (size: number) => Uint8Array;

export type XaiPkceOAuthSession = Readonly<{
  state: string;
  nonce: string;
  codeVerifier: string;
  codeChallenge: string;
  clientId: typeof XAI_OAUTH_CLIENT_ID;
  scope: typeof XAI_OAUTH_SCOPE;
  proxyUrl: string;
  redirectUri: string;
  createdAtMs: number;
}>;

export type XaiPkceAuthorization = Readonly<{
  sessionId: string;
  authorizationUrl: string;
  session: XaiPkceOAuthSession;
}>;

export type CreateXaiPkceAuthorizationOptions = Readonly<{
  redirectUri?: string;
  proxyUrl?: string;
  now?: () => number;
  randomBytes?: XaiRandomBytes;
}>;

export function generateXaiOAuthState(
  randomBytesImpl: XaiRandomBytes = randomBytes,
): string {
  return Buffer.from(randomBytesImpl(32)).toString("hex");
}

export function generateXaiOAuthNonce(
  randomBytesImpl: XaiRandomBytes = randomBytes,
): string {
  return Buffer.from(randomBytesImpl(16)).toString("hex");
}

export function generateXaiOAuthSessionId(
  randomBytesImpl: XaiRandomBytes = randomBytes,
): string {
  return Buffer.from(randomBytesImpl(16)).toString("hex");
}

export function generateXaiPkceCodeVerifier(
  randomBytesImpl: XaiRandomBytes = randomBytes,
): string {
  return base64UrlEncode(randomBytesImpl(32));
}

export function generateXaiPkceCodeChallenge(codeVerifier: string): string {
  const verifier = requireText(codeVerifier, "code verifier");
  return base64UrlEncode(createHash("sha256").update(verifier, "utf8").digest());
}

export function buildXaiAuthorizationUrl(input: Readonly<{
  state: string;
  nonce: string;
  codeChallenge: string;
  redirectUri?: string;
}>): string {
  const state = requireText(input.state, "state");
  const nonce = requireText(input.nonce, "nonce");
  const codeChallenge = requireText(input.codeChallenge, "code challenge");
  const redirectUri = normalizeRedirectUri(input.redirectUri);

  // Go's url.Values.Encode sorts keys. Keep the same order so generated links
  // are byte-for-byte comparable with Sub2API as well as semantically equal.
  const params = new URLSearchParams();
  params.set("client_id", XAI_OAUTH_CLIENT_ID);
  params.set("code_challenge", codeChallenge);
  params.set("code_challenge_method", "S256");
  params.set("nonce", nonce);
  params.set("plan", "generic");
  params.set("redirect_uri", redirectUri);
  params.set("referrer", "sub2api");
  params.set("response_type", "code");
  params.set("scope", XAI_OAUTH_SCOPE);
  params.set("state", state);

  return `${XAI_OAUTH_AUTHORIZE_URL}?${params.toString()}`;
}

export function createXaiPkceAuthorization(
  options: CreateXaiPkceAuthorizationOptions = {},
): XaiPkceAuthorization {
  const randomBytesImpl = options.randomBytes ?? randomBytes;
  const state = generateXaiOAuthState(randomBytesImpl);
  const nonce = generateXaiOAuthNonce(randomBytesImpl);
  const sessionId = generateXaiOAuthSessionId(randomBytesImpl);
  const codeVerifier = generateXaiPkceCodeVerifier(randomBytesImpl);
  const codeChallenge = generateXaiPkceCodeChallenge(codeVerifier);
  const redirectUri = normalizeRedirectUri(options.redirectUri);
  const session: XaiPkceOAuthSession = {
    state,
    nonce,
    codeVerifier,
    codeChallenge,
    clientId: XAI_OAUTH_CLIENT_ID,
    scope: XAI_OAUTH_SCOPE,
    proxyUrl: String(options.proxyUrl || "").trim(),
    redirectUri,
    createdAtMs: (options.now ?? Date.now)(),
  };

  return {
    sessionId,
    authorizationUrl: buildXaiAuthorizationUrl({
      state,
      nonce,
      codeChallenge,
      redirectUri,
    }),
    session,
  };
}

export class XaiPkceSessionStore {
  private readonly sessions = new Map<string, XaiPkceOAuthSession>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = XAI_OAUTH_SESSION_TTL_MS,
  ) {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new Error("xAI OAuth session TTL must be positive.");
    }
  }

  set(sessionId: string, session: XaiPkceOAuthSession): void {
    this.cleanupExpired();
    this.sessions.set(requireText(sessionId, "session ID"), session);
  }

  get(sessionId: string): XaiPkceOAuthSession | undefined {
    this.cleanupExpired();
    return this.sessions.get(String(sessionId || "").trim());
  }

  take(sessionId: string): XaiPkceOAuthSession | undefined {
    const normalizedSessionId = String(sessionId || "").trim();
    const session = this.get(normalizedSessionId);
    if (session) {
      this.sessions.delete(normalizedSessionId);
    }
    return session;
  }

  delete(sessionId: string): void {
    this.sessions.delete(String(sessionId || "").trim());
  }

  clear(): void {
    this.sessions.clear();
  }

  private cleanupExpired(): void {
    const nowMs = this.now();
    for (const [sessionId, session] of this.sessions.entries()) {
      if (nowMs - session.createdAtMs > this.ttlMs) {
        this.sessions.delete(sessionId);
      }
    }
  }
}

function normalizeRedirectUri(value: string | undefined): string {
  return String(value || XAI_OAUTH_REDIRECT_URI).trim() || XAI_OAUTH_REDIRECT_URI;
}

function base64UrlEncode(value: Uint8Array): string {
  return Buffer.from(value).toString("base64url");
}

function requireText(value: unknown, field: string): string {
  const normalized = String(value || "").trim();
  if (!normalized) {
    throw new Error(`xAI OAuth ${field} is required.`);
  }
  return normalized;
}
