import {
  applyRuntimeOverrides,
  defaultRuntimeOverrides,
  loadConfigFromEnv,
} from "../src/common/automation-config";

describe("automation config env loading", () => {
  it("loads boot config from env and leaves db-backed fields out of env source", () => {
    const resolved = loadConfigFromEnv({
      BROWSER_PROVIDER: "cloakbrowser",
      BROWSER_PATH: "",
      SLOW_MO: "25",
      SIGNUP_SCENARIO: "chatgpt",
      START_URL: "https://chatgpt.com",
      LOCALE: "zh-CN",
      ACCEPT_LANGUAGE: "zh-CN,zh;q=0.9",
      HUMANIZE: "false",
      CLOAK_STEALTH_ARGS: "true",
      FINGERPRINT_RANDOM: "false",
      FINGERPRINT_SEED: "seed-1",
      FLOW_DELAY_MS: "120",
      DEBUG_PORT: "9222",
      NAVIGATION_TIMEOUT_MS: "30000",
      ARTIFACTS_DIR: "./runtime/artifacts",
      USER_DATA_DIR_BASE: "./runtime/profiles",
      OAUTH_ISSUER: "https://auth.openai.com",
      OAUTH_CLIENT_ID: "client-id",
      OAUTH_REDIRECT_URI: "http://localhost:1455/auth/callback",
      OAUTH_SCOPE: "openid email profile offline_access",
      OAUTH_CONSENT_PATH_FRAGMENT: "/sign-in-with-chatgpt/codex/consent",
      MAIL_PROVIDER: "mailpool",
      SUB2API_API_URL: "https://relay.example.com",
    });

    expect(resolved.slowMo).toBe(25);
    expect(resolved.locale).toBe("zh-CN");
    expect(resolved.humanize).toBe(false);
    expect(resolved.fingerprintSeed).toBe("seed-1");
    expect(resolved.debugPort).toBe(9222);
    expect(resolved.oauth.clientId).toBe("client-id");
    expect(resolved.mail.provider).toBe("mailpool");
    expect(resolved.sub2apiApiUrl).toBe("");
  });

  it("applies runtime overrides from db over env boot config", () => {
    const bootConfig = loadConfigFromEnv({
      BROWSER_PROVIDER: "cloakbrowser",
      SIGNUP_SCENARIO: "chatgpt",
      START_URL: "https://chatgpt.com",
      FLOW_DELAY_MS: "120",
      ARTIFACTS_DIR: "./runtime/artifacts",
      USER_DATA_DIR_BASE: "./runtime/profiles",
    });

    const overrides = defaultRuntimeOverrides();
    overrides.mail = {
      ...overrides.mail,
      provider: "mailpool",
      apiBase: "https://cloudmail.example.com",
      adminEmail: "admin@example.com",
      adminPassword: "db-password",
      otpTimeoutMs: 1800000,
      pollIntervalMs: 5000,
    };
    overrides.sub2apiEnabled = true;
    overrides.sub2apiApiUrl = "https://relay.example.com";
    overrides.sub2apiApiKey = "secret-key";
    overrides.sub2apiGroupIds = "8,9";

    const resolved = applyRuntimeOverrides(bootConfig, overrides);

    expect(resolved.mail.provider).toBe("mailpool");
    expect(resolved.mail.apiBase).toBe("https://cloudmail.example.com");
    expect(resolved.mail.adminEmail).toBe("admin@example.com");
    expect(resolved.mail.adminPassword).toBe("db-password");
    expect(resolved.mail.otpTimeoutMs).toBe(1800000);
    expect(resolved.sub2apiEnabled).toBe(true);
    expect(resolved.sub2apiApiUrl).toBe("https://relay.example.com");
    expect(resolved.sub2apiApiKey).toBe("secret-key");
    expect(resolved.sub2apiGroupIds).toBe("8,9");
  });
});
