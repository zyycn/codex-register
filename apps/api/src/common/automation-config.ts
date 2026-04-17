import fs from "fs";
import path from "path";

import type { AutomationConfig, MailConfig, OAuthConfig } from "../automation/automation.types";

export const DB_BACKED_MAIL_FIELDS = [
  "provider",
  "forwardProvider",
  "apiBase",
  "adminEmail",
  "adminPassword",
  "adminToken",
  "domain",
  "otpTimeoutMs",
  "pollIntervalMs",
] as const;

export type DbBackedMailField = (typeof DB_BACKED_MAIL_FIELDS)[number];
export type RuntimeMailOverrides = Partial<Pick<MailConfig, DbBackedMailField>>;

export type RuntimeConfigOverrides = {
  mail?: RuntimeMailOverrides;
  sub2apiEnabled?: boolean;
  sub2apiApiUrl?: string;
  sub2apiApiKey?: string;
  sub2apiGroupIds?: string;
};

export function loadConfigFromEnv(source?: Record<string, string | undefined>): AutomationConfig {
  return normalizeAutomationConfig(buildRawConfigFromEnv(source ?? readMergedEnvSource()));
}

export function defaultRuntimeOverrides(): RuntimeConfigOverrides {
  return {
    mail: {
      provider: "mailpool",
      apiBase: "",
      adminEmail: "",
      adminPassword: "",
      adminToken: "",
      domain: "",
      forwardProvider: "cfworker",
      otpTimeoutMs: 1800000,
      pollIntervalMs: 3000,
    },
    sub2apiEnabled: false,
    sub2apiApiUrl: "",
    sub2apiApiKey: "",
    sub2apiGroupIds: "",
  };
}

export function normalizeAutomationConfig(parsed: Record<string, unknown>): AutomationConfig {
  const source = parsed as Record<string, any>;

  const config: AutomationConfig = {
    browserProvider: normalizeBrowserProvider(source.browserProvider),
    browserPath: resolveFromAppRoot(source.browserPath),
    slowMo: source.slowMo ?? 0,
    locale: source.locale ?? "zh-CN",
    acceptLanguage: source.acceptLanguage ?? "",
    humanize: source.humanize ?? false,
    cloakStealthArgs: source.cloakStealthArgs ?? true,
    fingerprintSeed: source.fingerprintSeed ?? "",
    fingerprintRandom: source.fingerprintRandom ?? false,
    debugPort: source.debugPort ?? undefined,
    debugKeepBrowserOpen: Boolean(source.debugKeepBrowserOpen ?? false),
    navigationTimeoutMs: source.navigationTimeoutMs ?? 30000,
    flowDelayMs: resolvePositiveNumber(source.flowDelayMs, 120),
    artifactsDir: resolveFromAppRoot(source.artifactsDir ?? "./runtime/artifacts"),
    userDataDirBase: resolveFromAppRoot(source.userDataDirBase ?? "./runtime/profiles"),
    databasePath: resolveFromAppRoot(source.databasePath ?? ""),
    signupScenario: normalizeSignupScenario(source.signupScenario),
    startUrl: String(source.startUrl ?? "").trim(),
    mail: normalizeMailConfig(source.mail as Record<string, unknown> | undefined),
    oauth: normalizeOAuthConfig(source.oauth as Record<string, unknown> | undefined),
    sub2apiEnabled: Boolean(source.sub2apiEnabled ?? false),
    sub2apiApiUrl: String(source.sub2apiApiUrl ?? "").trim(),
    sub2apiApiKey: String(source.sub2apiApiKey ?? "").trim(),
    sub2apiGroupIds: String(source.sub2apiGroupIds ?? "").trim(),
  };

  if (config.browserPath && !fs.existsSync(config.browserPath)) {
    throw new Error(`Configured browserPath was not found: ${config.browserPath}`);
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
        (config.mail as unknown as Record<string, unknown>)[key] = next;
      }
    }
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

  if (!config.sub2apiApiUrl || !config.sub2apiApiKey) {
    config.sub2apiEnabled = false;
  }

  return config;
}

function normalizeBrowserProvider(value: unknown): string {
  const provider = String(value || "cloakbrowser").trim().toLowerCase();
  if (provider === "cloakbrowser") {
    return provider;
  }

  throw new Error(`Unsupported browserProvider: ${value}. 当前仅支持 cloakbrowser。`);
}

function normalizeSignupScenario(value: unknown): string {
  const scenario = String(value || "chatgpt").trim().toLowerCase();
  if (scenario === "chatgpt") {
    return scenario;
  }

  throw new Error(`Unsupported signupScenario: ${value}. 当前仅支持 chatgpt。`);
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
  return path.resolve(__dirname, "..", "..", "..", "..");
}

