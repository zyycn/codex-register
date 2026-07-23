import {
  createPrivateKey,
  createPublicKey,
  verify,
} from "node:crypto";

import {
  fetchOpenAiChatGptSession,
  registerOpenAiAgentIdentity,
} from "../../../../src/providers/openai/automation/agent-identity";

describe("OpenAI Agent Identity", () => {
  it("reads the authenticated ChatGPT session from the browser", async () => {
    const accessToken = createSessionToken();
    const get = jest.fn().mockResolvedValue({
      status: () => 200,
      json: async () => ({
        sessionToken: accessToken,
        expires: "2026-07-23T00:00:00.000Z",
      }),
    });

    const session = await fetchOpenAiChatGptSession({
      page: {
        context: () => ({ request: { get } }),
        __assertNotStopped: jest.fn(),
      } as any,
    });

    expect(get).toHaveBeenCalledWith(
      "https://chatgpt.com/api/auth/session",
      expect.objectContaining({ headers: { accept: "application/json" } }),
    );
    expect(session).toEqual({
      accessToken,
      expiresAt: "2026-07-23T00:00:00.000Z",
    });
  });

  it("prefers the access token when sessionToken is opaque", async () => {
    const accessToken = createSessionToken();
    const get = jest.fn().mockResolvedValue({
      status: () => 200,
      json: async () => ({
        accessToken,
        sessionToken: "opaque.session.token.with.extra.parts",
        expires: "2026-07-23T00:00:00.000Z",
      }),
    });

    await expect(fetchOpenAiChatGptSession({
      page: {
        context: () => ({ request: { get } }),
        __assertNotStopped: jest.fn(),
      } as any,
    })).resolves.toEqual({
      accessToken,
      expiresAt: "2026-07-23T00:00:00.000Z",
    });
  });

  it("registers the agent and task with a verifiable Ed25519 signature", async () => {
    const accessToken = createSessionToken();
    const requests: Array<{ url: string; options: RequestInit }> = [];
    const fetchImpl = jest.fn(async (url: string | URL | Request, options?: RequestInit) => {
      requests.push({ url: String(url), options: options ?? {} });
      if (String(url).endsWith("/v1/agent/register")) {
        return new Response(JSON.stringify({ agent_runtime_id: "runtime-1" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ task_id: "task-1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const result = await registerOpenAiAgentIdentity({
      session: {
        accessToken,
        expiresAt: "2026-07-23T00:00:00.000Z",
      },
      authApiBase: "https://auth.example/api/accounts",
      fetchImpl: fetchImpl as typeof fetch,
      now: () => new Date("2026-07-22T01:02:03.456Z"),
    });

    expect(result).toMatchObject({
      agentRuntimeId: "runtime-1",
      accountId: "account-1",
      chatgptUserId: "user-1",
      email: "agent@example.com",
      planType: "plus",
      taskId: "task-1",
    });
    expect(requests).toHaveLength(2);
    expect(requests[0].options.headers).toEqual(expect.objectContaining({
      authorization: `Bearer ${accessToken}`,
    }));
    const agentRequest = JSON.parse(String(requests[0].options.body));
    expect(agentRequest.agent_public_key).toMatch(/^ssh-ed25519 /);
    expect(agentRequest.capabilities).toEqual(["responsesapi"]);

    const taskRequest = JSON.parse(String(requests[1].options.body));
    expect(taskRequest.timestamp).toBe("2026-07-22T01:02:03Z");
    const privateKey = createPrivateKey({
      key: Buffer.from(result.agentPrivateKey, "base64"),
      format: "der",
      type: "pkcs8",
    });
    const publicKey = createPublicKey(privateKey.export({ format: "pem", type: "pkcs8" }).toString());
    expect(verify(
      null,
      Buffer.from(`runtime-1:${taskRequest.timestamp}`),
      publicKey,
      Buffer.from(taskRequest.signature, "base64"),
    )).toBe(true);
  });

  it("rejects sessions that do not identify an account and user", async () => {
    await expect(registerOpenAiAgentIdentity({
      session: {
        accessToken: createJwt({}),
        expiresAt: "",
      },
      fetchImpl: jest.fn() as unknown as typeof fetch,
    })).rejects.toThrow("缺少 chatgpt_account_id 或 chatgpt_user_id");
  });
});

function createSessionToken(): string {
  return createJwt({
    "https://api.openai.com/auth": {
      chatgpt_account_id: "account-1",
      chatgpt_user_id: "user-1",
      chatgpt_plan_type: "plus",
      chatgpt_account_is_fedramp: false,
    },
    "https://api.openai.com/profile": {
      email: "agent@example.com",
    },
  });
}

function createJwt(payload: Record<string, unknown>): string {
  return [
    Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url"),
    Buffer.from(JSON.stringify(payload)).toString("base64url"),
    "signature",
  ].join(".");
}
