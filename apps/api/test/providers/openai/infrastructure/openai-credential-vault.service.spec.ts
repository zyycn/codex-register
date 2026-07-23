import { eq } from "drizzle-orm";

import { OpenAiCredentialVaultService } from "../../../../src/providers/openai/infrastructure/openai-credential-vault.service";
import { createInMemoryDb } from "../../../../src/platform/persistence/sqlite/sqlite";
import {
  accounts,
  openAiAgentIdentities,
  tokens,
} from "../../../../src/platform/persistence/sqlite/schema";

describe("OpenAiCredentialVaultService", () => {
  it("persists provider credentials through the OpenAI vault", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new OpenAiCredentialVaultService({ db } as any);

    await service.save({
      source: "openai",
      kind: "oauth",
      flowId: "codex-oauth",
      sourceAccountId: "account-1",
      runId: "run-1",
      email: "user@example.com",
      payload: {
        createdAt: "2026-07-14T00:00:00.000Z",
        accessToken: "access-token",
        refreshToken: "refresh-token",
        idToken: "id-token",
        expiresIn: 3600,
        accountId: "account-1",
      },
    });

    const stored = await db.select().from(tokens).where(eq(tokens.id, "run-1")).get();
    expect(stored).toMatchObject({
      runId: "run-1",
      email: "user@example.com",
      accountId: "account-1",
      expiresIn: 3600,
    });

    sqlite.close();
  });

  it("rejects credentials owned by another provider", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new OpenAiCredentialVaultService({ db } as any);

    await expect(service.save({
      source: "grok",
      kind: "oauth",
      flowId: "oauth-only",
      sourceAccountId: "account-1",
      runId: "run-1",
      email: "user@example.com",
      payload: {},
    })).rejects.toThrow("OpenAI 凭据类型无效");

    sqlite.close();
  });

  it("persists Agent Identity credentials without using the OAuth token table", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new OpenAiCredentialVaultService({ db } as any);

    await service.save({
      source: "openai",
      kind: "agent-identity",
      flowId: "codex-oauth",
      sourceAccountId: "account-agent",
      runId: "run-agent",
      email: "agent@example.com",
      payload: {
        createdAt: "2026-07-22T00:00:00.000Z",
        accountId: "account-agent",
        chatgptUserId: "user-agent",
        email: "agent@example.com",
        planType: "plus",
        chatgptAccountIsFedramp: false,
        agentRuntimeId: "runtime-agent",
        agentPrivateKey: "private-key-base64",
        taskId: "task-agent",
        sessionExpiresAt: "2026-07-23T00:00:00.000Z",
      },
    });

    const stored = await db
      .select()
      .from(openAiAgentIdentities)
      .where(eq(openAiAgentIdentities.runId, "run-agent"))
      .get();
    expect(stored).toMatchObject({
      accountId: "account-agent",
      chatgptUserId: "user-agent",
      agentRuntimeId: "runtime-agent",
      agentPrivateKey: "private-key-base64",
      taskId: "task-agent",
    });
    expect(JSON.parse(stored!.authJson)).toEqual({
      auth_mode: "agentIdentity",
      agent_identity: expect.objectContaining({
        agent_runtime_id: "runtime-agent",
        agent_private_key: "private-key-base64",
        task_id: "task-agent",
      }),
    });
    expect(await db.select().from(tokens).where(eq(tokens.id, "run-agent")).get()).toBeUndefined();

    sqlite.close();
  });

  it("returns full OAuth and Agent Identity delivery payloads by run", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new OpenAiCredentialVaultService({ db } as any);
    const accountBase = {
      password: "password",
      name: "Example User",
      birthdate: "1990-01-01",
      finalUrl: "https://chatgpt.com/",
      source: "openai",
      sourceAccountId: null,
      refreshTokenPresent: true,
      status: "completed",
      logsJson: "[]",
      errorText: null,
      createdAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z",
    } as const;
    await db.insert(accounts).values([
      {
        ...accountBase,
        id: "account-oauth",
        runId: "run-oauth",
        email: "oauth@example.com",
        credentialType: "oauth_refresh_token",
        credentialPresent: true,
      },
      {
        ...accountBase,
        id: "account-agent",
        runId: "run-agent-delivery",
        email: "agent@example.com",
        credentialType: "agent_identity",
        credentialPresent: true,
      },
    ]);
    await service.save({
      source: "openai",
      kind: "oauth",
      flowId: "codex-oauth",
      sourceAccountId: "account-oauth",
      runId: "run-oauth",
      email: "oauth@example.com",
      payload: {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        idToken: "id-token",
        expiresIn: 3600,
        accountId: "account-oauth",
      },
    });
    await service.save({
      source: "openai",
      kind: "agent-identity",
      flowId: "codex-oauth",
      sourceAccountId: "account-agent",
      runId: "run-agent-delivery",
      email: "agent@example.com",
      payload: {
        accountId: "account-agent",
        chatgptUserId: "user-agent",
        email: "agent@example.com",
        planType: "free",
        chatgptAccountIsFedramp: false,
        agentRuntimeId: "runtime-agent-delivery",
        agentPrivateKey: "private-key-delivery",
        taskId: null,
      },
    });

    const page = await service.listDeliveries({ pageSize: 20 });
    expect(page.total).toBe(2);
    expect(page.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ runId: "run-oauth", credentialType: "oauth_refresh_token" }),
      expect.objectContaining({ runId: "run-agent-delivery", credentialType: "agent_identity" }),
    ]));

    const oauth = await service.getDelivery("run-oauth");
    expect(oauth?.credential).toEqual(expect.objectContaining({
      auth_mode: "oauth",
      oauth: expect.objectContaining({ refresh_token: "refresh-token" }),
    }));
    const agent = await service.getDelivery("run-agent-delivery");
    expect(agent?.rawJson).toContain('"auth_mode": "agentIdentity"');
    expect(agent?.rawJson).toContain("private-key-delivery");

    sqlite.close();
  });
});
