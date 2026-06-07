import { AccountsService } from "../src/accounts/accounts.service";
import * as schema from "../src/database/schema";
import { createInMemoryDb } from "../src/database/sqlite";

const createAccount = (overrides: Record<string, any> = {}) => ({
  id: "account-1",
  runId: "run-1",
  email: "alpha@example.com",
  password: "secret",
  name: "Alpha",
  birthdate: "1990-01-01",
  finalUrl: "https://example.com",
  source: "openai-codex",
  credentialType: "oauth_refresh_token",
  credentialPresent: true,
  refreshTokenPresent: true,
  status: "completed",
  logsJson: "[]",
  errorText: null,
  createdAt: "2024-01-03T00:00:00Z",
  updatedAt: "2024-01-03T00:00:00Z",
  ...overrides,
});

describe("AccountsService.list", () => {
  it("paginates and filters accounts by search keyword", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new AccountsService({ db } as any);

    await db.insert(schema.accounts).values([
      createAccount({
        id: "account-1",
        runId: "run-1",
        email: "alpha@example.com",
        name: "Alpha",
        sub2apiStatus: "success",
        sub2apiMessage: "uploaded",
        sub2apiUpdatedAt: "2024-01-03T01:00:00Z",
        createdAt: "2024-01-03T00:00:00Z",
        updatedAt: "2024-01-03T00:00:00Z",
      }),
      createAccount({
        id: "account-2",
        runId: "run-2",
        email: "beta@example.com",
        name: "Beta",
        createdAt: "2024-01-02T00:00:00Z",
        updatedAt: "2024-01-02T00:00:00Z",
      }),
      createAccount({
        id: "account-3",
        runId: "run-3",
        email: "gamma@example.com",
        name: "Gamma",
        createdAt: "2024-01-01T00:00:00Z",
        updatedAt: "2024-01-01T00:00:00Z",
      }),
      createAccount({
        id: "account-4",
        runId: "run-4",
        email: "disabled@example.com",
        status: "disabled",
        createdAt: "2024-01-04T00:00:00Z",
        updatedAt: "2024-01-04T00:00:00Z",
      }),
    ]);
    await db.insert(schema.tokens).values({
      id: "token-1",
      runId: "run-1",
      email: "alpha@example.com",
      accessToken: "access-token",
      refreshToken: "rt_secret_123",
      idToken: "id-token",
      expiresIn: 3600,
      accountId: "remote-account-1",
      createdAt: "2024-01-03T00:10:00Z",
    });
    await db.insert(schema.smsActivationBindings).values({
      id: "sms-binding-1",
      provider: "herosms",
      activationId: "activation-1",
      phoneNumber: "818024696504",
      email: "alpha@example.com",
      runId: "run-1",
      accountId: "remote-account-1",
      tokenPresent: true,
      status: "completed",
      round: 1,
      createdAt: "2024-01-03T00:20:00Z",
      updatedAt: "2024-01-03T00:20:00Z",
    });

    const firstPage = await service.list({ page: 1, pageSize: 2 });
    expect(firstPage.total).toBe(3);
    expect(firstPage.totalPages).toBe(2);
    expect(firstPage.items.map((account) => account.id)).toEqual(["account-1", "account-2"]);

    const secondPage = await service.list({ page: 2, pageSize: 2 });
    expect(secondPage.items.map((account) => account.id)).toEqual(["account-3"]);

    const searchResult = await service.list({ page: 1, pageSize: 10, search: "BETA" });
    expect(searchResult.total).toBe(1);
    expect(searchResult.totalPages).toBe(1);
    expect(searchResult.items.map((account) => account.id)).toEqual(["account-2"]);
    expect(firstPage.items.some((account) => account.id === "account-4")).toBe(false);
    expect(firstPage.items[0]?.sub2apiStatus).toBe("success");
    expect(firstPage.items[0]?.sub2apiMessage).toBe("uploaded");
    expect(firstPage.items[0]?.sub2apiUpdatedAt).toBe("2024-01-03T01:00:00Z");
    expect(firstPage.items[0]?.source).toBe("openai-codex");
    expect(firstPage.items[0]?.credentialType).toBe("oauth_refresh_token");
    expect(firstPage.items[0]?.credentialPresent).toBe(true);
    expect(firstPage.items[0]?.password).toBe("secret");
    expect(firstPage.items[0]?.phoneNumber).toBe("818024696504");
    expect(firstPage.items[0]?.refreshToken).toBe("rt_secret_123");
    expect(firstPage.items[0]).not.toHaveProperty("logsJson");
    expect(firstPage.items[0]).not.toHaveProperty("birthdate");

    sqlite.close();
  });

  it("does not expose refresh tokens for non-OpenAI OAuth accounts", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new AccountsService({ db } as any);

    await db.insert(schema.accounts).values([
      createAccount({
        id: "account-grok",
        runId: "run-grok",
        email: "grok@example.com",
        source: "grok",
        credentialType: "grok_sso_cookie",
        credentialPresent: true,
        refreshTokenPresent: false,
      }),
      createAccount({
        id: "account-openai",
        runId: "run-openai",
        email: "openai@example.com",
        source: "openai-codex",
        credentialType: "oauth_refresh_token",
      }),
    ]);
    await db.insert(schema.tokens).values([
      {
        id: "token-grok",
        runId: "run-grok",
        email: "grok@example.com",
        accessToken: "grok-access",
        refreshToken: "grok-should-not-leak",
        idToken: "grok-id",
        expiresIn: 3600,
        accountId: "grok-account",
        createdAt: "2024-01-03T00:10:00Z",
      },
      {
        id: "token-openai",
        runId: "run-openai",
        email: "openai@example.com",
        accessToken: "openai-access",
        refreshToken: "openai-refresh",
        idToken: "openai-id",
        expiresIn: 3600,
        accountId: "openai-account",
        createdAt: "2024-01-03T00:10:00Z",
      },
    ]);

    const page = await service.list({ page: 1, pageSize: 10 });
    const grok = page.items.find((account) => account.id === "account-grok");
    const openai = page.items.find((account) => account.id === "account-openai");

    expect(grok?.refreshToken).toBeNull();
    expect(openai?.refreshToken).toBe("openai-refresh");

    sqlite.close();
  });
});

