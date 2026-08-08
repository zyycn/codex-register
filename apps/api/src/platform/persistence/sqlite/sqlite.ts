import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import { loadConfigFromEnv } from "../../config/automation-config";
import * as schema from "./schema";

type DrizzleDb = ReturnType<typeof drizzle>;

export type SqliteDbHandle = {
  sqlite: Database.Database;
  db: DrizzleDb;
};

export function createSqliteDb(filePath: string): SqliteDbHandle {
  ensureParentDir(filePath);
  const sqlite = new Database(filePath);
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  ensureSchema(sqlite);
  return { sqlite, db };
}

export function createInMemoryDb(): SqliteDbHandle {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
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
  const workspaceRoot = path.resolve(__dirname, "..", "..", "..", "..", "..", "..");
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
    CREATE TABLE IF NOT EXISTS system_settings (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS registration_batches (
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
    CREATE TABLE IF NOT EXISTS registration_jobs (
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
      error_text TEXT,
      worker_instance_id TEXT,
      heartbeat_at TEXT
    );
    CREATE TABLE IF NOT EXISTS registration_runs (
      id TEXT PRIMARY KEY,
      job_id TEXT,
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
    CREATE INDEX IF NOT EXISTS registration_runs_job_id_index
      ON registration_runs(job_id);
    CREATE TABLE IF NOT EXISTS registration_run_events (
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
    CREATE UNIQUE INDEX IF NOT EXISTS registration_run_events_run_event_sequence_key
      ON registration_run_events(run_id, event_type, sequence);
    CREATE TABLE IF NOT EXISTS openai_credential_deliveries (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS openai_credential_deliveries_account_provider_key
      ON openai_credential_deliveries(account_id, provider);
    CREATE TABLE IF NOT EXISTS openai_accounts (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      birthdate TEXT NOT NULL,
      final_url TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'openai',
      source_account_id TEXT,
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
    CREATE TABLE IF NOT EXISTS grok_accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      availability TEXT NOT NULL DEFAULT 'available',
      api_access_status TEXT NOT NULL DEFAULT 'unchecked',
      api_access_message TEXT,
      api_access_tested_at TEXT,
      origin TEXT NOT NULL DEFAULT 'import',
      note TEXT,
      claimed_run_id TEXT,
      claimed_at TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS grok_accounts_claim_index
      ON grok_accounts(availability, claimed_at);
    CREATE TABLE IF NOT EXISTS grok_login_credentials (
      account_id TEXT PRIMARY KEY,
      password TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(account_id) REFERENCES grok_accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS grok_sso_credentials (
      account_id TEXT PRIMARY KEY,
      sso_cookie TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(account_id) REFERENCES grok_accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS grok_oauth_credentials (
      account_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      access_token TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      id_token TEXT NOT NULL,
      token_type TEXT NOT NULL,
      expires_in INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      client_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      base_url TEXT NOT NULL,
      headers_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(account_id) REFERENCES grok_accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS grok_account_runs (
      run_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      flow_id TEXT NOT NULL,
      status TEXT NOT NULL,
      error_text TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(account_id) REFERENCES grok_accounts(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS grok_account_runs_account_index
      ON grok_account_runs(account_id, started_at);
    CREATE TABLE IF NOT EXISTS grok_account_imports (
      id TEXT PRIMARY KEY,
      origin TEXT NOT NULL,
      content_sha256 TEXT NOT NULL,
      imported_count INTEGER NOT NULL,
      updated_count INTEGER NOT NULL,
      skipped_count INTEGER NOT NULL,
      total_count INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS grok_credential_deliveries (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      target TEXT NOT NULL,
      status TEXT NOT NULL,
      error_text TEXT,
      attempted_at TEXT NOT NULL,
      delivered_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY(account_id) REFERENCES grok_accounts(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS grok_credential_deliveries_account_target_index
      ON grok_credential_deliveries(account_id, target, attempted_at);
    CREATE TABLE IF NOT EXISTS openai_oauth_credentials (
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
    CREATE TABLE IF NOT EXISTS openai_agent_identities (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL UNIQUE,
      account_id TEXT NOT NULL,
      chatgpt_user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      plan_type TEXT NOT NULL,
      chatgpt_account_is_fedramp INTEGER NOT NULL,
      agent_runtime_id TEXT NOT NULL UNIQUE,
      agent_private_key TEXT NOT NULL,
      task_id TEXT,
      auth_json TEXT NOT NULL,
      session_expires_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS resource_sms_bindings (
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
    CREATE UNIQUE INDEX IF NOT EXISTS resource_sms_bindings_run_key
      ON resource_sms_bindings(run_id);
    CREATE UNIQUE INDEX IF NOT EXISTS resource_sms_bindings_activation_email_key
      ON resource_sms_bindings(activation_id, email);
    CREATE TABLE IF NOT EXISTS resource_smscode_product_scopes (
      scope_key TEXT PRIMARY KEY,
      country_id INTEGER NOT NULL,
      platform_id INTEGER NOT NULL,
      catalog_product_id INTEGER NOT NULL,
      operator_id INTEGER NOT NULL,
      preferred_product_id INTEGER,
      last_cheaper_probe_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS resource_smscode_product_scopes_country_platform_index
      ON resource_smscode_product_scopes(country_id, platform_id);
    CREATE TABLE IF NOT EXISTS resource_smscode_product_stats (
      id TEXT PRIMARY KEY,
      scope_key TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      catalog_product_id INTEGER NOT NULL,
      price_usd TEXT NOT NULL,
      available INTEGER NOT NULL,
      operator_id INTEGER NOT NULL,
      success_count INTEGER NOT NULL,
      timeout_count INTEGER NOT NULL,
      consecutive_timeouts INTEGER NOT NULL,
      cooldown_until TEXT,
      last_selected_at TEXT,
      last_success_at TEXT,
      last_timeout_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS resource_smscode_product_stats_scope_product_key
      ON resource_smscode_product_stats(scope_key, product_id);
    CREATE INDEX IF NOT EXISTS resource_smscode_product_stats_cooldown_index
      ON resource_smscode_product_stats(scope_key, cooldown_until);
    CREATE TABLE IF NOT EXISTS resource_mailboxes (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      email TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      cooldown_until TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS resource_oauth_mailboxes (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      email TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      cooldown_until TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS integration_sub2api_disabled_accounts (
      account_id INTEGER PRIMARY KEY,
      email TEXT NOT NULL,
      reason TEXT,
      disabled_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  ensureJobWorkerLeaseSchema(sqlite);
  ensureProviderMailboxSchema(sqlite);
  ensureOpenAiAgentIdentityAuthJson(sqlite);
}

function ensureJobWorkerLeaseSchema(sqlite: Database.Database): void {
  if (!hasColumn(sqlite, "registration_jobs", "worker_instance_id")) {
    sqlite.exec("ALTER TABLE registration_jobs ADD COLUMN worker_instance_id TEXT");
  }
  if (!hasColumn(sqlite, "registration_jobs", "heartbeat_at")) {
    sqlite.exec("ALTER TABLE registration_jobs ADD COLUMN heartbeat_at TEXT");
  }
  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS registration_jobs_worker_heartbeat_index
      ON registration_jobs(worker_instance_id, heartbeat_at)
  `);
}

function ensureProviderMailboxSchema(sqlite: Database.Database): void {
  if (!hasColumn(sqlite, "resource_mailboxes", "provider_id")) {
    sqlite.exec(`
      ALTER TABLE resource_mailboxes RENAME TO resource_mailboxes_legacy;
      CREATE TABLE resource_mailboxes (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        email TEXT NOT NULL,
        status TEXT NOT NULL,
        note TEXT,
        cooldown_until TEXT,
        last_used_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO resource_mailboxes (
        id, provider_id, email, status, note, cooldown_until, last_used_at, created_at, updated_at
      )
      SELECT id, 'openai', email, status, note, cooldown_until, last_used_at, created_at, updated_at
      FROM resource_mailboxes_legacy;
      INSERT INTO resource_mailboxes (
        id, provider_id, email, status, note, cooldown_until, last_used_at, created_at, updated_at
      )
      SELECT lower(hex(randomblob(16))), 'grok', email, status, note, cooldown_until, last_used_at, created_at, updated_at
      FROM resource_mailboxes_legacy;
      DROP TABLE resource_mailboxes_legacy;
    `);
  }

  if (!hasColumn(sqlite, "resource_oauth_mailboxes", "provider_id")) {
    sqlite.exec("ALTER TABLE resource_oauth_mailboxes ADD COLUMN provider_id TEXT NOT NULL DEFAULT 'openai'");
  }

  sqlite.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS resource_mailboxes_provider_email_key
      ON resource_mailboxes(provider_id, email);
    CREATE INDEX IF NOT EXISTS resource_oauth_mailboxes_provider_index
      ON resource_oauth_mailboxes(provider_id, created_at);
  `);
}

function ensureOpenAiAgentIdentityAuthJson(sqlite: Database.Database): void {
  if (!hasColumn(sqlite, "openai_agent_identities", "auth_json")) {
    sqlite.exec("ALTER TABLE openai_agent_identities ADD COLUMN auth_json TEXT NOT NULL DEFAULT '{}'");
  }

  const rows = sqlite.prepare(`
    SELECT id, account_id, chatgpt_user_id, email, plan_type,
      chatgpt_account_is_fedramp, agent_runtime_id, agent_private_key, task_id
    FROM openai_agent_identities
    WHERE auth_json = '' OR auth_json = '{}'
  `).all() as Array<{
    id: string;
    account_id: string;
    chatgpt_user_id: string;
    email: string;
    plan_type: string;
    chatgpt_account_is_fedramp: number;
    agent_runtime_id: string;
    agent_private_key: string;
    task_id: string | null;
  }>;
  if (rows.length === 0) {
    return;
  }

  const update = sqlite.prepare("UPDATE openai_agent_identities SET auth_json = ? WHERE id = ?");
  const backfill = sqlite.transaction(() => {
    for (const row of rows) {
      const agentIdentity: Record<string, unknown> = {
        agent_runtime_id: row.agent_runtime_id,
        agent_private_key: row.agent_private_key,
        account_id: row.account_id,
        chatgpt_user_id: row.chatgpt_user_id,
        email: row.email,
        plan_type: row.plan_type,
        chatgpt_account_is_fedramp: Boolean(row.chatgpt_account_is_fedramp),
      };
      if (row.task_id) {
        agentIdentity.task_id = row.task_id;
      }
      update.run(`${JSON.stringify({
        auth_mode: "agentIdentity",
        agent_identity: agentIdentity,
      }, null, 2)}\n`, row.id);
    }
  });
  backfill();
}

function hasColumn(sqlite: Database.Database, tableName: string, columnName: string): boolean {
  const rows = sqlite.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name?: string }>;
  return rows.some(row => row.name === columnName);
}
