import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import { loadConfigFromEnv } from "../common/automation-config";
import * as schema from "./schema";

type DrizzleDb = ReturnType<typeof drizzle>;

export type SqliteDbHandle = {
  sqlite: Database.Database;
  db: DrizzleDb;
};

export function createSqliteDb(filePath: string): SqliteDbHandle {
  ensureParentDir(filePath);
  const sqlite = new Database(filePath);
  const db = drizzle(sqlite, { schema });
  ensureSchema(sqlite);
  return { sqlite, db };
}

export function createInMemoryDb(): SqliteDbHandle {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite, { schema });
  ensureSchema(sqlite);
  return { sqlite, db };
}

export function resolveDatabasePath(): string {
  const configuredPath = String(loadConfigFromEnv().package.databasePath || "").trim();
  if (configuredPath) {
    return configuredPath;
  }
  return resolveSqlitePath("file:./runtime/data/data.db");
}

function resolveSqlitePath(url: string): string {
  const trimmed = String(url || "").trim();
  const workspaceRoot = path.resolve(__dirname, "..", "..", "..", "..");
  if (trimmed.startsWith("file:")) {
    const filePath = trimmed.slice("file:".length);
    if (!filePath) {
      return path.resolve(workspaceRoot, "runtime", "data", "data.db");
    }
    if (path.isAbsolute(filePath)) {
      return filePath;
    }
    return path.resolve(workspaceRoot, filePath);
  }

  if (path.isAbsolute(trimmed)) {
    return trimmed;
  }
  return path.resolve(workspaceRoot, trimmed);
}

function ensureParentDir(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}


function ensureSchema(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS job_batches (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mode TEXT NOT NULL,
      total_count INTEGER NOT NULL,
      completed_count INTEGER NOT NULL,
      status TEXT NOT NULL,
      payload_template_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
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
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      job_id TEXT UNIQUE,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL,
      email TEXT NOT NULL,
      final_url TEXT,
      artifacts_dir TEXT NOT NULL,
      browser_json TEXT NOT NULL,
      result_json TEXT,
      error_text TEXT,
      logs_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS run_events (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      sequence INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      level TEXT NOT NULL,
      emoji TEXT NOT NULL,
      message TEXT NOT NULL,
      meta_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS run_events_run_event_sequence_key
      ON run_events(run_id, event_type, sequence);
    CREATE TABLE IF NOT EXISTS run_sync_records (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS run_sync_records_account_provider_key
      ON run_sync_records(account_id, provider);
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      birthdate TEXT NOT NULL,
      final_url TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'openai-codex',
      credential_type TEXT NOT NULL DEFAULT 'oauth_refresh_token',
      credential_present INTEGER NOT NULL DEFAULT 1,
      refresh_token_present INTEGER NOT NULL,
      status TEXT NOT NULL,
      sub2api_status TEXT,
      sub2api_message TEXT,
      sub2api_updated_at TEXT,
      logs_json TEXT NOT NULL,
      error_text TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tokens (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      access_token TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      id_token TEXT NOT NULL,
      expires_in INTEGER NOT NULL,
      account_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sms_activation_bindings (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      activation_id TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      email TEXT NOT NULL,
      run_id TEXT NOT NULL,
      account_id TEXT,
      token_present INTEGER NOT NULL,
      status TEXT NOT NULL,
      round INTEGER NOT NULL,
      cooldown_until TEXT,
      node_proxy TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS sms_activation_bindings_run_key
      ON sms_activation_bindings(run_id);
    CREATE UNIQUE INDEX IF NOT EXISTS sms_activation_bindings_activation_email_key
      ON sms_activation_bindings(activation_id, email);
    CREATE TABLE IF NOT EXISTS mailbox_pool_entries (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      note TEXT,
      cooldown_until TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_mailbox_pool_entries (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      cooldown_until TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sub2api_disabled_accounts (
      account_id INTEGER PRIMARY KEY,
      email TEXT NOT NULL,
      reason TEXT,
      disabled_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  ensureColumn(sqlite, "accounts", "sub2api_status TEXT");
  ensureColumn(sqlite, "accounts", "sub2api_message TEXT");
  ensureColumn(sqlite, "accounts", "sub2api_updated_at TEXT");
  ensureColumn(sqlite, "accounts", "source TEXT NOT NULL DEFAULT 'openai-codex'");
  ensureColumn(sqlite, "accounts", "credential_type TEXT NOT NULL DEFAULT 'oauth_refresh_token'");
  ensureColumn(sqlite, "accounts", "credential_present INTEGER NOT NULL DEFAULT 1");
  ensureColumn(sqlite, "sms_activation_bindings", "cooldown_until TEXT");
  ensureColumn(sqlite, "sms_activation_bindings", "node_proxy TEXT");
}

function ensureColumn(sqlite: Database.Database, table: string, definition: string): void {
  const column = definition.trim().split(/\s+/, 1)[0];
  if (!column) {
    return;
  }
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (rows.some((row) => row.name === column)) {
    return;
  }
  sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
}
