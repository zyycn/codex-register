import type { OAuthConfig, OAuthTokenPayload } from "../../registration/automation/automation.types";

export type OAuthPkceSession = {
  state: string;
  codeVerifier: string;
  oauth: OAuthConfig;
  createdAt: number;
  tokens?: OAuthTokenPayload;
  tokenError?: string;
};

const SESSION_TTL_MS = 15 * 60 * 1000;
const sessions = new Map<string, OAuthPkceSession>();

export function registerOAuthPkceSession(params: {
  state: string;
  codeVerifier: string;
  oauth: OAuthConfig;
}): void {
  cleanupExpiredOAuthPkceSessions();
  const state = String(params.state || "").trim();
  const codeVerifier = String(params.codeVerifier || "").trim();
  if (!state || !codeVerifier) {
    return;
  }

  sessions.set(state, {
    state,
    codeVerifier,
    oauth: { ...params.oauth },
    createdAt: Date.now(),
  });
}

export function getOAuthPkceSession(state: string): OAuthPkceSession | undefined {
  cleanupExpiredOAuthPkceSessions();
  const session = sessions.get(String(state || "").trim());
  if (!session) {
    return undefined;
  }
  return session;
}

export function setOAuthPkceSessionTokens(state: string, tokens: OAuthTokenPayload): void {
  const session = getOAuthPkceSession(state);
  if (!session) {
    return;
  }
  session.tokens = tokens;
  session.tokenError = undefined;
}

export function setOAuthPkceSessionTokenError(state: string, error: string): void {
  const session = getOAuthPkceSession(state);
  if (!session) {
    return;
  }
  session.tokenError = String(error || "").trim();
}

function cleanupExpiredOAuthPkceSessions(): void {
  const now = Date.now();
  for (const [state, session] of sessions.entries()) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      sessions.delete(state);
    }
  }
}
