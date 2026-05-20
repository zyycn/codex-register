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
        accountPriority: 7,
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
        priority: 7,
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

  it("updates the existing Sub2API account when the remote account already exists", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 42, name: "user@example.com" }] }), {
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
        accountPriority: 1,
        clientId: "client-id",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      ok: true,
      message: "已更新",
      syncStatus: "updated",
    }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://sub2api.example.com/api/v1/admin/accounts/42");
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(expect.objectContaining({ method: "PUT" }));
    const payload = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body || "{}"));
    expect(payload).not.toHaveProperty("platform");
    expect(payload).toEqual(expect.objectContaining({
      name: "user@example.com",
      type: "oauth",
      credentials: expect.objectContaining({
        refresh_token: "refresh-token",
      }),
    }));
  });

  it("does not create a duplicate when an existing remote account has no returned id", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ name: "user@example.com" }] }), {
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
        accountPriority: 1,
        clientId: "client-id",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      ok: false,
      message: "Sub2API 已存在同名账号但未返回 ID，已停止避免重复新增",
      syncStatus: "failed",
    }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lists Sub2API groups from the admin API", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        code: 0,
        data: {
          items: [
            {
              id: 3,
              name: "新兵",
              description: "fresh accounts",
              platform: "openai",
              status: "active",
              account_count: 12,
              active_account_count: 10,
              sort_order: 2,
            },
          ],
        },
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const service = new Sub2ApiService();

    const groups = await service.listGroups({
      apiUrl: "https://sub2api.example.com/",
      apiKey: "secret",
    });

    expect(groups).toEqual([
      {
        id: 3,
        name: "新兵",
        description: "fresh accounts",
        platform: "openai",
        status: "active",
        accountCount: 12,
        activeAccountCount: 10,
        sortOrder: 2,
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://sub2api.example.com/api/v1/admin/groups",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          "x-api-key": "secret",
        }),
      }),
    );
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
