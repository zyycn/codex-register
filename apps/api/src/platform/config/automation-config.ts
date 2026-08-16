import fs from "fs";
import path from "path";

import type {
  AutomationConfig,
  AutomationSource,
  BrowserProfile,
  FingerprintChromiumConfig,
  HumanPreset,
  MailConfig,
  OAuthConfig,
  SignupScenario,
  SmsConfig,
} from "../../registration/automation/automation.types";

export const DB_BACKED_MAIL_FIELDS = [
  "provider",
  "apiBase",
  "catchmailApiBase",
  "catchmailDomains",
  "adminEmail",
  "adminPassword",
  "adminToken",
  "domain",
  "otpTimeoutMs",
  "pollIntervalMs",
] as const;

export const DB_BACKED_SMS_FIELDS = [
  "provider",
  "smsMaxSuccessfulTokenBindings",
  "smsCodeGgApiKey",
  "smsCodeGgBaseUrl",
  "smsCodeGgCountryId",
  "smsCodeGgPlatformId",
  "smsCodeGgProductId",
  "smsCodeGgCatalogProductId",
  "smsCodeGgOperatorId",
  "smsCodeGgMinPrice",
  "smsCodeGgMaxPrice",
  "smsCodeGgPreferProvider",
  "smsCodeGgPolicy",
  "smsCodeGgPollAttempts",
  "smsCodeGgPollIntervalMs",
  "heroSmsApiKey",
  "heroSmsBaseUrl",
  "heroSmsService",
  "heroSmsCountry",
  "heroSmsOperator",
  "heroSmsMinPrice",
  "heroSmsMaxPrice",
  "heroSmsPollAttempts",
  "heroSmsPollIntervalMs",
  "smsPoolApiKey",
  "smsPoolBaseUrl",
  "smsPoolService",
  "smsPoolCountry",
  "smsPoolPool",
  "smsPoolPreferredPhoneNumber",
  "smsPoolMaxPrice",
  "smsPoolPricingOption",
  "smsPoolPollAttempts",
  "smsPoolPollIntervalMs",
  "smsBowerApiKey",
  "smsBowerBaseUrl",
  "smsBowerService",
  "smsBowerCountry",
  "smsBowerPreferredPhoneNumber",
  "smsBowerMinPrice",
  "smsBowerMaxPrice",
  "smsBowerPollAttempts",
  "smsBowerPollIntervalMs",
  "grizzlySmsApiKey",
  "grizzlySmsBaseUrl",
  "grizzlySmsService",
  "grizzlySmsCountry",
  "grizzlySmsPreferredPhoneNumber",
  "grizzlySmsMinPrice",
  "grizzlySmsMaxPrice",
  "grizzlySmsPollAttempts",
  "grizzlySmsPollIntervalMs",
] as const;

export const DB_BACKED_PROVIDER_FIELDS = [
  "providerId",
  "providerFlow",
] as const;
export const DB_BACKED_AUTOMATION_FIELDS = [
  "signupScenario",
  "agentIdentityEnabled",
] as const;

type DbBackedMailField = (typeof DB_BACKED_MAIL_FIELDS)[number];
type DbBackedSmsField = (typeof DB_BACKED_SMS_FIELDS)[number];
type DbBackedProviderField = (typeof DB_BACKED_PROVIDER_FIELDS)[number];
type DbBackedAutomationField = (typeof DB_BACKED_AUTOMATION_FIELDS)[number];
export type RuntimeMailOverrides = Partial<Pick<MailConfig, DbBackedMailField>>;
export type RuntimeSmsOverrides = Partial<Pick<SmsConfig, DbBackedSmsField>>;
export type RuntimeProviderOverrides = Partial<Pick<AutomationConfig, DbBackedProviderField>>;
export type RuntimeAutomationOverrides = Partial<Pick<AutomationConfig, DbBackedAutomationField>>;

export type RuntimeConfigOverrides = {
  providerId?: AutomationSource;
  providerFlow?: string;
  signupScenario?: SignupScenario;
  agentIdentityEnabled?: boolean;
  mail?: RuntimeMailOverrides;
  sms?: RuntimeSmsOverrides;
  sub2apiEnabled?: boolean;
  sub2apiApiUrl?: string;
  sub2apiApiKey?: string;
  sub2apiGroupIds?: string;
  sub2apiAccountPriority?: number;
  cprImportEnabled?: boolean;
  cprImportApiUrl?: string;
  cprImportAdminKey?: string;
};

export function loadConfigFromEnv(source?: Record<string, string | undefined>): AutomationConfig {
  return normalizeAutomationConfig(buildRawConfigFromEnv(source ?? readMergedEnvSource()));
}

