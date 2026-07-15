import { Response } from "undici";

import {
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_REDIRECT_URI,
  XAI_OAUTH_TOKEN_URL,
} from "../../../../../src/providers/grok/infrastructure/oauth/xai-pkce-oauth";
import {
  XaiPkceOAuthClient,
  type XaiOAuthFetch,
} from "../../../../../src/providers/grok/infrastructure/oauth/xai-pkce-oauth.client";

function jsonResponse(status: number, value: Record<string, unknown>): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("xAI PKCE OAuth client", () => {
  it("exchanges an authorization code with the exact Sub2API form", async () => {
    const fetchMock: jest.MockedFunction<XaiOAuthFetch> = jest.fn(async (_input, _init) => jsonResponse(200, {
      access_token: "exchange-access",
      refresh_token: "exchange-refresh",
      id_token: "exchange-id",
      token_type: "Bearer",
      expires_in: 3600,
      scope: "openid api:access",
    }));
    const client = new XaiPkceOAuthClient({
      fetchImpl: fetchMock,
      now: () => 1_700_000_000_000,
    });

    const token = await client.exchangeAuthorizationCode({
      code: "auth-code",
      codeVerifier: "verifier",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(XAI_OAUTH_TOKEN_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual(expect.objectContaining({
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "sub2api-grok-oauth/1.0",
    }));
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      grant_type: "authorization_code",
      client_id: XAI_OAUTH_CLIENT_ID,
      code: "auth-code",
      redirect_uri: XAI_OAUTH_REDIRECT_URI,
      code_verifier: "verifier",
    });
    expect(new URLSearchParams(String(init.body)).has("code_challenge")).toBe(false);
    expect(token).toEqual({
      accessToken: "exchange-access",
      refreshToken: "exchange-refresh",
      idToken: "exchange-id",
      tokenType: "Bearer",
      expiresIn: 3600,
      expiresAt: 1_700_003_600,
      scope: "openid api:access",
    });
  });

  it("refreshes with the exact Sub2API form and defaults expiry to six hours", async () => {
    const fetchMock: jest.MockedFunction<XaiOAuthFetch> = jest.fn(async (_input, _init) => jsonResponse(200, {
      access_token: "refresh-access",
      refresh_token: "refresh-rotated",
    }));
    const client = new XaiPkceOAuthClient({
      fetchImpl: fetchMock,
      now: () => 1_700_000_000_000,
    });

    const token = await client.refreshToken({ refreshToken: "refresh-token" });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      grant_type: "refresh_token",
      client_id: XAI_OAUTH_CLIENT_ID,
      refresh_token: "refresh-token",
    });
    expect(token).toEqual(expect.objectContaining({
      accessToken: "refresh-access",
      refreshToken: "refresh-rotated",
      tokenType: "Bearer",
      expiresIn: 21_600,
      expiresAt: 1_700_021_600,
    }));
  });

  it("uses the configured proxy dispatcher and closes it", async () => {
    const close = jest.fn(async () => undefined);
    const dispatcher = { close } as never;
    const dispatcherFactory = jest.fn(() => dispatcher);
    const fetchMock: jest.MockedFunction<XaiOAuthFetch> = jest.fn(async (_input, _init) => jsonResponse(200, {
      access_token: "access",
    }));
    const client = new XaiPkceOAuthClient({ fetchImpl: fetchMock, dispatcherFactory });

    await client.refreshToken({
      refreshToken: "refresh",
      proxyUrl: "http://127.0.0.1:7890",
    });

    expect(dispatcherFactory).toHaveBeenCalledWith("http://127.0.0.1:7890");
    expect(fetchMock.mock.calls[0]![1].dispatcher).toBe(dispatcher);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("classifies 403 as entitlement denied and redacts token response bodies", async () => {
    const fetchMock: jest.MockedFunction<XaiOAuthFetch> = jest.fn(async (_input, _init) => jsonResponse(403, {
      error: "subscription required",
      access_token: "access-secret",
      refresh_token: "refresh-secret",
      code_verifier: "verifier-secret",
    }));
    const client = new XaiPkceOAuthClient({ fetchImpl: fetchMock });

    const failure = await client.refreshToken({ refreshToken: "input-secret" })
      .then(() => undefined, error => error);

    expect(failure).toMatchObject({
      code: "GROK_OAUTH_ENTITLEMENT_DENIED",
      httpStatus: 403,
      upstreamStatus: 403,
    });
    expect(String(failure?.message)).toContain("status 403");
    expect(String(failure?.message)).toContain("access-secret");
    expect(String(failure?.message)).toContain("refresh-secret");
    expect(String(failure?.message)).toContain("verifier-secret");
    expect(String(failure?.message)).not.toContain("input-secret");
  });

  it("rejects malformed success responses without leaking their body", async () => {
    const fetchMock: jest.MockedFunction<XaiOAuthFetch> = jest.fn(async (_input, _init) => jsonResponse(200, {
      refresh_token: "refresh-secret",
    }));
    const client = new XaiPkceOAuthClient({ fetchImpl: fetchMock });

    await expect(client.refreshToken({ refreshToken: "input-secret" })).rejects.toMatchObject({
      code: "GROK_OAUTH_TOKEN_RESPONSE_INVALID",
    });
  });
});