function normalizeMailConfig(mail: Record<string, unknown> | undefined): MailConfig {
  const source = mail ?? {};
  const provider = normalizeMailProvider(source.provider);

  return {
    provider,
    apiBase: String(source.apiBase ?? "https://unitach.cc").trim(),
    adminEmail: String(source.adminEmail ?? "").trim(),
    adminPassword: String(source.adminPassword ?? "").trim(),
    adminToken: String(source.adminToken ?? "").trim(),
    domain: String(source.domain ?? "").trim(),
    subdomain: String(source.subdomain ?? "").trim(),
    forwardProvider: normalizeMailProvider(source.forwardProvider ?? "cfworker"),
    forwardApiBase: String(source.forwardApiBase ?? "").trim(),
    forwardAdminEmail: String(source.forwardAdminEmail ?? "").trim(),
    forwardAdminPassword: String(source.forwardAdminPassword ?? "").trim(),
    forwardAdminToken: String(source.forwardAdminToken ?? "").trim(),
    forwardDomain: String(source.forwardDomain ?? "").trim(),
    forwardSubdomain: String(source.forwardSubdomain ?? "").trim(),
    mailPoolEmail: String(source.mailPoolEmail ?? "").trim(),
    otpTimeoutMs: Number(source.otpTimeoutMs ?? 180000) || 180000,
    pollIntervalMs: Number(source.pollIntervalMs ?? 3000) || 3000,
    email: String(source.email ?? "").trim(),
    codes: Array.isArray(source.codes) ? source.codes.map((item) => String(item ?? "").trim()).filter(Boolean) : [],
  };
}

export function normalizeMailProvider(value: unknown): string {
  const provider = String(value || "mailpool").trim().toLowerCase();
  if (provider === "cfworker" || provider === "mailpool" || provider === "memory") {
    return provider;
  }
  throw new Error(`Unsupported mail provider: ${value}. 当前仅支持 cfworker / mailpool / memory。`);
}

function normalizeOAuthConfig(oauth: Record<string, unknown> | undefined): OAuthConfig {
  const source = oauth ?? {};

  return {
    issuer: String(source.issuer ?? "https://auth.openai.com").trim(),
    clientId: String(source.clientId ?? "app_EMoamEEZ73f0CkXaXp7hrann").trim(),
    redirectUri: String(source.redirectUri ?? "http://localhost:1455/auth/callback").trim(),
    scope: String(source.scope ?? "openid email profile offline_access").trim(),
    consentPathFragment: String(source.consentPathFragment ?? "/sign-in-with-chatgpt/codex/consent").trim(),
  };
}

function resolvePositiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function buildRawConfigFromEnv(source: Record<string, string | undefined>): Record<string, unknown> {
  return {
    browserProvider: source.BROWSER_PROVIDER ?? "cloakbrowser",
    browserPath: source.BROWSER_PATH ?? "",
    slowMo: resolveNumberEnv(source.SLOW_MO, 0),
    signupScenario: source.SIGNUP_SCENARIO ?? "chatgpt",
    startUrl: source.START_URL ?? "https://chatgpt.com",
    locale: source.LOCALE ?? "zh-CN",
    acceptLanguage: source.ACCEPT_LANGUAGE ?? "zh-CN,zh;q=0.9,en;q=0.8",
    humanize: resolveBooleanEnv(source.HUMANIZE, true),
    cloakStealthArgs: resolveBooleanEnv(source.CLOAK_STEALTH_ARGS, true),
    fingerprintRandom: resolveBooleanEnv(source.FINGERPRINT_RANDOM, true),
    fingerprintSeed: source.FINGERPRINT_SEED ?? "",
    flowDelayMs: resolveNumberEnv(source.FLOW_DELAY_MS, 120),
    debugPort: resolveOptionalNumberEnv(source.DEBUG_PORT),
    debugKeepBrowserOpen: resolveBooleanEnv(source.DEBUG_KEEP_BROWSER_OPEN, false),
    navigationTimeoutMs: resolveNumberEnv(source.NAVIGATION_TIMEOUT_MS, 30000),
    artifactsDir: source.ARTIFACTS_DIR ?? "./runtime/artifacts",
    userDataDirBase: source.USER_DATA_DIR_BASE ?? "./runtime/profiles",
    databasePath: source.DATABASE_PATH ?? "./runtime/data/data.db",
    oauth: {
      issuer: source.OAUTH_ISSUER ?? "https://auth.openai.com",
      clientId: source.OAUTH_CLIENT_ID ?? "app_EMoamEEZ73f0CkXaXp7hrann",
      redirectUri: source.OAUTH_REDIRECT_URI ?? "http://localhost:1455/auth/callback",
      scope: source.OAUTH_SCOPE ?? "openid email profile offline_access",
      consentPathFragment: source.OAUTH_CONSENT_PATH_FRAGMENT ?? "/sign-in-with-chatgpt/codex/consent",
    },
  };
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