export function defaultRuntimeOverrides(): RuntimeConfigOverrides {
  return {
    providerId: "grok",
    providerFlow: "oauth-only",
    signupScenario: "chatgpt",
    agentIdentityEnabled: false,
    mail: {
      provider: "mailpool",
      apiBase: "",
      catchmailApiBase: "https://api.catchmail.io",
      catchmailDomains: [],
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      otpTimeoutMs: 60000,
      pollIntervalMs: 3000,
    },
    sms: {
      provider: "none",
      smsMaxSuccessfulTokenBindings: 3,
      smsCodeGgApiKey: "",
      smsCodeGgBaseUrl: "https://api.smscode.gg",
      smsCodeGgCountryId: 0,
      smsCodeGgPlatformId: 0,
      smsCodeGgProductId: 0,
      smsCodeGgCatalogProductId: 0,
      smsCodeGgOperatorId: 0,
      smsCodeGgMinPrice: "",
      smsCodeGgMaxPrice: "",
      smsCodeGgPreferProvider: "",
      smsCodeGgPolicy: "cheapest",
      smsCodeGgPollAttempts: 48,
      smsCodeGgPollIntervalMs: 5000,
      heroSmsApiKey: "",
      heroSmsBaseUrl: "https://hero-sms.com/stubs/handler_api.php",
      heroSmsService: "dr",
      heroSmsCountry: 182,
      heroSmsOperator: "",
      heroSmsMinPrice: 0,
      heroSmsMaxPrice: 0.3,
      heroSmsPollAttempts: 48,
      heroSmsPollIntervalMs: 5000,
      smsPoolApiKey: "",
      smsPoolBaseUrl: "https://api.smspool.net",
      smsPoolService: "671",
      smsPoolCountry: 1,
      smsPoolPool: "",
      smsPoolPreferredPhoneNumber: "",
      smsPoolMaxPrice: 0.3,
      smsPoolPricingOption: 1,
      smsPoolPollAttempts: 48,
      smsPoolPollIntervalMs: 5000,
      smsBowerApiKey: "",
      smsBowerBaseUrl: "https://smsbower.page/stubs/handler_api.php",
      smsBowerService: "dr",
      smsBowerCountry: 1,
      smsBowerPreferredPhoneNumber: "",
      smsBowerMinPrice: 0,
      smsBowerMaxPrice: 0.3,
      smsBowerPollAttempts: 48,
      smsBowerPollIntervalMs: 5000,
      grizzlySmsApiKey: "",
      grizzlySmsBaseUrl: "https://api.grizzlysms.com/stubs/handler_api.php",
      grizzlySmsService: "dr",
      grizzlySmsCountry: 1,
      grizzlySmsPreferredPhoneNumber: "",
      grizzlySmsMinPrice: 0,
      grizzlySmsMaxPrice: 0.3,
      grizzlySmsPollAttempts: 48,
      grizzlySmsPollIntervalMs: 5000,
    },
    sub2apiEnabled: false,
    sub2apiApiUrl: "",
    sub2apiApiKey: "",
    sub2apiGroupIds: "",
    sub2apiAccountPriority: 1,
    cprImportEnabled: false,
    cprImportApiUrl: "",
    cprImportAdminKey: "",
  };
}

export function defaultRuntimeOverridesFromEnv(source?: Record<string, string | undefined>): RuntimeConfigOverrides {
  const env = source ?? readMergedEnvSource();
  const fallback = defaultRuntimeOverrides();
  const raw = buildRawConfigFromEnv(env);
  const sub2apiApiUrl = String(env.SUB2API_API_URL ?? "").trim();
  const sub2apiApiKey = String(env.SUB2API_API_KEY ?? "").trim();
  const cprImportApiUrl = String(env.CPR_IMPORT_API_URL ?? "").trim();
  const cprImportAdminKey = String(env.CPR_IMPORT_ADMIN_KEY ?? "").trim();
  return {
    ...fallback,
    providerId: normalizeProviderId(raw.providerId),
    providerFlow: normalizeProviderFlow(raw.providerFlow),
    signupScenario: normalizeSignupScenario(raw.signupScenario),
    agentIdentityEnabled: Boolean(raw.agentIdentityEnabled),
    sms: pickRuntimeSmsOverrides(normalizeSmsConfig(readObject(raw.sms))),
    sub2apiEnabled: Boolean(sub2apiApiUrl && sub2apiApiKey),
    sub2apiApiUrl,
    sub2apiApiKey,
    sub2apiGroupIds: String(env.SUB2API_GROUP_IDS ?? "").trim(),
    sub2apiAccountPriority: Math.round(resolveNonNegativeNumber(env.SUB2API_ACCOUNT_PRIORITY, 1)),
    cprImportEnabled: Boolean(cprImportApiUrl && cprImportAdminKey),
    cprImportApiUrl,
    cprImportAdminKey,
  };
}

function pickRuntimeSmsOverrides(config: SmsConfig): RuntimeSmsOverrides {
  return {
    provider: config.provider,
    smsMaxSuccessfulTokenBindings: config.smsMaxSuccessfulTokenBindings,
    smsCodeGgApiKey: config.smsCodeGgApiKey,
    smsCodeGgBaseUrl: config.smsCodeGgBaseUrl,
    smsCodeGgCountryId: config.smsCodeGgCountryId,
    smsCodeGgPlatformId: config.smsCodeGgPlatformId,
    smsCodeGgProductId: config.smsCodeGgProductId,
    smsCodeGgCatalogProductId: config.smsCodeGgCatalogProductId,
    smsCodeGgOperatorId: config.smsCodeGgOperatorId,
    smsCodeGgMinPrice: config.smsCodeGgMinPrice,
    smsCodeGgMaxPrice: config.smsCodeGgMaxPrice,
    smsCodeGgPreferProvider: config.smsCodeGgPreferProvider,
    smsCodeGgPolicy: config.smsCodeGgPolicy,
    smsCodeGgPollAttempts: config.smsCodeGgPollAttempts,
    smsCodeGgPollIntervalMs: config.smsCodeGgPollIntervalMs,
    heroSmsApiKey: config.heroSmsApiKey,
    heroSmsBaseUrl: config.heroSmsBaseUrl,
    heroSmsService: config.heroSmsService,
    heroSmsCountry: config.heroSmsCountry,
    heroSmsOperator: config.heroSmsOperator,
    heroSmsMinPrice: config.heroSmsMinPrice,
    heroSmsMaxPrice: config.heroSmsMaxPrice,
    heroSmsPollAttempts: config.heroSmsPollAttempts,
    heroSmsPollIntervalMs: config.heroSmsPollIntervalMs,
    smsPoolApiKey: config.smsPoolApiKey,
    smsPoolBaseUrl: config.smsPoolBaseUrl,
    smsPoolService: config.smsPoolService,
    smsPoolCountry: config.smsPoolCountry,
    smsPoolPool: config.smsPoolPool,
    smsPoolPreferredPhoneNumber: config.smsPoolPreferredPhoneNumber,
    smsPoolMaxPrice: config.smsPoolMaxPrice,
    smsPoolPricingOption: config.smsPoolPricingOption,
    smsPoolPollAttempts: config.smsPoolPollAttempts,
    smsPoolPollIntervalMs: config.smsPoolPollIntervalMs,
    smsBowerApiKey: config.smsBowerApiKey,
    smsBowerBaseUrl: config.smsBowerBaseUrl,
    smsBowerService: config.smsBowerService,
    smsBowerCountry: config.smsBowerCountry,
    smsBowerPreferredPhoneNumber: config.smsBowerPreferredPhoneNumber,
    smsBowerMinPrice: config.smsBowerMinPrice,
    smsBowerMaxPrice: config.smsBowerMaxPrice,
    smsBowerPollAttempts: config.smsBowerPollAttempts,
    smsBowerPollIntervalMs: config.smsBowerPollIntervalMs,
    grizzlySmsApiKey: config.grizzlySmsApiKey,
    grizzlySmsBaseUrl: config.grizzlySmsBaseUrl,
    grizzlySmsService: config.grizzlySmsService,
    grizzlySmsCountry: config.grizzlySmsCountry,
    grizzlySmsPreferredPhoneNumber: config.grizzlySmsPreferredPhoneNumber,
    grizzlySmsMinPrice: config.grizzlySmsMinPrice,
    grizzlySmsMaxPrice: config.grizzlySmsMaxPrice,
    grizzlySmsPollAttempts: config.grizzlySmsPollAttempts,
    grizzlySmsPollIntervalMs: config.grizzlySmsPollIntervalMs,
  };
}

