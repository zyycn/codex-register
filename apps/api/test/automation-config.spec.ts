import {
  applyRuntimeOverrides,
  defaultRuntimeOverrides,
  loadConfigFromEnv,
} from "../src/common/automation-config";

describe("automation config env loading", () => {
  it("loads boot config from env and leaves db-backed fields out of env source", () => {
    const resolved = loadConfigFromEnv({
      BROWSER_PROFILE: "fingerprint-chromium",
      BROWSER_PATH: "./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage",
      SLOW_MO: "25",
      START_URL: "https://chatgpt.com",
      LOCALE: "zh-CN",
      ACCEPT_LANGUAGE: "zh-CN,zh;q=0.9",
      BROWSER_HUMANIZE: "false",
      BROWSER_HUMAN_PRESET: "default",
      BROWSER_STEALTH_ARGS: "true",
      FINGERPRINT_RANDOM: "false",
      FINGERPRINT_SEED: "seed-1",
      FINGERPRINT_CHROMIUM_BRAND: "ungoogled-chromium",
      FINGERPRINT_CHROMIUM_PLATFORM: "windows",
      FINGERPRINT_CHROMIUM_EXTRA_ARGS: "--disable-blink-features=AutomationControlled,--test-flag=value",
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

    expect(resolved.browser.profile).toBe("fingerprint-chromium");
    expect(resolved.package.slowMo).toBe(25);
    expect(resolved.browser.locale).toBe("zh-CN");
    expect(resolved.package.cloakbrowser.humanize).toBe(false);
    expect(resolved.package.cloakbrowser.humanPreset).toBe("default");
    expect(resolved.package.cloakbrowser.stealthArgs).toBe(true);
    expect(resolved.browser.fingerprintSeed).toBe("seed-1");
    expect(resolved.browser.fingerprintChromium.brand).toBe("ungoogled-chromium");
    expect(resolved.browser.fingerprintChromium.platform).toBe("windows");
    expect(resolved.browser.fingerprintChromium.extraArgs).toEqual([
      "--disable-blink-features=AutomationControlled",
      "--test-flag=value",
    ]);
    expect(resolved.package.debugPort).toBe(9222);
    expect(resolved.oauth.clientId).toBe("client-id");
    expect(resolved.mail.provider).toBe("mailpool");
    expect(resolved.sub2apiApiUrl).toBe("");
  });

  it("applies runtime overrides from db over env boot config", () => {
    const bootConfig = loadConfigFromEnv({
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
    expect(resolved.package.cloakbrowser.humanPreset).toBe("careful");
    expect(resolved.mail.apiBase).toBe("https://cloudmail.example.com");
    expect(resolved.mail.adminEmail).toBe("admin@example.com");
    expect(resolved.mail.adminPassword).toBe("db-password");
    expect(resolved.mail.otpTimeoutMs).toBe(1800000);
    expect(resolved.sub2apiEnabled).toBe(true);
    expect(resolved.sub2apiApiUrl).toBe("https://relay.example.com");
    expect(resolved.sub2apiApiKey).toBe("secret-key");
    expect(resolved.sub2apiGroupIds).toBe("8,9");
  });

  it("requires an external browser path for the fingerprint-chromium profile", () => {
    expect(() => loadConfigFromEnv({
      BROWSER_PROFILE: "fingerprint-chromium",
      BROWSER_PATH: "",
    })).toThrow("fingerprint-chromium profile requires BROWSER_PATH");
  });
});
