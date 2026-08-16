import { CprImportService } from "../../../src/integrations/cpr/cpr-import.service";

describe("CprImportService", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("imports xAI OAuth documents through the provider-aware CPR endpoint", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(importResponse({
        importedCount: 1,
        accountIds: ["xai-account"],
      }));
    const service = new CprImportService();

    const result = await service.importXaiOAuth({
      config: config("https://cpr.example.com/api/admin/accounts/import"),
      document: {
        type: "sub2api-data",
        version: 1,
        exported_at: "2026-07-23T00:00:00Z",
        proxies: [],
        accounts: [{
          name: "xai@example.com",
          platform: "grok",
          type: "oauth",
          credentials: {
            access_token: "xai-access",
            refresh_token: "xai-refresh",
            token_type: "Bearer",
            expires_at: "2026-07-24T00:00:00Z",
            email: "xai@example.com",
            base_url: "https://cli-chat-proxy.grok.com/v1",
            client_id: "xai-client",
            scope: "openid profile email offline_access grok-cli:access api:access",
          },
          extra: { email: "xai@example.com" },
          concurrency: 1,
          priority: 0,
        }],
      },
    });

    expect(result).toEqual(expect.objectContaining({
      attempted: true,
      ok: true,
      imported: 1,
      provider: "xai",
      credentialKind: "oauth",
    }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://cpr.example.com/api/admin/accounts/import");
    const request = requestBody(fetchMock, 0);
    expect(request).toEqual({
      provider: "xai",
      data: expect.objectContaining({
        type: "sub2api-data",
        version: 1,
        proxies: [],
      }),
    });
    expect((request.data as any).accounts[0].priority).toBe(0);
  });

  it("normalizes a CPR import endpoint behind a development proxy", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(importResponse({
        importedCount: 1,
        accountIds: ["xai-proxied"],
      }));
    const service = new CprImportService();

    const result = await service.importXaiOAuth({
      config: config("http://localhost:5173/dev/admin/accounts/import"),
      document: {
        type: "sub2api-data",
        version: 1,
        platform: "grok",
        accounts: [],
      },
    });

    expect(result).toEqual(expect.objectContaining({ ok: true }));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:5173/dev/api/admin/accounts/import");
  });

  it("imports OpenAI OAuth with current CPR token and identity fields", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(importResponse({
        importedCount: 1,
        accountIds: ["openai-oauth"],
      }));
    const service = new CprImportService();

    const result = await service.importOpenAiOAuth({
      config: config("https://cpr.example.com"),
      credential: {
        accessToken: buildJwt({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "chatgpt-account",
            chatgpt_user_id: "chatgpt-user",
          },
        }),
        refreshToken: "openai-refresh",
        idToken: "openai-id",
        accountId: "fallback-account",
        email: "openai@example.com",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      ok: true,
      provider: "openai",
      credentialKind: "oauth",
    }));
    const request = requestBody(fetchMock, 0);
    expect(request).toEqual(expect.objectContaining({
      provider: "openai",
    }));
    expect((request.data as any).accounts[0]).toEqual(expect.objectContaining({
      platform: "openai",
      type: "oauth",
      credentials: expect.objectContaining({
        accessToken: expect.any(String),
        refreshToken: "openai-refresh",
        idToken: "openai-id",
        chatgpt_account_id: "chatgpt-account",
        chatgpt_user_id: "chatgpt-user",
      }),
    }));
    const credentials = (request.data as any).accounts[0].credentials;
    expect(credentials).not.toHaveProperty("access_token");
    expect(credentials).not.toHaveProperty("refresh_token");
    expect(credentials).not.toHaveProperty("id_token");
  });

  it("imports OpenAI Agent Identity as its own CPR credential kind", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(importResponse({
        importedCount: 1,
        accountIds: ["openai-agent"],
      }));
    const service = new CprImportService();

    const result = await service.importOpenAiAgentIdentity({
      config: config("https://cpr.example.com"),
      credential: {
        agentRuntimeId: "runtime-id",
        agentPrivateKey: "private-key",
        accountId: "account-id",
        chatgptUserId: "user-id",
        email: "agent@example.com",
        planType: "plus",
        chatgptAccountIsFedramp: false,
        taskId: "task-id",
      },
    });

    expect(result).toEqual(expect.objectContaining({
      ok: true,
      provider: "openai",
      credentialKind: "agent-identity",
    }));
    const request = requestBody(fetchMock, 0);
    expect((request.data as any).accounts[0]).toEqual(expect.objectContaining({
      auth_mode: "agentIdentity",
      agent_identity: expect.objectContaining({
        agent_runtime_id: "runtime-id",
        agent_private_key: "private-key",
        account_id: "account-id",
        task_id: "task-id",
      }),
    }));
  });

  it("retries a transient account import conflict without a revision preflight", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 40901, message: "revision conflict", data: {} }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      }))
      .mockResolvedValueOnce(importResponse({
        importedCount: 1,
        accountIds: ["openai-retried"],
      }));
    const service = new CprImportService();

    const result = await service.importOpenAiOAuth({
      config: config("https://cpr.example.com"),
      credential: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        accountId: "account",
        email: "retry@example.com",
      },
    });

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestBody(fetchMock, 0)).toEqual(requestBody(fetchMock, 1));
    expect(requestBody(fetchMock, 0)).not.toHaveProperty("expectedConfigRevision");
  });
});

function config(apiUrl: string) {
  return {
    enabled: true,
    apiUrl,
    adminKey: "admin-key",
  };
}

function importResponse(data: {
  importedCount: number;
  accountIds: string[];
}): Response {
  return new Response(JSON.stringify({ code: 0, message: "ok", data }), {
    status: 201,
    headers: { "Content-Type": "application/json" },
  });
}

function requestBody(fetchMock: jest.SpyInstance, index: number): Record<string, unknown> {
  return JSON.parse(String(fetchMock.mock.calls[index]?.[1]?.body || "{}"));
}

function buildJwt(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `header.${encoded}.signature`;
}