function normalizeAutomationConfig(parsed: Record<string, unknown>): AutomationConfig {
  const source = parsed;
  const providerId = normalizeProviderId(source.providerId);

  const config = {
    providerId,
    providerFlow: normalizeProviderFlow(source.providerFlow),
    browser: {
      profile: normalizeBrowserProfile(source.browserProfile),
      path: resolveFromAppRoot(source.browserPath),
      locale: String(source.locale ?? "zh-CN").trim() || "zh-CN",
      acceptLanguage: String(source.acceptLanguage ?? "").trim(),
      fingerprintSeed: String(source.fingerprintSeed ?? "").trim(),
      fingerprintRandom: Boolean(source.fingerprintRandom ?? false),
      fingerprintChromium: normalizeFingerprintChromiumConfig(readObject(source.fingerprintChromium)),
    },
    package: {
      slowMo: resolveNonNegativeNumber(source.slowMo, 0),
      debugPort: resolveOptionalPositiveInteger(source.debugPort),
      debugKeepBrowserOpen: Boolean(source.debugKeepBrowserOpen ?? false),
      browserVisible: Boolean(source.browserVisible ?? false),
      navigationTimeoutMs: resolvePositiveNumber(source.navigationTimeoutMs, 30000),
      flowDelayMs: resolvePositiveNumber(source.flowDelayMs, 120),
      artifactsDir: resolveFromAppRoot(source.artifactsDir ?? "./runtime/artifacts"),
      userDataDirBase: resolveFromAppRoot(source.userDataDirBase ?? "./runtime/profiles"),
      databasePath: resolveFromAppRoot(source.databasePath ?? ""),
      cloakbrowser: normalizeCloakBrowserConfig(readObject(source.cloakbrowser)),
    },
    signupScenario: normalizeSignupScenario(source.signupScenario),
    agentIdentityEnabled: Boolean(source.agentIdentityEnabled ?? false),
    startUrl: String(source.startUrl ?? "").trim(),
    mail: normalizeMailConfig(readObject(source.mail)),
    sms: normalizeSmsConfig(readObject(source.sms)),
    oauth: normalizeOAuthConfig(readObject(source.oauth)),
    sub2apiEnabled: Boolean(source.sub2apiEnabled ?? false),
    sub2apiApiUrl: String(source.sub2apiApiUrl ?? "").trim(),
    sub2apiApiKey: String(source.sub2apiApiKey ?? "").trim(),
    sub2apiGroupIds: String(source.sub2apiGroupIds ?? "").trim(),
    sub2apiAccountPriority: Math.round(resolveNonNegativeNumber(source.sub2apiAccountPriority, 1)),
    cprImportEnabled: Boolean(source.cprImportEnabled ?? false),
    cprImportApiUrl: String(source.cprImportApiUrl ?? "").trim(),
    cprImportAdminKey: String(source.cprImportAdminKey ?? "").trim(),
  };

  if (config.browser.path && !fs.existsSync(config.browser.path)) {
    throw new Error(`Configured browserPath was not found: ${config.browser.path}`);
  }

  return config;
}

