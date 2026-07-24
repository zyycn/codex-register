import { eq } from "drizzle-orm";

import { createInMemoryDb } from "../../../../src/platform/persistence/sqlite/sqlite";
import {
  grokAccounts,
  grokAccountRuns,
  grokLoginCredentials,
  grokOAuthCredentials,
  grokSsoCredentials,
  runs,
} from "../../../../src/platform/persistence/sqlite/schema";
import { parseGrokAccountsCli } from "../../../../src/providers/grok/application/accounts-cli.parser";
import { GrokAccountPoolService } from "../../../../src/providers/grok/application/grok-account-pool.service";
import { GrokAccountRepository } from "../../../../src/providers/grok/infrastructure/persistence/grok-account.repository";

function createService() {
  const handle = createInMemoryDb();
  const repository = new GrokAccountRepository({ db: handle.db } as any);
  const service = new GrokAccountPoolService(repository);
  return { handle, service };
}

describe("GrokAccountPoolService", () => {
  it("parses accounts_cli records without exposing malformed lines", () => {
    expect(parseGrokAccountsCli([
      "# comment",
      "alice@example.com----password-a----sso-a",
      "bob@example.com----password-b",
      "bad-line",
    ].join("\n"))).toEqual({
      items: [
        { email: "alice@example.com", password: "password-a", ssoCookie: "sso-a" },
        { email: "bob@example.com", password: "password-b", ssoCookie: "" },
      ],
      skipped: 1,
    });
  });

  it("lists the most recently updated accounts first", async () => {
    const { handle, service } = createService();
    await service.importAccounts([
      { email: "older@example.com", password: "password-a" },
      { email: "newer@example.com", password: "password-b" },
    ]);
    const accounts = handle.db.select().from(grokAccounts).all();
    handle.db.update(grokAccounts).set({ updatedAt: "2026-07-14T00:01:00.000Z" })
      .where(eq(grokAccounts.email, "older@example.com")).run();
    handle.db.update(grokAccounts).set({ updatedAt: "2026-07-14T00:02:00.000Z" })
      .where(eq(grokAccounts.email, "newer@example.com")).run();

    const page = await service.list();

    expect(page.items.map((item) => item.email)).toEqual([
      "newer@example.com",
      "older@example.com",
    ]);
    expect(accounts).toHaveLength(2);
    handle.sqlite.close();
  });

  it("sorts by the newest credential component update", async () => {
    const { handle, service } = createService();
    await service.importAccounts([
      { email: "password-new@example.com", password: "password-a" },
      { email: "oauth-new@example.com", password: "password-b" },
    ]);
    const rows = handle.db.select().from(grokAccounts).all();
    const passwordNew = rows.find((row) => row.email === "password-new@example.com")!;
    const oauthNew = rows.find((row) => row.email === "oauth-new@example.com")!;
    handle.db.update(grokAccounts).set({ updatedAt: "2026-07-14T00:01:00.000Z" })
      .where(eq(grokAccounts.id, passwordNew.id)).run();
    handle.db.update(grokAccounts).set({ updatedAt: "2026-07-14T00:01:00.000Z" })
      .where(eq(grokAccounts.id, oauthNew.id)).run();
    handle.db.update(grokLoginCredentials).set({ updatedAt: "2026-07-14T00:02:00.000Z" })
      .where(eq(grokLoginCredentials.accountId, passwordNew.id)).run();
    handle.db.update(grokLoginCredentials).set({ updatedAt: "2026-07-14T00:01:00.000Z" })
      .where(eq(grokLoginCredentials.accountId, oauthNew.id)).run();
    handle.db.insert(grokOAuthCredentials).values({
      accountId: oauthNew.id,
      runId: "run-sort-oauth",
      email: oauthNew.email,
      accessToken: "access",
      refreshToken: "refresh",
      idToken: "id",
      tokenType: "Bearer",
      expiresIn: 21600,
      expiresAt: "2026-07-15T00:00:00Z",
      clientId: "client",
      scope: "scope",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
      headersJson: "{}",
      createdAt: "2026-07-14T00:01:00.000Z",
      updatedAt: "2026-07-14T00:03:00.000Z",
    }).run();

    const page = await service.list();

    expect(page.items.slice(0, 2).map((item) => item.email)).toEqual([
      "oauth-new@example.com",
      "password-new@example.com",
    ]);
    handle.sqlite.close();
  });

  it("stores credentials directly while returning a redacted list", async () => {
    const { handle, service } = createService();
    const imported = await service.importAccounts([{
      email: "Alice@Example.com",
      password: "password-secret",
      ssoCookie: "sso-secret",
    }]);
    expect(imported).toEqual({ imported: 1, updated: 0, skipped: 0, total: 1 });

    const account = handle.db.select().from(grokAccounts).get()!;
    const login = handle.db.select().from(grokLoginCredentials).get()!;
    const sso = handle.db.select().from(grokSsoCredentials).get()!;
    expect(login.password).toBe("password-secret");
    expect(sso.ssoCookie).toBe("sso-secret");

    expect(await service.list()).toEqual(expect.objectContaining({
      items: [expect.objectContaining({
        id: account.id,
        email: "alice@example.com",
        apiAccessStatus: "unchecked",
        apiAccessMessage: null,
        apiAccessTestedAt: null,
        passwordPresent: true,
        ssoPresent: true,
        oauthPresent: false,
      })],
    }));
    expect(JSON.stringify(await service.list())).not.toContain("password-secret");
    expect(JSON.stringify(await service.list())).not.toContain("sso-secret");
    handle.sqlite.close();
  });

  it("claims each account once and releases failed attempts safely", async () => {
    const { handle, service } = createService();
    await service.importAccounts([{
      email: "claim@example.com",
      password: "password-secret",
      ssoCookie: "sso-secret",
    }]);

    const claimed = await service.claimNextAccount("run-1");
    expect(claimed).toEqual(expect.objectContaining({
      email: "claim@example.com",
      password: "password-secret",
      ssoCookie: "sso-secret",
    }));
    expect(await service.claimNextAccount("run-2")).toBeNull();
    expect(await service.releaseClaim(claimed!.id, "wrong-run")).toBe(false);
    expect(await service.releaseClaim(claimed!.id, "run-1")).toBe(true);
    expect(await service.claimNextAccount("run-2")).not.toBeNull();
    handle.sqlite.close();
  });

  it("disables a claimed account instead of returning it to the pool", async () => {
    const { handle, service } = createService();
    await service.importAccounts([{
      email: "blocked@example.com",
      password: "password-secret",
    }]);

    const claimed = await service.claimNextAccount("run-blocked");

    expect(await service.disableClaim(claimed!.id, "wrong-run")).toBe(false);
    expect(await service.disableClaim(claimed!.id, "run-blocked")).toBe(true);
    expect((await service.list({ search: "blocked@example.com" })).items[0]).toEqual(expect.objectContaining({
      availability: "disabled",
    }));
    expect(await service.claimNextAccount("run-next")).toBeNull();
    handle.sqlite.close();
  });

  it("releases a claimed account when its registration run is terminal", async () => {
    const { handle, service } = createService();
    await service.importAccounts([{
      email: "orphan@example.com",
      password: "password-secret",
    }]);
    const claimed = await service.claimNextAccount("run-terminal");
    const now = new Date().toISOString();

    handle.db.insert(runs).values({
      id: "run-terminal",
      jobId: null,
      status: "failed",
      startedAt: now,
      finishedAt: now,
      email: "orphan@example.com",
      finalUrl: null,
      artifactsDir: "/tmp/run-terminal",
      browserJson: "{}",
      resultJson: null,
      errorText: "stopped",
      logsJson: "[]",
    }).run();

    const page = await service.list({ search: "orphan@example.com" });

    expect(claimed).not.toBeNull();
    expect(page.items[0]?.availability).toBe("available");
    handle.sqlite.close();
  });

  it("persists one current OAuth credential per domain account", async () => {
    const { handle, service } = createService();
    await service.importAccounts([{
      email: "oauth@example.com",
      password: "password-secret",
      ssoCookie: "sso-secret",
    }]);
    const account = handle.db.select().from(grokAccounts).get()!;

    await service.saveOAuthCredential({
      accountId: account.id,
      runId: "run-oauth",
      flowId: "oauth-only",
      runStatus: "completed",
      startedAt: "2026-07-14T00:00:00Z",
      finishedAt: "2026-07-14T00:01:00Z",
      errorText: null,
      email: account.email,
      password: "password-secret",
      ssoCookie: "sso-secret",
      accessToken: "access-secret",
      refreshToken: "refresh-secret",
      idToken: "id-secret",
      tokenType: "Bearer",
      expiresIn: 21600,
      expiresAt: "2026-07-15T00:00:00Z",
      clientId: "client-id",
      scope: "scope",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
      headers: { "x-grok-client-version": "0.2.93" },
    });

    const raw = handle.db.select().from(grokOAuthCredentials)
      .where(eq(grokOAuthCredentials.accountId, account.id)).get()!;
    expect(raw.accessToken).toBe("access-secret");
    expect(raw.refreshToken).toBe("refresh-secret");
    expect(handle.db.select().from(grokAccountRuns).get()).toEqual(expect.objectContaining({
      runId: "run-oauth",
      accountId: account.id,
      flowId: "oauth-only",
      status: "completed",
    }));
    expect(await service.findOAuthCredentialByRunId("run-oauth")).toEqual(expect.objectContaining({
      accessToken: "access-secret",
      refreshToken: "refresh-secret",
      idToken: "id-secret",
    }));
    expect(handle.db.select().from(grokAccounts).get()?.availability).toBe("available");

    await service.updateApiAccessStatus(account.id, {
      status: "no-permission",
      message: "Grok Responses API returned 403: permission-denied",
    });
    expect(await service.list({ search: account.email })).toEqual(expect.objectContaining({
      items: [expect.objectContaining({
        apiAccessStatus: "no-permission",
        apiAccessMessage: "Grok Responses API returned 403: permission-denied",
        apiAccessTestedAt: expect.any(String),
      })],
    }));
    handle.sqlite.close();
  });
});
