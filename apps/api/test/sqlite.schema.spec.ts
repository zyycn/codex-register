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
      "source",
      "credential_type",
      "credential_present",
      "sub2api_status",
      "sub2api_message",
      "sub2api_updated_at",
    ]));

    sqlite.close();
  });

  it("keeps uniqueness contracts explicit", () => {
    const { sqlite } = createInMemoryDb();

    expect(readUniqueIndexColumns(sqlite, "app_settings")).toContainEqual(["key"]);
    expect(readUniqueIndexColumns(sqlite, "runs")).toContainEqual(["job_id"]);
    expect(readUniqueIndexColumns(sqlite, "run_events")).toContainEqual(["run_id", "event_type", "sequence"]);
    expect(readUniqueIndexColumns(sqlite, "run_sync_records")).toContainEqual(["account_id", "provider"]);
    expect(readUniqueIndexColumns(sqlite, "accounts")).toContainEqual(["run_id"]);
    expect(readUniqueIndexColumns(sqlite, "tokens")).toContainEqual(["run_id"]);
    expect(readUniqueIndexColumns(sqlite, "sms_activation_bindings")).toContainEqual(["run_id"]);
    expect(readUniqueIndexColumns(sqlite, "sms_activation_bindings")).toContainEqual(["activation_id", "email"]);
    expect(readUniqueIndexColumns(sqlite, "mailbox_pool_entries")).toContainEqual(["email"]);

    sqlite.close();
  });
});

function readUniqueIndexColumns(sqlite: ReturnType<typeof createInMemoryDb>["sqlite"], table: string): string[][] {
  const indexes = sqlite.prepare(`PRAGMA index_list(${table})`).all() as Array<{
    name: string;
    unique: number;
  }>;
  return indexes
    .filter((index) => Number(index.unique) === 1)
    .map((index) => sqlite.prepare(`PRAGMA index_info(${index.name})`).all() as Array<{ name: string }>)
    .map((columns) => columns.map((column) => column.name));
}