export function applyRuntimeOverrides(
  config: AutomationConfig,
  overrides: RuntimeConfigOverrides | null | undefined,
): AutomationConfig {
  if (!overrides) {
    return config;
  }

  if (overrides.mail) {
    for (const key of DB_BACKED_MAIL_FIELDS) {
      const next = overrides.mail[key];
      if (next !== undefined) {
        applyMailOverride(config.mail, key, next);
      }
    }
  }

  if (overrides.sms) {
    for (const key of DB_BACKED_SMS_FIELDS) {
      const next = overrides.sms[key];
      if (next !== undefined) {
        applySmsOverride(config.sms, key, next);
      }
    }
  }

  if (overrides.providerId !== undefined) {
    config.providerId = normalizeProviderId(overrides.providerId);
  }
  if (overrides.providerFlow !== undefined) {
    config.providerFlow = normalizeProviderFlow(overrides.providerFlow);
  }
  if (overrides.signupScenario !== undefined) {
    config.signupScenario = normalizeSignupScenario(overrides.signupScenario);
  }
  if (overrides.agentIdentityEnabled !== undefined) {
    config.agentIdentityEnabled = Boolean(overrides.agentIdentityEnabled);
  }

  if (overrides.sub2apiEnabled !== undefined) {
    config.sub2apiEnabled = Boolean(overrides.sub2apiEnabled);
  }
  if (overrides.sub2apiApiUrl !== undefined) {
    config.sub2apiApiUrl = String(overrides.sub2apiApiUrl ?? "").trim();
  }
  if (overrides.sub2apiApiKey !== undefined) {
    config.sub2apiApiKey = String(overrides.sub2apiApiKey ?? "").trim();
  }
  if (overrides.sub2apiGroupIds !== undefined) {
    config.sub2apiGroupIds = String(overrides.sub2apiGroupIds ?? "").trim();
  }
  if (overrides.sub2apiAccountPriority !== undefined) {
    config.sub2apiAccountPriority = Math.round(resolveNonNegativeNumber(overrides.sub2apiAccountPriority, 1));
  }
  if (overrides.cprImportEnabled !== undefined) {
    config.cprImportEnabled = Boolean(overrides.cprImportEnabled);
  }
  if (overrides.cprImportApiUrl !== undefined) {
    config.cprImportApiUrl = String(overrides.cprImportApiUrl ?? "").trim();
  }
  if (overrides.cprImportAdminKey !== undefined) {
    config.cprImportAdminKey = String(overrides.cprImportAdminKey ?? "").trim();
  }
  if (!config.sub2apiApiUrl || !config.sub2apiApiKey) {
    config.sub2apiEnabled = false;
  }
  if (!config.cprImportApiUrl || !config.cprImportAdminKey) {
    config.cprImportEnabled = false;
  }

  return config;
}

function applyMailOverride<K extends DbBackedMailField>(
  mail: MailConfig,
  key: K,
  value: RuntimeMailOverrides[K],
): void {
  mail[key] = value as MailConfig[K];
}

function applySmsOverride<K extends DbBackedSmsField>(
  sms: SmsConfig,
  key: K,
  value: RuntimeSmsOverrides[K],
): void {
  sms[key] = value as SmsConfig[K];
}

function resolveFromAppRoot(value: unknown): string {
  if (!value) {
    return "";
  }

  const raw = String(value);
  if (path.isAbsolute(raw)) {
    return raw;
  }

  return path.resolve(getWorkspaceRoot(), raw);
}

function getWorkspaceRoot(): string {
  return path.resolve(__dirname, "..", "..", "..", "..", "..");
}

function normalizeMailConfig(mail: Record<string, unknown> | undefined): MailConfig {
  const source = mail ?? {};
  const provider = normalizeMailProvider(source.provider);

  return {
    provider,
    apiBase: String(source.apiBase ?? "https://unitach.cc").trim(),
    catchmailApiBase: String(source.catchmailApiBase ?? "https://api.catchmail.io").trim(),
    catchmailDomains: normalizeMailDomains(source.catchmailDomains),
    adminEmail: String(source.adminEmail ?? "").trim(),
    adminPassword: String(source.adminPassword ?? "").trim(),
    adminToken: String(source.adminToken ?? "").trim(),
    domain: String(source.domain ?? "").trim(),
    subdomain: String(source.subdomain ?? "").trim(),
    mailPoolEmail: String(source.mailPoolEmail ?? "").trim(),
    otpTimeoutMs: Number(source.otpTimeoutMs ?? 60000) || 60000,
    pollIntervalMs: Number(source.pollIntervalMs ?? 3000) || 3000,
    email: String(source.email ?? "").trim(),
    codes: Array.isArray(source.codes) ? source.codes.map((item) => String(item ?? "").trim()).filter(Boolean) : [],
  };
}

export function normalizeMailProvider(value: unknown): string {
  const provider = String(value || "mailpool").trim().toLowerCase();
  if (provider === "cfworker" || provider === "catchmail" || provider === "mailpool" || provider === "oauth-mailpool" || provider === "memory") {
    return provider;
  }
  throw new Error(`Unsupported mail provider: ${value}. 当前仅支持 cfworker / catchmail / mailpool / oauth-mailpool / memory。`);
}

export function normalizeMailDomains(value: unknown): string[] {
  const source = Array.isArray(value) ? value : String(value || "").split(/[\s,，]+/);
  const domains: string[] = [];
  const seen = new Set<string>();
  for (const item of source) {
    const domain = String(item || "")
      .trim()
      .replace(/^@/, "")
      .replace(/\.+$/, "")
      .toLowerCase();
    if (!domain || seen.has(domain) || !isMailDomain(domain)) {
      continue;
    }
    seen.add(domain);
    domains.push(domain);
  }
  return domains;
}

