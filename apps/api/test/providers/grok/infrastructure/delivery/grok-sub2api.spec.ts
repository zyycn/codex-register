import {
  GROK_SUB2API_BASE_URL,
  serializeGrokOAuthToSub2Api,
  type GrokOAuthCredential,
} from "../../../../../src/providers/grok/infrastructure/delivery/grok-sub2api.mapper";

const ACCESS_SECRET = "access-secret-value";
const REFRESH_SECRET = "refresh-secret-value";

function credential(overrides: Partial<GrokOAuthCredential> = {}): GrokOAuthCredential {
  return {
    email: "user@example.com",
    access: ACCESS_SECRET,
    refresh: REFRESH_SECRET,
    id: "id-token-value",
    expiresAt: "2030-01-02T03:04:05.987Z",
    tokenType: "Bearer",
    clientId: "grok-client-id",
    scope: "openid profile email offline_access grok-cli:access api:access",
    baseUrl: "https://api.x.ai/v1",
    headers: {
      "x-grok-client-version": "0.2.93",
      "User-Agent": "grok-shell/test",
    },
    ...overrides,
  };
}

describe("Grok Sub2API serializer", () => {
  it("builds the current Grok OAuth DataPayload shape", () => {
    const payload = serializeGrokOAuthToSub2Api(
      credential({
        email: "  user@example.com  ",
        access: `  ${ACCESS_SECRET}  `,
        refresh: `  ${REFRESH_SECRET}  `,
      }),
      {
        priority: 7,
        exportedAt: "2026-07-14T00:00:00.999Z",
      },
    );

    expect(payload).toEqual({
      type: "sub2api-data",
      version: 1,
      exported_at: "2026-07-14T00:00:00Z",
      proxies: [],
      accounts: [{
        name: "user@example.com",
        platform: "grok",
        type: "oauth",
        credentials: {
          access_token: ACCESS_SECRET,
          refresh_token: REFRESH_SECRET,
          id_token: "id-token-value",
          token_type: "Bearer",
          expires_at: "2030-01-02T03:04:05Z",
          client_id: "grok-client-id",
          scope: "openid profile email offline_access grok-cli:access api:access",
          email: "user@example.com",
          base_url: GROK_SUB2API_BASE_URL,
          headers: {
            "x-grok-client-version": "0.2.93",
            "User-Agent": "grok-shell/test",
          },
        },
        extra: {
          email: "user@example.com",
        },
        concurrency: 1,
        priority: 7,
      }],
    });
  });

  it("forces the subscription proxy and never writes token expiry as account expiry", () => {
    const payload = serializeGrokOAuthToSub2Api(credential({
      id: "  ",
      tokenType: "  ",
      clientId: "  ",
      scope: "  ",
      baseUrl: "https://untrusted.example.com/v1",
      headers: {},
      expiresAt: 1_900_000_000,
    }), {
      exportedAt: new Date("2026-07-14T00:00:00Z"),
    });

    const account = payload.accounts[0];
    expect(account.priority).toBe(1);
    expect(account.credentials).toEqual(expect.objectContaining({
      token_type: "Bearer",
      expires_at: "2030-03-17T17:46:40Z",
      base_url: GROK_SUB2API_BASE_URL,
    }));
    expect(account.credentials).not.toHaveProperty("id_token");
    expect(account.credentials).not.toHaveProperty("client_id");
    expect(account.credentials).not.toHaveProperty("scope");
    expect(account.credentials).not.toHaveProperty("headers");
    expect(account).not.toHaveProperty("expires_at");
    expect(account).not.toHaveProperty("auto_pause_on_expired");
  });

  it("copies normalized headers instead of sharing mutable input state", () => {
    const headers = {
      " x-grok-client-version ": " 0.2.93 ",
      empty: "  ",
    };
    const payload = serializeGrokOAuthToSub2Api(credential({ headers }), {
      exportedAt: "2026-07-14T00:00:00Z",
    });

    expect(payload.accounts[0].credentials.headers).toEqual({
      "x-grok-client-version": "0.2.93",
    });
    payload.accounts[0].credentials.headers!["x-grok-client-version"] = "changed";
    expect(headers[" x-grok-client-version "]).toBe(" 0.2.93 ");
  });

  it.each([
    ["email is missing", { email: "" }, "email is required"],
    ["email is invalid", { email: "not-an-email" }, "email is invalid"],
    ["access token is missing", { access: "" }, "access token is required"],
    ["refresh token is missing", { refresh: "" }, "refresh token is required"],
    ["expiry is invalid", { expiresAt: "not-a-date" }, "expiresAt is invalid"],
  ])("rejects when %s", (_label, overrides, message) => {
    expect(() => serializeGrokOAuthToSub2Api(
      credential(overrides),
      { exportedAt: "2026-07-14T00:00:00Z" },
    )).toThrow(message);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid priority %p",
    priority => {
      expect(() => serializeGrokOAuthToSub2Api(
        credential(),
        { priority, exportedAt: "2026-07-14T00:00:00Z" },
      )).toThrow("priority must be a non-negative integer");
    },
  );

  it("does not log or expose credential values in validation errors", () => {
    const consoleLog = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const consoleWarn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      let error: unknown;
      try {
        serializeGrokOAuthToSub2Api(credential({ email: "invalid" }), {
          exportedAt: "2026-07-14T00:00:00Z",
        });
      } catch (caught) {
        error = caught;
      }

      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain(ACCESS_SECRET);
      expect(message).not.toContain(REFRESH_SECRET);
      expect(consoleLog).not.toHaveBeenCalled();
      expect(consoleWarn).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleLog.mockRestore();
      consoleWarn.mockRestore();
      consoleError.mockRestore();
    }
  });
});
