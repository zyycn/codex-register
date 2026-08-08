import fs from "fs";
import os from "os";
import path from "path";

import Database from "better-sqlite3";

import { createInMemoryDb, createSqliteDb } from "../../../../src/platform/persistence/sqlite/sqlite";

describe("sqlite schema", () => {
  it("creates only the current snake_case tables and columns", () => {
    const { sqlite } = createInMemoryDb();

    const tables = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as Array<{ name: string }>)
      .map((row) => row.name)
      .filter((name) => name !== "sqlite_sequence");

    expect(tables).toEqual([
      "grok_account_imports",
      "grok_account_runs",
      "grok_accounts",
      "grok_credential_deliveries",
      "grok_login_credentials",
      "grok_oauth_credentials",
      "grok_sso_credentials",
      "integration_sub2api_disabled_accounts",
      "openai_accounts",
      "openai_agent_identities",
      "openai_credential_deliveries",
      "openai_oauth_credentials",
      "registration_batches",
      "registration_jobs",
      "registration_run_events",
      "registration_runs",
      "resource_mailboxes",
      "resource_oauth_mailboxes",
      "resource_sms_bindings",
      "resource_smscode_product_scopes",
      "resource_smscode_product_stats",
      "system_settings",
    ]);

    for (const table of tables) {
      const columns = (sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>)
        .map((row) => row.name);
      expect(columns.every((name) => !/[A-Z]/.test(name))).toBe(true);
    }
    const accountColumns = (sqlite.prepare("PRAGMA table_info(openai_accounts)").all() as Array<{ name: string }>)
      .map((row) => row.name);
    expect(accountColumns).toEqual(expect.arrayContaining([
      "source",
      "source_account_id",
      "credential_type",
      "credential_present",
      "sub2api_status",
      "sub2api_message",
      "sub2api_updated_at",
    ]));
    const grokAccountColumns = (sqlite.prepare("PRAGMA table_info(grok_accounts)").all() as Array<{ name: string }>)
      .map((row) => row.name);
    expect(grokAccountColumns).toEqual(expect.arrayContaining([
      "api_access_status",
      "api_access_message",
      "api_access_tested_at",
    ]));
    const jobColumns = (sqlite.prepare("PRAGMA table_info(registration_jobs)").all() as Array<{ name: string }>)
      .map((row) => row.name);
    expect(jobColumns).toEqual(expect.arrayContaining([
      "worker_instance_id",
      "heartbeat_at",
    ]));

    sqlite.close();
  });

  it("keeps uniqueness contracts explicit", () => {
    const { sqlite } = createInMemoryDb();

    expect(readUniqueIndexColumns(sqlite, "system_settings")).toContainEqual(["key"]);
    expect(readUniqueIndexColumns(sqlite, "registration_runs")).not.toContainEqual(["job_id"]);
    expect(readUniqueIndexColumns(sqlite, "registration_run_events")).toContainEqual(["run_id", "event_type", "sequence"]);
    expect(readUniqueIndexColumns(sqlite, "openai_credential_deliveries")).toContainEqual(["account_id", "provider"]);
    expect(readUniqueIndexColumns(sqlite, "openai_accounts")).toContainEqual(["run_id"]);
    expect(readUniqueIndexColumns(sqlite, "openai_agent_identities")).toContainEqual(["run_id"]);
    expect(readUniqueIndexColumns(sqlite, "openai_agent_identities")).toContainEqual(["agent_runtime_id"]);
    expect(readUniqueIndexColumns(sqlite, "openai_oauth_credentials")).toContainEqual(["run_id"]);
    expect(readUniqueIndexColumns(sqlite, "resource_sms_bindings")).toContainEqual(["run_id"]);
    expect(readUniqueIndexColumns(sqlite, "resource_sms_bindings")).toContainEqual(["activation_id", "email"]);
    expect(readUniqueIndexColumns(sqlite, "resource_smscode_product_stats")).toContainEqual(["scope_key", "product_id"]);
    expect(readUniqueIndexColumns(sqlite, "resource_mailboxes")).toContainEqual(["provider_id", "email"]);
    expect(readUniqueIndexColumns(sqlite, "resource_oauth_mailboxes")).not.toContainEqual(["email"]);
    expect(readUniqueIndexColumns(sqlite, "grok_accounts")).toContainEqual(["email"]);
    expect(readUniqueIndexColumns(sqlite, "grok_oauth_credentials")).toContainEqual(["run_id"]);

    sqlite.close();
  });

  it("migrates legacy mailboxes into provider-scoped inventories", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "provider-mailbox-schema-"));
    const filePath = path.join(directory, "data.db");
    const legacy = new Database(filePath);
    legacy.exec(`
      CREATE TABLE resource_mailboxes (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL,
        note TEXT,
        cooldown_until TEXT,
        last_used_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE resource_oauth_mailboxes (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        status TEXT NOT NULL,
        note TEXT,
        cooldown_until TEXT,
        last_used_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO resource_mailboxes VALUES (
        'mail-1', 'shared@example.com', 'active', NULL, NULL, NULL,
        '2026-07-22T00:00:00.000Z', '2026-07-22T00:00:00.000Z'
      );
      INSERT INTO resource_oauth_mailboxes VALUES (
        'oauth-1', 'oauth@example.com', 'active', NULL, NULL, NULL,
        '2026-07-22T00:00:00.000Z', '2026-07-22T00:00:00.000Z'
      );
    `);
    legacy.close();

    const { sqlite } = createSqliteDb(filePath);
    const mailboxes = sqlite.prepare(`
      SELECT provider_id, email FROM resource_mailboxes ORDER BY provider_id
    `).all();
    const oauthMailboxes = sqlite.prepare(`
      SELECT provider_id, email FROM resource_oauth_mailboxes
    `).all();

    expect(mailboxes).toEqual([
      { provider_id: "grok", email: "shared@example.com" },
      { provider_id: "openai", email: "shared@example.com" },
    ]);
    expect(oauthMailboxes).toEqual([
      { provider_id: "openai", email: "oauth@example.com" },
    ]);
    sqlite.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("adds worker lease columns to an existing jobs table", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "job-worker-lease-schema-"));
    const filePath = path.join(directory, "data.db");
    const legacy = new Database(filePath);
    legacy.exec(`
      CREATE TABLE registration_jobs (
        id TEXT PRIMARY KEY,
        batch_id TEXT,
        sequence_index INTEGER,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        run_id TEXT,
        artifacts_dir TEXT,
        final_url TEXT,
        error_text TEXT
      );
    `);
    legacy.close();

    const { sqlite } = createSqliteDb(filePath);
    const columns = (sqlite.prepare("PRAGMA table_info(registration_jobs)").all() as Array<{ name: string }>)
      .map(row => row.name);
    const indexes = (sqlite.prepare("PRAGMA index_list(registration_jobs)").all() as Array<{ name: string }>)
      .map(row => row.name);

    expect(columns).toEqual(expect.arrayContaining(["worker_instance_id", "heartbeat_at"]));
    expect(indexes).toContain("registration_jobs_worker_heartbeat_index");
    sqlite.close();
    fs.rmSync(directory, { recursive: true, force: true });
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