function isMailDomain(value: string): boolean {
  return value.length <= 253
    && value.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function normalizeSmsConfig(sms: Record<string, unknown> | undefined): SmsConfig {
  const source = sms ?? {};
  return {
    provider: normalizeSmsProvider(source.provider),
    smsMaxSuccessfulTokenBindings: normalizeSmsMaxSuccessfulTokenBindings(source.smsMaxSuccessfulTokenBindings),
    smsCodeGgApiKey: String(source.smsCodeGgApiKey ?? "").trim(),
    smsCodeGgBaseUrl: String(source.smsCodeGgBaseUrl ?? "https://api.smscode.gg").trim() || "https://api.smscode.gg",
    smsCodeGgCountryId: Math.round(resolveNonNegativeNumber(source.smsCodeGgCountryId, 0)),
    smsCodeGgPlatformId: Math.round(resolveNonNegativeNumber(source.smsCodeGgPlatformId, 0)),
    smsCodeGgProductId: Math.round(resolveNonNegativeNumber(source.smsCodeGgProductId, 0)),
    smsCodeGgCatalogProductId: Math.round(resolveNonNegativeNumber(source.smsCodeGgCatalogProductId, 0)),
    smsCodeGgOperatorId: Math.round(resolveNonNegativeNumber(source.smsCodeGgOperatorId, 0)),
    smsCodeGgMinPrice: normalizeOptionalUsdAmount(source.smsCodeGgMinPrice),
    smsCodeGgMaxPrice: normalizeOptionalUsdAmount(source.smsCodeGgMaxPrice),
    smsCodeGgPreferProvider: String(source.smsCodeGgPreferProvider ?? "").trim(),
    smsCodeGgPolicy: normalizeSmsCodeGgPolicy(source.smsCodeGgPolicy),
    smsCodeGgPollAttempts: Math.round(resolvePositiveNumber(source.smsCodeGgPollAttempts, 48)),
    smsCodeGgPollIntervalMs: Math.round(resolvePositiveNumber(source.smsCodeGgPollIntervalMs, 5000)),
    heroSmsApiKey: String(source.heroSmsApiKey ?? "").trim(),
    heroSmsBaseUrl: String(source.heroSmsBaseUrl ?? "https://hero-sms.com/stubs/handler_api.php").trim(),
    heroSmsService: String(source.heroSmsService ?? "dr").trim() || "dr",
    heroSmsCountry: resolvePositiveNumber(source.heroSmsCountry, 182),
    heroSmsOperator: String(source.heroSmsOperator ?? "").trim(),
    heroSmsMinPrice: resolveNonNegativeNumber(source.heroSmsMinPrice, 0),
    heroSmsMaxPrice: resolveNonNegativeNumber(source.heroSmsMaxPrice, 0.3),
    heroSmsPollAttempts: Math.round(resolvePositiveNumber(source.heroSmsPollAttempts, 48)),
    heroSmsPollIntervalMs: Math.round(resolvePositiveNumber(source.heroSmsPollIntervalMs, 5000)),
    smsPoolApiKey: String(source.smsPoolApiKey ?? "").trim(),
    smsPoolBaseUrl: String(source.smsPoolBaseUrl ?? "https://api.smspool.net").trim(),
    smsPoolService: String(source.smsPoolService ?? "671").trim() || "671",
    smsPoolCountry: Math.round(resolvePositiveNumber(source.smsPoolCountry, 1)),
    smsPoolPool: String(source.smsPoolPool ?? "").trim(),
    smsPoolPreferredPhoneNumber: normalizePhoneNumberDigits(source.smsPoolPreferredPhoneNumber),
    smsPoolMaxPrice: resolveNonNegativeNumber(source.smsPoolMaxPrice, 0.3),
    smsPoolPricingOption: normalizeSmsPoolPricingOption(source.smsPoolPricingOption),
    smsPoolPollAttempts: Math.round(resolvePositiveNumber(source.smsPoolPollAttempts, 48)),
    smsPoolPollIntervalMs: Math.round(resolvePositiveNumber(source.smsPoolPollIntervalMs, 5000)),
    smsBowerApiKey: String(source.smsBowerApiKey ?? "").trim(),
    smsBowerBaseUrl: String(source.smsBowerBaseUrl ?? "https://smsbower.page/stubs/handler_api.php").trim(),
    smsBowerService: String(source.smsBowerService ?? "dr").trim() || "dr",
    smsBowerCountry: Math.round(resolvePositiveNumber(source.smsBowerCountry, 1)),
    smsBowerPreferredPhoneNumber: normalizePhoneNumberDigits(source.smsBowerPreferredPhoneNumber),
    smsBowerMinPrice: resolveNonNegativeNumber(source.smsBowerMinPrice, 0),
    smsBowerMaxPrice: resolveNonNegativeNumber(source.smsBowerMaxPrice, 0.3),
    smsBowerPollAttempts: Math.round(resolvePositiveNumber(source.smsBowerPollAttempts, 48)),
    smsBowerPollIntervalMs: Math.round(resolvePositiveNumber(source.smsBowerPollIntervalMs, 5000)),
    grizzlySmsApiKey: String(source.grizzlySmsApiKey ?? "").trim(),
    grizzlySmsBaseUrl: String(source.grizzlySmsBaseUrl ?? "https://api.grizzlysms.com/stubs/handler_api.php").trim(),
    grizzlySmsService: String(source.grizzlySmsService ?? "dr").trim() || "dr",
    grizzlySmsCountry: Math.round(resolvePositiveNumber(source.grizzlySmsCountry, 1)),
    grizzlySmsPreferredPhoneNumber: normalizePhoneNumberDigits(source.grizzlySmsPreferredPhoneNumber),
    grizzlySmsMinPrice: resolveNonNegativeNumber(source.grizzlySmsMinPrice, 0),
    grizzlySmsMaxPrice: resolveNonNegativeNumber(source.grizzlySmsMaxPrice, 0.3),
    grizzlySmsPollAttempts: Math.round(resolvePositiveNumber(source.grizzlySmsPollAttempts, 48)),
    grizzlySmsPollIntervalMs: Math.round(resolvePositiveNumber(source.grizzlySmsPollIntervalMs, 5000)),
  };
}

export function normalizeSmsProvider(value: unknown): string {
  const provider = String(value || "none").trim().toLowerCase();
  if (provider === "smscode.gg" || provider === "smscode-gg") {
    return "smscode";
  }
  if (provider === "smspool") {
    return "sms-pool";
  }
  if (provider === "sms-bower") {
    return "smsbower";
  }
  if (provider === "grizzly-sms" || provider === "grizzly") {
    return "grizzlysms";
  }
  if (provider === "none" || provider === "smscode" || provider === "herosms" || provider === "sms-pool" || provider === "smsbower" || provider === "grizzlysms") {
    return provider;
  }
  throw new Error(`Unsupported sms provider: ${value}. 当前仅支持 none / smscode / herosms / sms-pool / smsbower / grizzlysms。`);
}

function normalizeOptionalUsdAmount(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return "";
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 && /^\d+(?:\.\d+)?$/.test(raw) ? raw : "";
}

function normalizeSmsCodeGgPolicy(value: unknown): "cheapest" | "best_success" {
  return String(value ?? "").trim().toLowerCase() === "best_success" ? "best_success" : "cheapest";
}

function normalizePhoneNumberDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function normalizeOAuthConfig(oauth: Record<string, unknown> | undefined): OAuthConfig {
  const source = oauth ?? {};

  return {
    issuer: String(source.issuer ?? "https://auth.openai.com").trim(),
    clientId: String(source.clientId ?? "app_EMoamEEZ73f0CkXaXp7hrann").trim(),
    redirectUri: String(source.redirectUri ?? "http://localhost:1455/auth/callback").trim(),
    scope: String(source.scope ?? "openid profile email offline_access api.connectors.read api.connectors.invoke").trim(),
    consentPathFragment: String(source.consentPathFragment ?? "/sign-in-with-chatgpt/codex/consent").trim(),
  };
}

function normalizeCloakBrowserConfig(source: Record<string, unknown> | undefined) {
  const value = source ?? {};
  return {
    geoip: value.geoip === undefined ? true : Boolean(value.geoip),
    humanize: Boolean(value.humanize ?? false),
    humanPreset: normalizeHumanPreset(value.humanPreset),
    stealthArgs: value.stealthArgs === undefined ? true : Boolean(value.stealthArgs),
  };
}

function normalizeFingerprintChromiumConfig(source: Record<string, unknown> | undefined): FingerprintChromiumConfig {
  const value = source ?? {};
  return {
    brand: String(value.brand ?? "").trim(),
    platform: String(value.platform ?? "").trim(),
    extraArgs: Array.isArray(value.extraArgs)
      ? value.extraArgs.map((item) => String(item ?? "").trim()).filter(Boolean)
      : [],
  };
}

function resolvePositiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function resolveNonNegativeNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

function normalizeSmsPoolPricingOption(value: unknown): number {
  const parsed = Math.round(Number(value));
  return parsed === 0 ? 0 : 1;
}

export function normalizeSmsMaxSuccessfulTokenBindings(value: unknown): number {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3;
}

function resolveOptionalPositiveInteger(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return parsed;
}

function readObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function buildRawConfigFromEnv(source: Record<string, string | undefined>): Record<string, unknown> {
  const providerId = source.REGISTRATION_PROVIDER ?? "grok";
  const providerFlow = source.REGISTRATION_FLOW ?? "oauth-only";
  return {
    providerId,
    providerFlow,
    browserProfile: source.BROWSER_PROFILE ?? "default",
    browserPath: source.BROWSER_PATH ?? "",
    slowMo: resolveNumberEnv(source.SLOW_MO, 0),
    signupScenario: source.SIGNUP_SCENARIO ?? "chatgpt",
    agentIdentityEnabled: resolveBooleanEnv(source.OPENAI_AGENT_IDENTITY_ENABLED, false),
    startUrl: source.START_URL ?? "",
    locale: source.LOCALE ?? "zh-CN",
    acceptLanguage: source.ACCEPT_LANGUAGE ?? "zh-CN,zh;q=0.9,en;q=0.8",
    fingerprintRandom: resolveBooleanEnv(source.FINGERPRINT_RANDOM, true),
    fingerprintSeed: source.FINGERPRINT_SEED ?? "",
    cloakbrowser: {
      geoip: resolveBooleanEnv(source.BROWSER_GEOIP, true),
      humanize: resolveBooleanEnv(source.BROWSER_HUMANIZE, false),
      humanPreset: source.BROWSER_HUMAN_PRESET ?? "careful",
      stealthArgs: resolveBooleanEnv(source.BROWSER_STEALTH_ARGS, true),
    },
    fingerprintChromium: {
      brand: source.FINGERPRINT_CHROMIUM_BRAND ?? "",
      platform: source.FINGERPRINT_CHROMIUM_PLATFORM ?? "",
      extraArgs: parseEnvList(source.FINGERPRINT_CHROMIUM_EXTRA_ARGS),
    },
    flowDelayMs: resolveNumberEnv(source.FLOW_DELAY_MS, 120),
    debugPort: resolveOptionalNumberEnv(source.DEBUG_PORT),
    debugKeepBrowserOpen: resolveBooleanEnv(source.DEBUG_KEEP_BROWSER_OPEN, false),
    browserVisible: resolveBooleanEnv(source.DEBUG_BROWSER_VISIBLE, false),
    navigationTimeoutMs: resolveNumberEnv(source.NAVIGATION_TIMEOUT_MS, 30000),
    artifactsDir: source.ARTIFACTS_DIR ?? "./runtime/artifacts",
    userDataDirBase: source.USER_DATA_DIR_BASE ?? "./runtime/profiles",
    databasePath: source.DATABASE_PATH ?? "./runtime/data/data.db",
    sms: {
      provider: source.SMS_PROVIDER ?? "none",
      smsMaxSuccessfulTokenBindings: resolveNumberEnv(source.SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS, 3),
      smsCodeGgApiKey: source.SMSCODE_GG_API_KEY ?? source.SMSCODE_TOKEN ?? "",
      smsCodeGgBaseUrl: source.SMSCODE_GG_BASE_URL ?? source.SMSCODE_BASE_URL ?? "https://api.smscode.gg",
      smsCodeGgCountryId: resolveNumberEnv(source.SMSCODE_GG_COUNTRY_ID ?? source.SMSCODE_COUNTRY_ID, 0),
      smsCodeGgPlatformId: resolveNumberEnv(source.SMSCODE_GG_PLATFORM_ID ?? source.SMSCODE_PLATFORM_ID, 0),
      smsCodeGgProductId: resolveNumberEnv(source.SMSCODE_GG_PRODUCT_ID ?? source.SMSCODE_PRODUCT_ID, 0),
      smsCodeGgCatalogProductId: resolveNumberEnv(source.SMSCODE_GG_CATALOG_PRODUCT_ID ?? source.SMSCODE_CATALOG_PRODUCT_ID, 0),
      smsCodeGgOperatorId: resolveNumberEnv(source.SMSCODE_GG_OPERATOR_ID ?? source.SMSCODE_OPERATOR_ID, 0),
      smsCodeGgMinPrice: source.SMSCODE_GG_MIN_PRICE ?? source.SMSCODE_MIN_PRICE ?? "",
      smsCodeGgMaxPrice: source.SMSCODE_GG_MAX_PRICE ?? source.SMSCODE_MAX_PRICE ?? "",
      smsCodeGgPreferProvider: source.SMSCODE_GG_PREFER_PROVIDER ?? source.SMSCODE_PREFER_PROVIDER ?? "",
      smsCodeGgPolicy: source.SMSCODE_GG_POLICY ?? source.SMSCODE_POLICY ?? "cheapest",
      smsCodeGgPollAttempts: resolveNumberEnv(source.SMSCODE_GG_POLL_ATTEMPTS ?? source.SMSCODE_POLL_ATTEMPTS, 48),
      smsCodeGgPollIntervalMs: resolveNumberEnv(source.SMSCODE_GG_POLL_INTERVAL_MS ?? source.SMSCODE_POLL_INTERVAL_MS, 5000),
      heroSmsApiKey: source.HERO_SMS_API_KEY ?? "",
      heroSmsBaseUrl: source.HERO_SMS_BASE_URL ?? "https://hero-sms.com/stubs/handler_api.php",
      heroSmsService: source.HERO_SMS_SERVICE ?? "dr",
      heroSmsCountry: resolveNumberEnv(source.HERO_SMS_COUNTRY, 182),
      heroSmsOperator: source.HERO_SMS_OPERATOR ?? "",
      heroSmsMinPrice: resolveNumberEnv(source.HERO_SMS_MIN_PRICE, 0),
      heroSmsMaxPrice: resolveNumberEnv(source.HERO_SMS_MAX_PRICE, 0.3),
      heroSmsPollAttempts: resolveNumberEnv(source.HERO_SMS_POLL_ATTEMPTS, 48),
      heroSmsPollIntervalMs: resolveNumberEnv(source.HERO_SMS_POLL_INTERVAL_MS, 5000),
      smsPoolApiKey: source.SMS_POOL_API_KEY ?? source.SMSPOOL_API_KEY ?? "",
      smsPoolBaseUrl: source.SMS_POOL_BASE_URL ?? source.SMSPOOL_BASE_URL ?? "https://api.smspool.net",
      smsPoolService: source.SMS_POOL_SERVICE ?? source.SMSPOOL_SERVICE ?? "671",
      smsPoolCountry: resolveNumberEnv(source.SMS_POOL_COUNTRY ?? source.SMSPOOL_COUNTRY, 1),
      smsPoolPool: source.SMS_POOL_POOL ?? source.SMSPOOL_POOL ?? "",
      smsPoolMaxPrice: resolveNumberEnv(source.SMS_POOL_MAX_PRICE ?? source.SMSPOOL_MAX_PRICE, 0.3),
      smsPoolPricingOption: resolveNumberEnv(source.SMS_POOL_PRICING_OPTION ?? source.SMSPOOL_PRICING_OPTION, 1),
      smsPoolPollAttempts: resolveNumberEnv(source.SMS_POOL_POLL_ATTEMPTS ?? source.SMSPOOL_POLL_ATTEMPTS, 48),
      smsPoolPollIntervalMs: resolveNumberEnv(source.SMS_POOL_POLL_INTERVAL_MS ?? source.SMSPOOL_POLL_INTERVAL_MS, 5000),
      smsBowerApiKey: source.SMSBOWER_API_KEY ?? source.SMS_BOWER_API_KEY ?? "",
      smsBowerBaseUrl: source.SMSBOWER_BASE_URL ?? source.SMS_BOWER_BASE_URL ?? "https://smsbower.page/stubs/handler_api.php",
      smsBowerService: source.SMSBOWER_SERVICE ?? source.SMS_BOWER_SERVICE ?? "dr",
      smsBowerCountry: resolveNumberEnv(source.SMSBOWER_COUNTRY ?? source.SMS_BOWER_COUNTRY, 1),
      smsBowerPreferredPhoneNumber: source.SMSBOWER_PREFERRED_PHONE_NUMBER ?? source.SMS_BOWER_PREFERRED_PHONE_NUMBER ?? "",
      smsBowerMinPrice: resolveNumberEnv(source.SMSBOWER_MIN_PRICE ?? source.SMS_BOWER_MIN_PRICE, 0),
      smsBowerMaxPrice: resolveNumberEnv(source.SMSBOWER_MAX_PRICE ?? source.SMS_BOWER_MAX_PRICE, 0.3),
      smsBowerPollAttempts: resolveNumberEnv(source.SMSBOWER_POLL_ATTEMPTS ?? source.SMS_BOWER_POLL_ATTEMPTS, 48),
      smsBowerPollIntervalMs: resolveNumberEnv(source.SMSBOWER_POLL_INTERVAL_MS ?? source.SMS_BOWER_POLL_INTERVAL_MS, 5000),
      grizzlySmsApiKey: source.GRIZZLYSMS_API_KEY ?? source.GRIZZLY_SMS_API_KEY ?? "",
      grizzlySmsBaseUrl: source.GRIZZLYSMS_BASE_URL ?? source.GRIZZLY_SMS_BASE_URL ?? "https://api.grizzlysms.com/stubs/handler_api.php",
      grizzlySmsService: source.GRIZZLYSMS_SERVICE ?? source.GRIZZLY_SMS_SERVICE ?? "dr",
      grizzlySmsCountry: resolveNumberEnv(source.GRIZZLYSMS_COUNTRY ?? source.GRIZZLY_SMS_COUNTRY, 1),
      grizzlySmsPreferredPhoneNumber: source.GRIZZLYSMS_PREFERRED_PHONE_NUMBER ?? source.GRIZZLY_SMS_PREFERRED_PHONE_NUMBER ?? "",
      grizzlySmsMinPrice: resolveNumberEnv(source.GRIZZLYSMS_MIN_PRICE ?? source.GRIZZLY_SMS_MIN_PRICE, 0),
      grizzlySmsMaxPrice: resolveNumberEnv(source.GRIZZLYSMS_MAX_PRICE ?? source.GRIZZLY_SMS_MAX_PRICE, 0.3),
      grizzlySmsPollAttempts: resolveNumberEnv(source.GRIZZLYSMS_POLL_ATTEMPTS ?? source.GRIZZLY_SMS_POLL_ATTEMPTS, 48),
      grizzlySmsPollIntervalMs: resolveNumberEnv(source.GRIZZLYSMS_POLL_INTERVAL_MS ?? source.GRIZZLY_SMS_POLL_INTERVAL_MS, 5000),
    },
    oauth: {
      issuer: source.OAUTH_ISSUER ?? "https://auth.openai.com",
      clientId: source.OAUTH_CLIENT_ID ?? "app_EMoamEEZ73f0CkXaXp7hrann",
      redirectUri: source.OAUTH_REDIRECT_URI ?? "http://localhost:1455/auth/callback",
      scope: source.OAUTH_SCOPE ?? "openid profile email offline_access api.connectors.read api.connectors.invoke",
      consentPathFragment: source.OAUTH_CONSENT_PATH_FRAGMENT ?? "/sign-in-with-chatgpt/codex/consent",
    },
  };
}

export function normalizeProviderId(value: unknown): AutomationSource {
  const providerId = String(value || "grok").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(providerId)) {
    throw new Error(`Provider id 无效: ${String(value || "")}`);
  }
  return providerId;
}

