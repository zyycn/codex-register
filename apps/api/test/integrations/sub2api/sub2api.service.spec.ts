import { Sub2ApiService } from "../../../src/integrations/sub2api/sub2api.service";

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

  it("uploads Agent Identity through the native Codex session import endpoint", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        code: 0,
        message: "success",
        data: {
          total: 1,
          created: 1,
          updated: 0,
          skipped: 0,
          failed: 0,
        },
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const service = new Sub2ApiService();

    const result = await service.uploadAgentIdentityAccount({
      credential: {
        agentRuntimeId: "runtime-agent",
        agentPrivateKey: "private-key-base64",
        accountId: "account-agent",
        chatgptUserId: "user-agent",
        email: "agent@example.com",
        planType: "free",
        chatgptAccountIsFedramp: false,
        taskId: "task-agent",
      },
      config: {
        enabled: true,
        apiUrl: "https://sub2api.example.com/",
        apiKey: "secret",
        groupIds: "3,7",
        accountPriority: 9,
        clientId: "unused-for-agent-identity",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      attempted: true,
      ok: true,
      syncStatus: "uploaded",
      message: "Agent Identity 已上传到 Sub2API",
    }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://sub2api.example.com/api/v1/admin/accounts/import/codex-session");
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        "x-api-key": "secret",
      }),
    }));

    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body || "{}"));
    const content = JSON.parse(payload.content);
    expect(payload).toEqual(expect.objectContaining({
      name: "agent@example.com",
      group_ids: [3, 7],
      concurrency: 10,
      priority: 9,
      rate_multiplier: 1,
      auto_pause_on_expired: true,
      update_existing: true,
      skip_default_group_bind: true,
      extra: {
        openai_oauth_responses_websockets_v2_mode: "off",
        openai_oauth_responses_websockets_v2_enabled: false,
      },
    }));
    expect(content).toEqual({
      auth_mode: "agentIdentity",
      agent_identity: {
        agent_runtime_id: "runtime-agent",
        agent_private_key: "private-key-base64",
        account_id: "account-agent",
        chatgpt_user_id: "user-agent",
        email: "agent@example.com",
        plan_type: "free",
        chatgpt_account_is_fedramp: false,
        task_id: "task-agent",
      },
    });
  });

  it("reports Agent Identity updates without creating duplicates", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        code: 0,
        data: { total: 1, created: 0, updated: 1, skipped: 0, failed: 0 },
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const service = new Sub2ApiService();

    const result = await service.uploadAgentIdentityAccount({
      credential: {
        agentRuntimeId: "runtime-agent",
        agentPrivateKey: "private-key-base64",
        accountId: "account-agent",
        chatgptUserId: "user-agent",
        email: "agent@example.com",
        planType: "free",
        chatgptAccountIsFedramp: false,
        taskId: "",
      },
      config: {
        enabled: true,
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
        groupIds: "2",
        accountPriority: 1,
        clientId: "",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      ok: true,
      syncStatus: "updated",
      message: "Agent Identity 已更新到 Sub2API",
    }));
  });

  it("imports accounts through the CPR admin import endpoint using Sub2API-compatible payloads", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({
        code: 200,
        message: "OK",
        data: {
          imported: 1,
          skipped: 0,
          sourceFormat: "sub2api",
        },
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const service = new Sub2ApiService();

    const result = await service.importCprAccount({
      token: {
        accessToken: buildJwt({
          exp: 2_000_000_000,
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acc",
            chatgpt_user_id: "user",
          },
        }),
        refreshToken: "refresh-token",
        idToken: buildJwt({}),
        accountId: "acc",
        email: "user@example.com",
      },
      config: {
        enabled: true,
        apiUrl: "https://relay.example.com/api/admin/accounts/import",
        apiKey: "secret",
        groupIds: "",
        accountPriority: 1,
        clientId: "client-id",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      attempted: true,
      ok: true,
      syncStatus: "uploaded",
      imported: 1,
      skipped: 0,
      sourceFormat: "sub2api",
    }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://relay.example.com/api/admin/accounts/import");
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        "x-api-key": "secret",
      }),
    }));
    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body || "{}"));
    expect(payload).toEqual(expect.objectContaining({
      sourceFormat: "sub2api",
      proxies: [],
      accounts: [
        expect.objectContaining({
          name: "user@example.com",
          platform: "openai",
          type: "oauth",
          credentials: expect.objectContaining({
            access_token: expect.any(String),
            refresh_token: "refresh-token",
            email: "user@example.com",
            client_id: "client-id",
            chatgpt_account_id: "acc",
            chatgpt_user_id: "user",
          }),
        }),
      ],
    }));
  });

  it("preserves existing account configuration when refreshing tokens and restoring scheduling", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          items: [
            {
              id: 42,
              name: "user@example.com",
              platform: "openai",
              type: "oauth",
              status: "rate_limited",
              notes: "keep me",
              group_ids: [9],
              concurrency: 5,
              priority: 33,
              credentials: {
                access_token: "old-access",
                refresh_token: "old-refresh",
                plan_type: "free",
                client_id: "existing-client",
              },
              extra: {
                plan_type: "free",
                openai_oauth_responses_websockets_v2_mode: "ctx_pool",
                openai_oauth_responses_websockets_v2_enabled: true,
              },
              updated_at: "2026-05-28T12:00:00Z",
            },
          ],
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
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
    const accessToken = buildJwt({ exp: 2_000_000_000 });

    const result = await service.uploadAccount({
      token: {
        accessToken,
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
      message: "已更新并恢复调度",
      syncStatus: "updated",
    }));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://sub2api.example.com/api/v1/admin/accounts/42");
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(expect.objectContaining({ method: "PUT" }));
    const payload = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body || "{}"));
    expect(payload).toEqual(expect.objectContaining({
      name: "user@example.com",
      type: "oauth",
      status: "rate_limited",
      notes: "keep me",
      group_ids: [9],
      concurrency: 5,
      priority: 33,
      credentials: expect.objectContaining({
        access_token: accessToken,
        refresh_token: "refresh-token",
        plan_type: "free",
        client_id: "existing-client",
      }),
      extra: expect.objectContaining({
        plan_type: "free",
        openai_oauth_responses_websockets_v2_mode: "ctx_pool",
        openai_oauth_responses_websockets_v2_enabled: true,
      }),
    }));
    expect(payload).not.toHaveProperty("id");
    expect(payload).not.toHaveProperty("platform");
    expect(payload).not.toHaveProperty("updated_at");
    expect(fetchMock.mock.calls[2]?.[0]).toBe("https://sub2api.example.com/api/v1/admin/accounts/42/schedulable");
    expect(fetchMock.mock.calls[2]?.[1]).toEqual(expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ schedulable: true }),
    }));
  });

  it("sets an existing errored Sub2API account back to active when refreshing tokens", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 42, name: "user@example.com", status: "error" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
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
    const accessToken = buildJwt({ exp: 2_000_000_000 });

    const result = await service.uploadAccount({
      token: {
        accessToken,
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

    expect(result.ok).toBe(true);
    const payload = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body || "{}"));
    expect(payload).toEqual(expect.objectContaining({
      name: "user@example.com",
      credentials: expect.objectContaining({
        access_token: accessToken,
        refresh_token: "refresh-token",
      }),
      status: "active",
    }));
  });

  it("keeps the existing refresh token when an update omits it", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          items: [
            {
              id: 7,
              name: "oauth@example.com",
              platform: "openai",
              type: "oauth",
              status: "active",
              credentials: {
                access_token: "old-access",
                refresh_token: "keep-existing-refresh",
              },
            },
          ],
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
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

    await service.uploadAccount({
      token: {
        accessToken: buildJwt({ exp: 2_000_000_000 }),
        refreshToken: "",
        idToken: "",
        accountId: "oauth-account",
        email: "oauth@example.com",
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

    const payload = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body || "{}"));
    expect(payload).toEqual(expect.objectContaining({
      credentials: expect.objectContaining({
        access_token: expect.any(String),
        refresh_token: "keep-existing-refresh",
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

  it("reports failure when an existing Sub2API account cannot be restored to schedulable", async () => {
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
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "schedulable denied" }), {
          status: 503,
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
      message: "schedulable denied",
      syncStatus: "failed",
      statusCode: 503,
    }));
    expect(fetchMock).toHaveBeenCalledTimes(3);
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