describe("AccountsService.exportSub2ApiAccounts", () => {
  it("exports selected account tokens in import JSON format", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new AccountsService({ db } as any);

    await db.insert(schema.accounts).values([
      createAccount({
        id: "account-1",
        runId: "run-1",
        email: "alpha@example.com",
        name: "Alpha",
        createdAt: "2024-01-01T00:00:00Z",
        updatedAt: "2024-01-01T00:00:00Z",
      }),
      createAccount({
        id: "account-2",
        runId: "run-2",
        email: "beta@example.com",
        name: "Beta",
        createdAt: "2024-01-02T00:00:00Z",
        updatedAt: "2024-01-02T00:00:00Z",
      }),
      createAccount({
        id: "account-3",
        runId: "run-3",
        email: "missing-token@example.com",
        name: "Missing",
        createdAt: "2024-01-03T00:00:00Z",
        updatedAt: "2024-01-03T00:00:00Z",
      }),
      createAccount({
        id: "account-grok",
        runId: "run-grok",
        email: "grok@example.com",
        name: "Grok",
        source: "grok",
        credentialType: "grok_sso_cookie",
        credentialPresent: true,
        refreshTokenPresent: false,
        createdAt: "2024-01-03T00:30:00Z",
        updatedAt: "2024-01-03T00:30:00Z",
      }),
      createAccount({
        id: "account-4",
        runId: "run-4",
        email: "disabled@example.com",
        name: "Disabled",
        status: "disabled",
        createdAt: "2024-01-04T00:00:00Z",
        updatedAt: "2024-01-04T00:00:00Z",
      }),
    ]);
    await db.insert(schema.tokens).values([
      {
        id: "token-1",
        runId: "run-1",
        email: "alpha@example.com",
        accessToken: "access-alpha",
        refreshToken: "refresh-alpha",
        idToken: "id-alpha",
        expiresIn: 3600,
        accountId: "remote-account-1",
        createdAt: "2024-01-01T00:10:00Z",
      },
      {
        id: "token-2",
        runId: "run-2",
        email: "beta@example.com",
        accessToken: "access-beta",
        refreshToken: "refresh-beta",
        idToken: "id-beta",
        expiresIn: 3600,
        accountId: "remote-account-2",
        createdAt: "2024-01-02T00:10:00Z",
      },
      {
        id: "token-4",
        runId: "run-4",
        email: "disabled@example.com",
        accessToken: "access-disabled",
        refreshToken: "refresh-disabled",
        idToken: "id-disabled",
        expiresIn: 3600,
        accountId: "remote-account-4",
        createdAt: "2024-01-04T00:10:00Z",
      },
    ]);

    const exported = await service.exportSub2ApiAccounts([
      "account-2",
      "account-1",
      "account-2",
      "missing-account",
      "account-3",
      "account-grok",
      "account-4",
    ]);

    expect(exported).toEqual({
      accounts: [
        {
          token: "access-beta",
          refreshToken: "refresh-beta",
          label: "beta@example.com",
        },
        {
          token: "access-alpha",
          refreshToken: "refresh-alpha",
          label: "alpha@example.com",
        },
      ],
    });

    sqlite.close();
  });

  it("returns an empty import JSON payload when no ids are selected", async () => {
    const { sqlite, db } = createInMemoryDb();
    const service = new AccountsService({ db } as any);

    await expect(service.exportSub2ApiAccounts([])).resolves.toEqual({ accounts: [] });

    sqlite.close();
  });
});
