import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const appSettings = sqliteTable("system_settings", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  valueJson: text("value_json").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  keyIndex: uniqueIndex("system_settings_key_unique").on(table.key),
}));

export const jobBatches = sqliteTable("registration_batches", {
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

export const jobs = sqliteTable("registration_jobs", {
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
  workerInstanceId: text("worker_instance_id"),
  heartbeatAt: text("heartbeat_at"),
}, (table) => ({
  workerHeartbeatIndex: index("registration_jobs_worker_heartbeat_index").on(
    table.workerInstanceId,
    table.heartbeatAt,
  ),
}));

export const runs = sqliteTable("registration_runs", {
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
  jobIdIndex: index("registration_runs_job_id_index").on(table.jobId),
}));

export const runEvents = sqliteTable("registration_run_events", {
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
  runEventSequenceKey: uniqueIndex("registration_run_events_run_event_sequence_key").on(
    table.runId,
    table.eventType,
    table.sequence,
  ),
}));

export const runSyncRecords = sqliteTable("openai_credential_deliveries", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  accountId: text("account_id").notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  message: text("message"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  accountProviderKey: uniqueIndex("openai_credential_deliveries_account_provider_key").on(
    table.accountId,
    table.provider,
  ),
}));

export const accounts = sqliteTable("openai_accounts", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  email: text("email").notNull(),
  password: text("password").notNull(),
  name: text("name").notNull(),
  birthdate: text("birthdate").notNull(),
  finalUrl: text("final_url").notNull(),
  source: text("source").notNull().default("openai"),
  sourceAccountId: text("source_account_id"),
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
  runIdIndex: uniqueIndex("openai_accounts_run_id_unique").on(table.runId),
}));

export const grokAccounts = sqliteTable("grok_accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  availability: text("availability").notNull().default("available"),
  apiAccessStatus: text("api_access_status").notNull().default("unchecked"),
  apiAccessMessage: text("api_access_message"),
  apiAccessTestedAt: text("api_access_tested_at"),
  origin: text("origin").notNull().default("import"),
  note: text("note"),
  claimedRunId: text("claimed_run_id"),
  claimedAt: text("claimed_at"),
  lastUsedAt: text("last_used_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  emailKey: uniqueIndex("grok_accounts_email_key").on(table.email),
  claimIndex: index("grok_accounts_claim_index").on(table.availability, table.claimedAt),
}));

export const grokLoginCredentials = sqliteTable("grok_login_credentials", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => grokAccounts.id, { onDelete: "cascade" }),
  password: text("password").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const grokSsoCredentials = sqliteTable("grok_sso_credentials", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => grokAccounts.id, { onDelete: "cascade" }),
  ssoCookie: text("sso_cookie").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const grokOAuthCredentials = sqliteTable("grok_oauth_credentials", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => grokAccounts.id, { onDelete: "cascade" }),
  runId: text("run_id").notNull(),
  email: text("email").notNull(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token").notNull(),
  idToken: text("id_token").notNull(),
  tokenType: text("token_type").notNull(),
  expiresIn: integer("expires_in").notNull(),
  expiresAt: text("expires_at").notNull(),
  clientId: text("client_id").notNull(),
  scope: text("scope").notNull(),
  baseUrl: text("base_url").notNull(),
  headersJson: text("headers_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  runIdKey: uniqueIndex("grok_oauth_credentials_run_id_key").on(table.runId),
}));

export const grokAccountRuns = sqliteTable("grok_account_runs", {
  runId: text("run_id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => grokAccounts.id, { onDelete: "cascade" }),
  flowId: text("flow_id").notNull(),
  status: text("status").notNull(),
  errorText: text("error_text"),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  accountIndex: index("grok_account_runs_account_index").on(table.accountId, table.startedAt),
}));

export const grokAccountImports = sqliteTable("grok_account_imports", {
  id: text("id").primaryKey(),
  origin: text("origin").notNull(),
  contentSha256: text("content_sha256").notNull(),
  importedCount: integer("imported_count").notNull(),
  updatedCount: integer("updated_count").notNull(),
  skippedCount: integer("skipped_count").notNull(),
  totalCount: integer("total_count").notNull(),
  createdAt: text("created_at").notNull(),
});

export const grokCredentialDeliveries = sqliteTable("grok_credential_deliveries", {
  id: text("id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => grokAccounts.id, { onDelete: "cascade" }),
  target: text("target").notNull(),
  status: text("status").notNull(),
  errorText: text("error_text"),
  attemptedAt: text("attempted_at").notNull(),
  deliveredAt: text("delivered_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  accountTargetIndex: index("grok_credential_deliveries_account_target_index").on(
    table.accountId,
    table.target,
    table.attemptedAt,
  ),
}));