export function normalizeProviderFlow(value: unknown): string {
  const flowId = String(value || "oauth-only").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(flowId)) {
    throw new Error(`Provider flow 无效: ${String(value || "")}`);
  }
  return flowId;
}

export function normalizeSignupScenario(value: unknown): SignupScenario {
  const scenario = String(value || "chatgpt").trim().toLowerCase();
  if (scenario === "chatgpt" || scenario === "chatgpt-phone-first") {
    return scenario;
  }
  throw new Error(`Unsupported signup scenario: ${value}. 当前仅支持 chatgpt / chatgpt-phone-first。`);
}

function normalizeBrowserProfile(value: unknown): BrowserProfile {
  const profile = String(value || "default").trim().toLowerCase();
  if (profile === "default" || profile === "fingerprint-chromium") {
    return profile;
  }
  throw new Error(`Unsupported browser profile: ${value}. 当前仅支持 default / fingerprint-chromium。`);
}

function normalizeHumanPreset(value: unknown): HumanPreset {
  return String(value || "").trim().toLowerCase() === "default" ? "default" : "careful";
}

function readMergedEnvSource(): Record<string, string | undefined> {
  return {
    ...readEnvFileSource(),
    ...process.env,
  };
}

function readEnvFileSource(): Record<string, string> {
  const envPath = resolveEnvPath();
  if (!envPath || !fs.existsSync(envPath)) {
    return {};
  }
  return parseEnvFile(fs.readFileSync(envPath, "utf8"));
}

