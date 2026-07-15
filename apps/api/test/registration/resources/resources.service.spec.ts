import { eq } from "drizzle-orm";
import { fetch as undiciFetch } from "undici";

import { createInMemoryDb } from "../../../src/platform/persistence/sqlite/sqlite";
import { accounts, mailboxPoolEntries } from "../../../src/platform/persistence/sqlite/schema";
import { RegistrationResourcesService } from "../../../src/registration/resources/registration-resources.service";

jest.mock("undici", () => ({
  fetch: jest.fn(),
}));

const mockedFetch = jest.mocked(undiciFetch);

function privacyPortalResponse(payload: unknown, options: {
  status?: number;
  headers?: Record<string, string>;
} = {}) {
  const status = options.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    text: jest.fn(async () => JSON.stringify(payload)),
    headers: {
      get: jest.fn((key: string) => {
        const normalizedKey = String(key || "").toLowerCase();
        const header = Object.entries(options.headers ?? {})
          .find(([name]) => name.toLowerCase() === normalizedKey);
        return header?.[1] ?? null;
      }),
    },
  } as any;
}

describe("RegistrationResourcesService", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  function createService(sub2api: object = {}) {
    const handle = createInMemoryDb();
    const drizzle = { db: handle.db } as any;
    const resources = new RegistrationResourcesService(drizzle, sub2api as any);
    return { handle, resources };
  }

  it("keeps mailbox resource state independent from historical accounts", async () => {
    const { handle, resources } = createService();
    await resources.createMailboxPoolEntry({ email: "pool-a@example.com" });
    await handle.db.insert(accounts).values({
      id: "acc-1",
      runId: "run-1",
      email: "pool-a@example.com",
      password: "x",
      name: "Test",
      birthdate: "1999-01-01",
      finalUrl: "https://chatgpt.com",
      refreshTokenPresent: true,
      status: "completed",
      logsJson: "[]",
      errorText: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const mailbox = (await resources.listMailboxPoolEntries()).items[0];
    expect(mailbox?.status).toBe("active");
    expect(mailbox?.lastUsedAt).toBeNull();

    const mail = await resources.applyMailInventory({
      provider: "mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    });
    expect(mail.mailPoolEmail).toBe("pool-a@example.com");
  });

  it("builds runtime inventory mail fields from active resources", async () => {
    const { resources } = createService();
    await resources.createMailboxPoolEntry({ email: "pool-a@example.com" });

    const mail = await resources.applyMailInventory({
      provider: "mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    });

    expect(mail.mailPoolEmail).toBe("pool-a@example.com");
  });

  it("orders runtime inventory by mailbox entry created time instead of email", async () => {
    const { handle, resources } = createService();
    await resources.createMailboxPoolEntries([
      { email: "z-last@example.com" },
      { email: "a-first@example.com" },
    ]);
    await handle.db
      .update(mailboxPoolEntries)
      .set({
        createdAt: "2026-04-16T05:22:21.000Z",
        updatedAt: "2026-04-16T05:22:21.000Z",
      })
      .where(eq(mailboxPoolEntries.email, "z-last@example.com"));
    await handle.db
      .update(mailboxPoolEntries)
      .set({
        createdAt: "2026-04-16T05:22:22.000Z",
        updatedAt: "2026-04-16T05:22:22.000Z",
      })
      .where(eq(mailboxPoolEntries.email, "a-first@example.com"));

    const mail = await resources.applyMailInventory({
      provider: "mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    });

    expect(mail.mailPoolEmail).toBe("z-last@example.com\na-first@example.com");
  });

  it("reuses an existing mailbox entry when the email already exists", async () => {
    const { resources } = createService();

    const first = await resources.createMailboxPoolEntry({ email: "pool-a@example.com", note: "first" });
    const second = await resources.createMailboxPoolEntry({ email: "pool-a@example.com", note: "second" });
    const mailboxes = await resources.listMailboxPoolEntries();

    expect(first.id).toBe(second.id);
    expect(mailboxes.items).toHaveLength(1);
    expect(mailboxes.items[0]?.email).toBe("pool-a@example.com");
  });

  it("keeps duplicate OAuth mailbox entries and exports entry ids to runtime inventory", async () => {
    const { resources } = createService();

    const created = await resources.createOAuthMailboxPoolEntries([
      { email: "oauth@example.com", note: "first account" },
      { email: "oauth@example.com", note: "second account" },
    ]);
    const mailboxes = await resources.listOAuthMailboxPoolEntries();
    const mail = await resources.applyMailInventory({
      provider: "oauth-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    });
    const inventory = mail.mailPoolEmail
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));

    expect(created).toHaveLength(2);
    expect(created[0]?.id).not.toBe(created[1]?.id);
    expect(mailboxes.items).toHaveLength(2);
    expect(inventory).toHaveLength(2);
    expect(inventory).toEqual(expect.arrayContaining([
      { id: created[0]?.id, email: "oauth@example.com" },
      { id: created[1]?.id, email: "oauth@example.com" },
    ]));
  });

  it("exports selected Sub2API errored account email to runtime inventory without local edits", async () => {
    const sub2api = {
      listErroredOAuthAccounts: jest.fn().mockResolvedValue({
        items: [
          {
            id: 42,
            email: "recover@example.com",
            status: "error",
            errorMessage: "429 Resource has been exhausted",
            updatedAt: "2026-05-27T10:00:00Z",
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      }),
    };
    const { resources } = createService(sub2api);

    const mail = await resources.applyMailInventory({
      provider: "sub2api-error-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    }, {
      sub2api: {
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      },
      sub2apiAccountId: 42,
    });

    expect(mail.mailPoolEmail).toBe(JSON.stringify({
      id: "sub2api:42",
      email: "recover@example.com",
    }));
    expect(sub2api.listErroredOAuthAccounts).toHaveBeenCalledWith({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      page: 1,
      pageSize: 100,
    });
  });

  it("reports a missing selected Sub2API recovery account without falling back to local mailbox pool exhaustion", async () => {
    const sub2api = {
      listErroredOAuthAccounts: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      }),
    };
    const { resources } = createService(sub2api);

    await expect(resources.applyMailInventory({
      provider: "sub2api-error-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    }, {
      sub2api: {
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      },
      sub2apiAccountId: 42,
    })).rejects.toThrow("Sub2API 异常账号 #42 不可用，跳过恢复");
  });

  it("exports the first Sub2API errored account for scheduled recovery jobs", async () => {
    const sub2api = {
      listErroredOAuthAccounts: jest.fn().mockResolvedValue({
        items: [
          {
            id: 51,
            email: "first-error@example.com",
            status: "error",
            errorMessage: "refresh token reused",
            updatedAt: "2026-05-27T10:00:00Z",
          },
          {
            id: 52,
            email: "second-error@example.com",
            status: "error",
            errorMessage: "token revoked",
            updatedAt: "2026-05-27T09:00:00Z",
          },
        ],
        total: 2,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      }),
    };
    const { resources } = createService(sub2api);

    const mail = await resources.applyMailInventory({
      provider: "sub2api-error-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    }, {
      sub2api: {
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      },
    });

    expect(mail.mailPoolEmail).toBe(JSON.stringify({
      id: "sub2api:51",
      email: "first-error@example.com",
    }));
    expect(sub2api.listErroredOAuthAccounts).toHaveBeenCalledWith({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      page: 1,
      pageSize: 100,
    });
  });

  it("keeps disabled Sub2API errored accounts in the list but skips them for runtime inventory", async () => {
    const sub2api = {
      listErroredOAuthAccounts: jest.fn().mockResolvedValue({
        items: [
          {
            id: 51,
            email: "first-error@example.com",
            status: "error",
            errorMessage: "429 Resource has been exhausted",
            updatedAt: "2026-05-27T10:00:00Z",
          },
          {
            id: 52,
            email: "second-error@example.com",
            status: "error",
            errorMessage: "token revoked",
            updatedAt: "2026-05-27T09:00:00Z",
          },
        ],
        total: 2,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      }),
    };
    const { resources } = createService(sub2api);

    await resources.markSub2ApiErrorAccountDisabled({
      accountId: 51,
      email: "first-error@example.com",
      reason: "429 Resource has been exhausted",
    });

    const listed = await resources.listSub2ApiErrorMailboxEntries({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      page: 1,
      pageSize: 20,
    });
    const scheduledMail = await resources.applyMailInventory({
      provider: "sub2api-error-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    }, {
      sub2api: {
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      },
    });
    const selectedDisabledMail = resources.applyMailInventory({
      provider: "sub2api-error-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    }, {
      sub2api: {
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      },
      sub2apiAccountId: 51,
    });

    expect(listed.items).toEqual([
      expect.objectContaining({
        id: 51,
        disabled: true,
        disabledReason: "429 Resource has been exhausted",
        disabledAt: expect.any(String),
      }),
      expect.objectContaining({
        id: 52,
        disabled: false,
        disabledReason: null,
        disabledAt: null,
      }),
    ]);
    expect(scheduledMail.mailPoolEmail).toBe(JSON.stringify({
      id: "sub2api:52",
      email: "second-error@example.com",
    }));
    await expect(selectedDisabledMail).rejects.toThrow("Sub2API 异常账号 #51 不可用，跳过恢复");

    await resources.markSub2ApiErrorAccountEnabled(51);
    const selectedRestoredMail = await resources.applyMailInventory({
      provider: "sub2api-error-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    }, {
      sub2api: {
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      },
      sub2apiAccountId: 51,
    });

    expect(selectedRestoredMail.mailPoolEmail).toBe(JSON.stringify({
      id: "sub2api:51",
      email: "first-error@example.com",
    }));
  });

  it("marks a phone-required Sub2API errored account remotely without local disable", async () => {
    const sub2api = {
      markAccountPhoneVerification: jest.fn().mockResolvedValue({ ok: true }),
    };
    const { resources } = createService(sub2api);

    await resources.markSub2ApiErrorAccountDisabled({
      accountId: 51,
      email: "first-error@example.com",
      reason: "old local disable",
    });

    const result = await resources.markSub2ApiErrorAccountPhoneVerification({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      accountId: 51,
      email: "first-error@example.com",
    });
    const enabled = await resources.markSub2ApiErrorAccountEnabled(51);

    expect(result).toEqual({ ok: true });
    expect(sub2api.markAccountPhoneVerification).toHaveBeenCalledWith({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      accountId: 51,
    });
    expect(enabled).toBe(false);
  });

  it("continues past disabled Sub2API errored accounts when selecting scheduled recovery inventory", async () => {
    const sub2api = {
      listErroredOAuthAccounts: jest.fn().mockImplementation(async (options: { page?: number }) => {
        if (options.page === 2) {
          return {
            items: [
              {
                id: 52,
                email: "second-error@example.com",
                status: "error",
                errorMessage: "token revoked",
                updatedAt: "2026-05-27T09:00:00Z",
              },
            ],
            total: 2,
            page: 2,
            pageSize: 100,
            totalPages: 2,
          };
        }
        return {
          items: [
            {
              id: 51,
              email: "first-error@example.com",
              status: "error",
              errorMessage: "429 Resource has been exhausted",
              updatedAt: "2026-05-27T10:00:00Z",
            },
          ],
          total: 2,
          page: 1,
          pageSize: 100,
          totalPages: 2,
        };
      }),
    };
    const { resources } = createService(sub2api);

    await resources.markSub2ApiErrorAccountDisabled({
      accountId: 51,
      email: "first-error@example.com",
      reason: "429 Resource has been exhausted",
    });

    const mail = await resources.applyMailInventory({
      provider: "sub2api-error-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    }, {
      sub2api: {
        apiUrl: "https://sub2api.example.com",
        apiKey: "secret",
      },
    });

    expect(mail.mailPoolEmail).toBe(JSON.stringify({
      id: "sub2api:52",
      email: "second-error@example.com",
    }));
    expect(sub2api.listErroredOAuthAccounts).toHaveBeenCalledWith({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      page: 2,
      pageSize: 100,
    });
  });

  it("lists distinct available Sub2API errored accounts for recovery batches", async () => {
    const sub2api = {
      listErroredOAuthAccounts: jest.fn().mockImplementation(async (options: { page?: number }) => {
        if (options.page === 2) {
          return {
            items: [
              {
                id: 53,
                email: "third-error@example.com",
                status: "error",
                errorMessage: "token revoked",
                updatedAt: "2026-05-27T08:00:00Z",
              },
            ],
            total: 3,
            page: 2,
            pageSize: 100,
            totalPages: 2,
          };
        }
        return {
          items: [
            {
              id: 51,
              email: "first-error@example.com",
              status: "error",
              errorMessage: "429 Resource has been exhausted",
              updatedAt: "2026-05-27T10:00:00Z",
            },
            {
              id: 52,
              email: "second-error@example.com",
              status: "error",
              errorMessage: "token revoked",
              updatedAt: "2026-05-27T09:00:00Z",
            },
          ],
          total: 3,
          page: 1,
          pageSize: 100,
          totalPages: 2,
        };
      }),
    };
    const { resources } = createService(sub2api);

    await resources.markSub2ApiErrorAccountDisabled({
      accountId: 51,
      email: "first-error@example.com",
      reason: "429 Resource has been exhausted",
    });

    const accounts = await resources.listSub2ApiErrorRecoveryAccounts({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      limit: 2,
    });

    expect(accounts.map(account => account.id)).toEqual([52, 53]);
    expect(sub2api.listErroredOAuthAccounts).toHaveBeenCalledWith({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
      page: 2,
      pageSize: 100,
    });
  });

  it("marks only the selected OAuth mailbox entry as used", async () => {
    const { resources } = createService();
    const [first, second] = await resources.createOAuthMailboxPoolEntries([
      { email: "oauth@example.com" },
      { email: "oauth@example.com" },
    ]);

    await resources.markOAuthMailboxPoolEntryUsedById(first!.id);
    const mail = await resources.applyMailInventory({
      provider: "oauth-mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    });
    const inventory = mail.mailPoolEmail
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));

    expect(inventory).toEqual([{ id: second?.id, email: "oauth@example.com" }]);
  });

  it("imports mailbox entries in bulk and keeps optional notes", async () => {
    const { resources } = createService();

    const created = await resources.createMailboxPoolEntries([
      { email: "pool-a@example.com", note: "alpha" },
      { email: "pool-b@example.com" },
      { email: "pool-a@example.com", note: "duplicate" },
    ]);
    const paged = await resources.listMailboxPoolEntries({ page: 1, pageSize: 20 });

    expect(created).toHaveLength(3);
    expect(paged.items).toHaveLength(2);
    expect(paged.items[0]).toEqual(expect.objectContaining({
      email: "pool-b@example.com",
      createdAt: expect.any(String),
    }));
    expect(paged.items[1]).toEqual(expect.objectContaining({
      email: "pool-a@example.com",
      note: "alpha",
    }));
  });

  it("generates Privacy Portal mailboxes with authorization and refresh token", async () => {
    const { resources } = createService();
    mockedFetch
      .mockResolvedValueOnce(privacyPortalResponse(
        { address: "Alpha.One@pportal.io" },
        { headers: { "x-pp-at": "next-access", "x-pp-rt": "next-refresh" } },
      ))
      .mockResolvedValueOnce(privacyPortalResponse(
        { data: { value: "Alpha.One@pportal.io" } },
        { headers: { "x-pp-at": "created-access", "x-pp-rt": "created-refresh" } },
      ))
      .mockResolvedValueOnce(privacyPortalResponse({ address: "beta.two@pportal.io" }))
      .mockResolvedValueOnce(privacyPortalResponse({ data: { value: "beta.two@pportal.io" } }));

    await expect(resources.generatePrivacyPortalMailboxes({
      authorization: "Bearer first-access",
      refreshToken: "first-refresh",
      count: 2,
    })).resolves.toEqual([
      { email: "alpha.one@pportal.io" },
      { email: "beta.two@pportal.io" },
    ]);

    expect(mockedFetch).toHaveBeenNthCalledWith(1, "https://api.privacyportal.org/email-relay/addresses/new", expect.objectContaining({
      method: "GET",
      headers: expect.objectContaining({
        Authorization: "Bearer first-access",
        "X-PP-RT": "first-refresh",
      }),
    }));
    expect(mockedFetch).toHaveBeenNthCalledWith(2, "https://api.privacyportal.org/email-relay/addresses/new", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: "Bearer next-access",
        "X-PP-RT": "next-refresh",
        "Content-Type": "application/json",
      }),
      body: expect.stringContaining("\"address\":\"alpha.one@pportal.io\""),
    }));
    expect(mockedFetch).toHaveBeenNthCalledWith(3, "https://api.privacyportal.org/email-relay/addresses/new", expect.objectContaining({
      method: "GET",
      headers: expect.objectContaining({
        Authorization: "Bearer created-access",
        "X-PP-RT": "created-refresh",
      }),
    }));
    expect(mockedFetch).toHaveBeenNthCalledWith(4, "https://api.privacyportal.org/email-relay/addresses/new", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: "Bearer created-access",
        "X-PP-RT": "created-refresh",
        "Content-Type": "application/json",
      }),
      body: expect.stringContaining("\"address\":\"beta.two@pportal.io\""),
    }));
  });

  it("reports expired Privacy Portal authorization without inserting mailboxes", async () => {
    const { resources } = createService();
    mockedFetch.mockResolvedValueOnce(privacyPortalResponse({ message: "Unauthorized" }, { status: 401 }));

    await expect(resources.generatePrivacyPortalMailboxes({
      authorization: "expired-access",
      count: 1,
    })).rejects.toThrow("Privacy Portal authorization 无效或已过期");

    await expect(resources.listMailboxPoolEntries()).resolves.toEqual(expect.objectContaining({
      total: 0,
      items: [],
    }));
  });

  it("marks a mailbox entry as used and excludes it from active inventory selection", async () => {
    const { resources } = createService();
    await resources.createMailboxPoolEntry({ email: "pool-a@example.com" });
    await resources.createMailboxPoolEntry({ email: "pool-b@example.com" });

    const updated = await resources.markMailboxPoolEntryUsedByEmail("pool-a@example.com");
    const mail = await resources.applyMailInventory({
      provider: "mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      subdomain: "",
      mailPoolEmail: "",
      otpTimeoutMs: 180000,
      pollIntervalMs: 3000,
      email: "",
      codes: [],
    });

    expect(updated?.status).toBe("used");
    expect(updated?.lastUsedAt).toBeTruthy();
    expect(mail.mailPoolEmail).toBe("pool-b@example.com");
  });

  it("puts a mailbox entry into cooldown and restores it after expiry", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-16T05:22:22.000Z"));
    try {
      const { resources } = createService();
      await resources.createMailboxPoolEntry({ email: "pool-a@example.com" });
      await resources.createMailboxPoolEntry({ email: "pool-b@example.com" });

      const cooled = await resources.markMailboxPoolEntryCooldownByEmail("pool-a@example.com", {
        cooldownMs: 30 * 60 * 1000,
        reason: "provider_policy_block",
      });
      const duringCooldown = await resources.applyMailInventory({
        provider: "mailpool",
        apiBase: "",
        adminEmail: "",
        adminPassword: "",
        adminToken: "",
        domain: "",
        subdomain: "",
        mailPoolEmail: "",
        otpTimeoutMs: 180000,
        pollIntervalMs: 3000,
        email: "",
        codes: [],
      });

      expect(cooled?.cooldownUntil).toBe("2026-04-16T05:52:22.000Z");
      expect(duringCooldown.mailPoolEmail).toBe("pool-b@example.com");

      jest.setSystemTime(new Date("2026-04-16T05:52:23.000Z"));

      const afterCooldown = await resources.applyMailInventory({
        provider: "mailpool",
        apiBase: "",
        adminEmail: "",
        adminPassword: "",
        adminToken: "",
        domain: "",
        subdomain: "",
        mailPoolEmail: "",
        otpTimeoutMs: 180000,
        pollIntervalMs: 3000,
        email: "",
        codes: [],
      });

      expect(afterCooldown.mailPoolEmail).toBe("pool-a@example.com\npool-b@example.com");
    } finally {
      jest.useRealTimers();
    }
  });

  it("deletes a mailbox entry by id", async () => {
    const { resources } = createService();
    const mailbox = await resources.createMailboxPoolEntry({ email: "pool-a@example.com" });

    await expect(resources.deleteMailboxPoolEntry(mailbox.id)).resolves.toBe(true);
    await expect(resources.deleteMailboxPoolEntry(mailbox.id)).resolves.toBe(false);
    await expect(resources.listMailboxPoolEntries()).resolves.toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
  });

  it("paginates mailbox pool entries", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-16T05:22:20.000Z"));
    try {
      const { resources } = createService();
      await resources.createMailboxPoolEntry({ email: "a@example.com" });
      jest.setSystemTime(new Date("2026-04-16T05:22:21.000Z"));
      await resources.createMailboxPoolEntry({ email: "b@example.com" });
      jest.setSystemTime(new Date("2026-04-16T05:22:22.000Z"));
      await resources.createMailboxPoolEntry({ email: "c@example.com" });

      await expect(resources.listMailboxPoolEntries({ page: 1, pageSize: 2 })).resolves.toEqual({
        items: [
          expect.objectContaining({ email: "c@example.com" }),
          expect.objectContaining({ email: "b@example.com" }),
        ],
        total: 3,
        page: 1,
        pageSize: 2,
        totalPages: 2,
      });

      await expect(resources.listMailboxPoolEntries({ page: 2, pageSize: 2 })).resolves.toEqual({
        items: [
          expect.objectContaining({ email: "a@example.com" }),
        ],
        total: 3,
        page: 2,
        pageSize: 2,
        totalPages: 2,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it("searches mailbox entries by email and note with pagination", async () => {
    const { resources } = createService();
    await resources.createMailboxPoolEntries([
      { email: "alpha@example.com", note: "primary pool" },
      { email: "beta@example.com", note: "backup relay" },
      { email: "gamma@example.com", note: "warm standby" },
    ]);

    await expect(resources.listMailboxPoolEntries({
      page: 1,
      pageSize: 20,
      search: "backup",
    })).resolves.toEqual({
      items: [
        expect.objectContaining({ email: "beta@example.com", note: "backup relay" }),
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });

    await expect(resources.listMailboxPoolEntries({
      page: 1,
      pageSize: 20,
      search: "gamma@example.com",
    })).resolves.toEqual({
      items: [
        expect.objectContaining({ email: "gamma@example.com" }),
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
  });
});