export const tokens = sqliteTable("openai_oauth_credentials", {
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
  runIdIndex: uniqueIndex("openai_oauth_credentials_run_id_unique").on(table.runId),
}));

export const openAiAgentIdentities = sqliteTable("openai_agent_identities", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  accountId: text("account_id").notNull(),
  chatgptUserId: text("chatgpt_user_id").notNull(),
  email: text("email").notNull(),
  planType: text("plan_type").notNull(),
  chatgptAccountIsFedramp: integer("chatgpt_account_is_fedramp", { mode: "boolean" }).notNull(),
  agentRuntimeId: text("agent_runtime_id").notNull(),
  agentPrivateKey: text("agent_private_key").notNull(),
  taskId: text("task_id"),
  authJson: text("auth_json").notNull(),
  sessionExpiresAt: text("session_expires_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  runIdIndex: uniqueIndex("openai_agent_identities_run_id_unique").on(table.runId),
  agentRuntimeIdIndex: uniqueIndex("openai_agent_identities_runtime_id_unique").on(table.agentRuntimeId),
}));

export const smsActivationBindings = sqliteTable("resource_sms_bindings", {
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
  smsBindingRunKey: uniqueIndex("resource_sms_bindings_run_key").on(table.runId),
  smsBindingActivationEmailKey: uniqueIndex("resource_sms_bindings_activation_email_key").on(
    table.activationId,
    table.email,
  ),
}));

export const smsCodeProductStrategyScopes = sqliteTable("resource_smscode_product_scopes", {
  scopeKey: text("scope_key").primaryKey(),
  countryId: integer("country_id").notNull(),
  platformId: integer("platform_id").notNull(),
  catalogProductId: integer("catalog_product_id").notNull(),
  operatorId: integer("operator_id").notNull(),
  preferredProductId: integer("preferred_product_id"),
  lastCheaperProbeAt: text("last_cheaper_probe_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  countryPlatformIndex: index("resource_smscode_product_scopes_country_platform_index").on(
    table.countryId,
    table.platformId,
  ),
}));

export const smsCodeProductStats = sqliteTable("resource_smscode_product_stats", {
  id: text("id").primaryKey(),
  scopeKey: text("scope_key").notNull(),
  productId: integer("product_id").notNull(),
  catalogProductId: integer("catalog_product_id").notNull(),
  priceUsd: text("price_usd").notNull(),
  available: integer("available").notNull(),
  operatorId: integer("operator_id").notNull(),
  successCount: integer("success_count").notNull(),
  timeoutCount: integer("timeout_count").notNull(),
  consecutiveTimeouts: integer("consecutive_timeouts").notNull(),
  cooldownUntil: text("cooldown_until"),
  lastSelectedAt: text("last_selected_at"),
  lastSuccessAt: text("last_success_at"),
  lastTimeoutAt: text("last_timeout_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  scopeProductKey: uniqueIndex("resource_smscode_product_stats_scope_product_key").on(
    table.scopeKey,
    table.productId,
  ),
  cooldownIndex: index("resource_smscode_product_stats_cooldown_index").on(
    table.scopeKey,
    table.cooldownUntil,
  ),
}));

export const mailboxPoolEntries = sqliteTable("resource_mailboxes", {
  id: text("id").primaryKey(),
  providerId: text("provider_id").notNull(),
  email: text("email").notNull(),
  status: text("status").notNull(),
  note: text("note"),
  cooldownUntil: text("cooldown_until"),
  lastUsedAt: text("last_used_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  providerEmailKey: uniqueIndex("resource_mailboxes_provider_email_key").on(table.providerId, table.email),
}));

export const oauthMailboxPoolEntries = sqliteTable("resource_oauth_mailboxes", {
  id: text("id").primaryKey(),
  providerId: text("provider_id").notNull(),
  email: text("email").notNull(),
  status: text("status").notNull(),
  note: text("note"),
  cooldownUntil: text("cooldown_until"),
  lastUsedAt: text("last_used_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => ({
  providerIndex: index("resource_oauth_mailboxes_provider_index").on(table.providerId, table.createdAt),
}));

export const sub2ApiDisabledAccounts = sqliteTable("integration_sub2api_disabled_accounts", {
  accountId: integer("account_id").primaryKey(),
  email: text("email").notNull(),
  reason: text("reason"),
  disabledAt: text("disabled_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
