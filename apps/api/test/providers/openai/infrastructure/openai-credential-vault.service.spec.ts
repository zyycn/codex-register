import { eq } from "drizzle-orm";

import { OpenAiCredentialVaultService } from "../../../../src/providers/openai/infrastructure/openai-credential-vault.service";
import { createInMemoryDb } from "../../../../src/platform/persistence/sqlite/sqlite";
import { tokens } from "../../../../src/platform/persistence/sqlite/schema";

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
});
