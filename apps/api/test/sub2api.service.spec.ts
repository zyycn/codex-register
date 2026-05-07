import { Sub2ApiService } from "../src/integrations/sub2api/sub2api.service";

describe("Sub2ApiService", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("sets free plan type when uploading accounts", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const service = new Sub2ApiService();

    const result = await service.uploadAccount({
      token: {
        accessToken: buildJwt({ exp: 2_000_000_000 }),
        refreshToken: "refresh-token",
        idToken: buildJwt({}),
        accountId: "account-id",
        email: "user@example.com",
      },
      config: {
        enabled: true,
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
        groupIds: "2",
        clientId: "client-id",
      },
    });

    expect(result.ok).toBe(true);
    expect(result.syncStatus).toBe("uploaded");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, request] = fetchMock.mock.calls[1] ?? [];
    const payload = JSON.parse(String(request?.body || "{}"));
    expect(payload).toEqual(
      expect.objectContaining({
        platform: "openai",
        type: "oauth",
        credentials: expect.objectContaining({
          plan_type: "free",
        }),
        extra: expect.objectContaining({
          plan_type: "free",
          openai_oauth_responses_websockets_v2_mode: "ctx_pool",
          openai_oauth_responses_websockets_v2_enabled: true,
        }),
      }),
    );
    expect(payload).not.toHaveProperty("openai_oauth_responses_websockets_v2_mode");
    expect(payload).not.toHaveProperty("openai_oauth_responses_websockets_v2_enabled");
    expect(payload).not.toHaveProperty("plan_type");
  });

  it("marks Sub2API sync as updated when the account already exists", async () => {
    jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ name: "user@example.com" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const service = new Sub2ApiService();

    const result = await service.uploadAccount({
      token: {
        accessToken: buildJwt({ exp: 2_000_000_000 }),
        refreshToken: "refresh-token",
        idToken: buildJwt({}),
        accountId: "account-id",
        email: "user@example.com",
      },
      config: {
        enabled: true,
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
        groupIds: "2",
        clientId: "client-id",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      ok: true,
      message: "已更新",
      syncStatus: "updated",
    }));
  });
});

function buildJwt(payload: Record<string, unknown>): string {
  return [
    encodeBase64Url({ alg: "none", typ: "JWT" }),
    encodeBase64Url(payload),
    "",
  ].join(".");
}

function encodeBase64Url(value: Record<string, unknown>): string {
  return Buffer
    .from(JSON.stringify(value), "utf8")
    .toString("base64url");
}
