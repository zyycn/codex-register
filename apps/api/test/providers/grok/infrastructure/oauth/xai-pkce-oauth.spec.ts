import { createHash } from "node:crypto";

import {
  XAI_CLI_BASE_URL,
  XAI_OAUTH_AUTHORIZE_URL,
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_REDIRECT_URI,
  XAI_OAUTH_SCOPE,
  XAI_OAUTH_TOKEN_URL,
  XaiPkceSessionStore,
  buildXaiAuthorizationUrl,
  createXaiPkceAuthorization,
  generateXaiPkceCodeChallenge,
} from "../../../../../src/providers/grok/infrastructure/oauth/xai-pkce-oauth";

describe("xAI PKCE OAuth session", () => {
  it("uses the exact Sub2API xAI constants", () => {
    expect(XAI_OAUTH_AUTHORIZE_URL).toBe("https://auth.x.ai/oauth2/authorize");
    expect(XAI_OAUTH_TOKEN_URL).toBe("https://auth.x.ai/oauth2/token");
    expect(XAI_CLI_BASE_URL).toBe("https://cli-chat-proxy.grok.com/v1");
    expect(XAI_OAUTH_CLIENT_ID).toBe("b1a00492-073a-47ea-816f-4c329264a828");
    expect(XAI_OAUTH_SCOPE).toBe(
      "openid profile email offline_access grok-cli:access api:access",
    );
    expect(XAI_OAUTH_REDIRECT_URI).toBe("http://127.0.0.1:56121/callback");
  });

  it("builds the same authorization-code PKCE URL as Sub2API", () => {
    const authorizationUrl = buildXaiAuthorizationUrl({
      state: "state-value",
      nonce: "nonce-value",
      codeChallenge: "challenge-value",
    });
    const parsed = new URL(authorizationUrl);

    expect(parsed.origin + parsed.pathname).toBe(XAI_OAUTH_AUTHORIZE_URL);
    expect(Object.fromEntries(parsed.searchParams.entries())).toEqual({
      client_id: XAI_OAUTH_CLIENT_ID,
      code_challenge: "challenge-value",
      code_challenge_method: "S256",
      nonce: "nonce-value",
      plan: "generic",
      redirect_uri: XAI_OAUTH_REDIRECT_URI,
      referrer: "sub2api",
      response_type: "code",
      scope: XAI_OAUTH_SCOPE,
      state: "state-value",
    });
    expect(authorizationUrl.indexOf("client_id=")).toBeLessThan(
      authorizationUrl.indexOf("code_challenge="),
    );
  });

  it("generates Sub2API-compatible state, nonce, session and S256 values", () => {
    let seed = 0;
    const authorization = createXaiPkceAuthorization({
      now: () => 1_700_000_000_000,
      proxyUrl: " http://127.0.0.1:7890 ",
      randomBytes: (size) => {
        seed += 1;
        return Uint8Array.from({ length: size }, () => seed);
      },
    });

    expect(authorization.session.state).toMatch(/^[0-9a-f]{64}$/);
    expect(authorization.session.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(authorization.sessionId).toMatch(/^[0-9a-f]{32}$/);
    expect(authorization.session.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(authorization.session.codeChallenge).toBe(
      createHash("sha256")
        .update(authorization.session.codeVerifier)
        .digest("base64url"),
    );
    expect(generateXaiPkceCodeChallenge(authorization.session.codeVerifier)).toBe(
      authorization.session.codeChallenge,
    );
    expect(authorization.session.proxyUrl).toBe("http://127.0.0.1:7890");
    expect(authorization.session.createdAtMs).toBe(1_700_000_000_000);
    expect(new URL(authorization.authorizationUrl).searchParams.get("state")).toBe(
      authorization.session.state,
    );
  });

  it("expires sessions after 30 minutes and supports one-time take", () => {
    let now = 1_700_000_000_000;
    const store = new XaiPkceSessionStore(() => now);
    const authorization = createXaiPkceAuthorization({ now: () => now });

    store.set(authorization.sessionId, authorization.session);
    expect(store.get(authorization.sessionId)).toBe(authorization.session);
    expect(store.take(authorization.sessionId)).toBe(authorization.session);
    expect(store.get(authorization.sessionId)).toBeUndefined();

    store.set(authorization.sessionId, authorization.session);
    now += 30 * 60 * 1000 + 1;
    expect(store.get(authorization.sessionId)).toBeUndefined();
  });
});
