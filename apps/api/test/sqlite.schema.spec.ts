import { createInMemoryDb } from "../src/database/sqlite";

describe("sqlite schema", () => {
  it("creates only the current snake_case tables and columns", () => {
    const { sqlite } = createInMemoryDb();

    const tables = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as Array<{ name: string }>)
      .map((row) => row.name)
      .filter((name) => name !== "sqlite_sequence");

    expect(tables).toEqual([
      "accounts",
      "app_settings",
      "job_batches",
      "jobs",
      "mailbox_pool_entries",
      "oauth_mailbox_pool_entries",
      "run_events",
      "run_sync_records",
      "runs",
      "sms_activation_bindings",
      "sub2api_disabled_accounts",
      "tokens",
    ]);

    for (const table of tables) {
      const columns = (sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>)
        .map((row) => row.name);
      expect(columns.every((name) => !/[A-Z]/.test(name))).toBe(true);
    }
    const accountColumns = (sqlite.prepare("PRAGMA table_info(accounts)").all() as Array<{ name: string }>)
      .map((row) => row.name);
    expect(accountColumns).toEqual(expect.arrayContaining([
      "sub2api_status",
      "sub2api_message",
      "sub2api_updated_at",
    ]));

    sqlite.close();
  });
});