function resolveEnvPath(): string | null {
  const explicitArg = process.argv.find((arg) => arg.startsWith("--env-file="));
  if (explicitArg) {
    return path.resolve(process.cwd(), explicitArg.slice("--env-file=".length));
  }

  const explicitEnv = String(process.env.ENV_FILE || "").trim();
  if (explicitEnv) {
    return path.resolve(process.cwd(), explicitEnv);
  }

  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    return envPath;
  }

  const envExamplePath = path.resolve(process.cwd(), ".env.example");
  if (fs.existsSync(envExamplePath)) {
    return envExamplePath;
  }

  return null;
}

function parseEnvFile(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const normalized = trimmed.startsWith("export ") ? trimmed.slice("export ".length).trim() : trimmed;
    const match = normalized.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    const [, key, rawValue] = match;
    result[key] = parseEnvValue(rawValue);
  }
  return result;
}

function parseEnvValue(raw: string): string {
  const value = raw.trim();
  if (!value) {
    return "";
  }
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    const inner = value.slice(1, -1);
    if (value.startsWith("\"")) {
      return inner
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "\r")
        .replace(/\\t/g, "\t")
        .replace(/\\"/g, "\"");
    }
    return inner;
  }
  return value.replace(/\s+#.*$/, "").trim();
}

function resolveBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  return fallback;
}

function resolveNumberEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resolveOptionalNumberEnv(value: string | undefined): number | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseEnvList(value: string | undefined): string[] {
  const raw = String(value || "").trim();
  if (!raw) {
    return [];
  }
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
