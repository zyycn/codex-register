import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const appSettings = sqliteTable("app_settings", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  valueJson: text("value_json").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  keyIndex: uniqueIndex("app_settings_key_unique").on(table.key),
}));

export const jobBatches = sqliteTable("job_batches", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  mode: text("mode").notNull(),
  totalCount: integer("total_count").notNull(),
  completedCount: integer("completed_count").notNull(),
  status: text("status").notNull(),
  payloadTemplateJson: text("payload_template_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const jobs = sqliteTable("jobs", {
  id: text("id").primaryKey(),
  batchId: text("batch_id"),
  sequenceIndex: integer("sequence_index"),
  mode: text("mode").notNull(),
  status: text("status").notNull(),
  payloadJson: text("payload_json").notNull(),
  createdAt: text("created_at").notNull(),
  startedAt: text("started_at"),
  finishedAt: text("finished_at"),
  runId: text("run_id"),
  artifactsDir: text("artifacts_dir"),
  finalUrl: text("final_url"),
  errorText: text("error_text"),
});

export const runs = sqliteTable("runs", {
  id: text("id").primaryKey(),
  jobId: text("job_id"),
  status: text("status").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at").notNull(),
  email: text("email").notNull(),
  finalUrl: text("final_url"),
  artifactsDir: text("artifacts_dir").notNull(),
  browserJson: text("browser_json").notNull(),
  resultJson: text("result_json"),
  errorText: text("error_text"),
  logsJson: text("logs_json").notNull(),
}, (table) => ({
  jobIdIndex: uniqueIndex("runs_job_id_unique").on(table.jobId),
}));

export const runEvents = sqliteTable("run_events", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  eventType: text("event_type").notNull(),
  sequence: integer("sequence").notNull(),
  timestamp: text("timestamp").notNull(),
  level: text("level").notNull(),
  emoji: text("emoji").notNull(),
  message: text("message").notNull(),
  metaJson: text("meta_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => ({
  runEventSequenceKey: uniqueIndex("run_events_run_event_sequence_key").on(
    table.runId,
    table.eventType,
    table.sequence,
  ),
}));

export const runSyncRecords = sqliteTable("run_sync_records", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  accountId: text("account_id").notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  message: text("message"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  accountProviderKey: uniqueIndex("run_sync_records_account_provider_key").on(
    table.accountId,
    table.provider,
  ),
}));

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  email: text("email").notNull(),
  password: text("password").notNull(),
  name: text("name").notNull(),
  birthdate: text("birthdate").notNull(),
  finalUrl: text("final_url").notNull(),
  source: text("source").notNull().default("openai-codex"),
  credentialType: text("credential_type").notNull().default("oauth_refresh_token"),
  credentialPresent: integer("credential_present", { mode: "boolean" }).notNull().default(true),
  refreshTokenPresent: integer("refresh_token_present", { mode: "boolean" }).notNull(),
  status: text("status").notNull(),
  sub2apiStatus: text("sub2api_status"),
  sub2apiMessage: text("sub2api_message"),
  sub2apiUpdatedAt: text("sub2api_updated_at"),
  logsJson: text("logs_json").notNull(),
  errorText: text("error_text"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  runIdIndex: uniqueIndex("accounts_run_id_unique").on(table.runId),
}));

export const tokens = sqliteTable("tokens", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  email: text("email").notNull(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token").notNull(),
  idToken: text("id_token").notNull(),
  expiresIn: integer("expires_in").notNull(),
  accountId: text("account_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => ({
  runIdIndex: uniqueIndex("tokens_run_id_unique").on(table.runId),
}));

export const smsActivationBindings = sqliteTable("sms_activation_bindings", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  activationId: text("activation_id").notNull(),
  phoneNumber: text("phone_number").notNull(),
  email: text("email").notNull(),
  runId: text("run_id").notNull(),
  accountId: text("account_id"),
  tokenPresent: integer("token_present", { mode: "boolean" }).notNull(),
  status: text("status").notNull(),
  round: integer("round").notNull(),
  cooldownUntil: text("cooldown_until"),
  nodeProxy: text("node_proxy"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  smsBindingRunKey: uniqueIndex("sms_activation_bindings_run_key").on(table.runId),
  smsBindingActivationEmailKey: uniqueIndex("sms_activation_bindings_activation_email_key").on(
    table.activationId,
    table.email,
  ),
}));

export const mailboxPoolEntries = sqliteTable("mailbox_pool_entries", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  status: text("status").notNull(),
  note: text("note"),
  cooldownUntil: text("cooldown_until"),
  lastUsedAt: text("last_used_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  emailKey: uniqueIndex("mailbox_pool_entries_email_key").on(table.email),
}));

export const oauthMailboxPoolEntries = sqliteTable("oauth_mailbox_pool_entries", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  status: text("status").notNull(),
  note: text("note"),
  cooldownUntil: text("cooldown_until"),
  lastUsedAt: text("last_used_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const sub2ApiDisabledAccounts = sqliteTable("sub2api_disabled_accounts", {
  accountId: integer("account_id").primaryKey(),
  email: text("email").notNull(),
  reason: text("reason"),
  disabledAt: text("disabled_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
