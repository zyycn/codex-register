import { eq } from "drizzle-orm";

import { createInMemoryDb } from "../src/database/sqlite";
import { accounts, mailboxPoolEntries } from "../src/database/schema";
import { ResourcesService } from "../src/resources/resources.service";

describe("ResourcesService", () => {
  function createService() {
    const handle = createInMemoryDb();
    const drizzle = { db: handle.db } as any;
    const resources = new ResourcesService(drizzle);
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
    }));
    expect(paged.items[1]).toEqual(expect.objectContaining({
      email: "pool-a@example.com",
      note: "alpha",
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
