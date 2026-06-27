import {
  applyRuntimeOverrides,
  defaultRuntimeOverrides,
  defaultRuntimeOverridesFromEnv,
  loadConfigFromEnv,
} from "../src/common/automation-config";

describe("automation config env loading", () => {
  it("loads boot config from env and leaves db-backed fields out of env source", () => {
    const resolved = loadConfigFromEnv({
      BROWSER_PROFILE: "fingerprint-chromium",
      BROWSER_PATH: "./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage",
      SLOW_MO: "25",
      SIGNUP_SCENARIO: "chatgpt-phone-first",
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
      DEBUG_KEEP_BROWSER_OPEN: "true",
      DEBUG_BROWSER_VISIBLE: "true",
      NAVIGATION_TIMEOUT_MS: "30000",
      ARTIFACTS_DIR: "./runtime/artifacts",
      USER_DATA_DIR_BASE: "./runtime/profiles",
      OAUTH_ISSUER: "https://auth.openai.com",
      OAUTH_CLIENT_ID: "client-id",
      OAUTH_REDIRECT_URI: "http://localhost:1455/auth/callback",
      OAUTH_SCOPE: "openid email profile offline_access",
      OAUTH_CONSENT_PATH_FRAGMENT: "/sign-in-with-chatgpt/codex/consent",
      MAIL_PROVIDER: "mailpool",
      SMS_PROVIDER: "herosms",
      SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS: "4",
      HERO_SMS_API_KEY: "hero-key",
      HERO_SMS_BASE_URL: "https://hero.example/stubs/handler_api.php",
      HERO_SMS_SERVICE: "dr",
      HERO_SMS_COUNTRY: "52",
      HERO_SMS_OPERATOR: "dtac",
      HERO_SMS_MIN_PRICE: "0.02",
      HERO_SMS_MAX_PRICE: "0.08",
      HERO_SMS_POLL_ATTEMPTS: "9",
      HERO_SMS_POLL_INTERVAL_MS: "1500",
      SMS_POOL_API_KEY: "sms-pool-key",
      SMS_POOL_BASE_URL: "https://sms-pool.example",
      SMS_POOL_SERVICE: "671",
      SMS_POOL_COUNTRY: "1",
      SMS_POOL_POOL: "3",
      SMS_POOL_MAX_PRICE: "0.1",
      SMS_POOL_PRICING_OPTION: "0",
      SMS_POOL_POLL_ATTEMPTS: "11",
      SMS_POOL_POLL_INTERVAL_MS: "2000",
      SMSBOWER_API_KEY: "smsbower-key",
      SMSBOWER_BASE_URL: "https://smsbower.example/stubs/handler_api.php",
      SMSBOWER_SERVICE: "dr",
      SMSBOWER_COUNTRY: "1",
      SMSBOWER_PREFERRED_PHONE_NUMBER: "+57 318 1231372",
      SMSBOWER_MIN_PRICE: "0.02",
      SMSBOWER_MAX_PRICE: "0.09",
      SMSBOWER_POLL_ATTEMPTS: "13",
      SMSBOWER_POLL_INTERVAL_MS: "2500",
      SUB2API_API_URL: "https://relay.example.com",
    });

    expect(resolved.browser.profile).toBe("fingerprint-chromium");
    expect(resolved.package.slowMo).toBe(25);
    expect(resolved.signupScenario).toBe("chatgpt-phone-first");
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
    expect(resolved.package.debugKeepBrowserOpen).toBe(true);
    expect(resolved.package.browserVisible).toBe(true);
    expect(resolved.oauth.clientId).toBe("client-id");
    expect(resolved.mail.provider).toBe("mailpool");
    expect(resolved.sms).toEqual({
      provider: "herosms",
      smsMaxSuccessfulTokenBindings: 4,
      heroSmsApiKey: "hero-key",
      heroSmsBaseUrl: "https://hero.example/stubs/handler_api.php",
      heroSmsService: "dr",
      heroSmsCountry: 52,
      heroSmsOperator: "dtac",
      heroSmsMinPrice: 0.02,
      heroSmsMaxPrice: 0.08,
      heroSmsPollAttempts: 9,
      heroSmsPollIntervalMs: 1500,
      smsPoolApiKey: "sms-pool-key",
      smsPoolBaseUrl: "https://sms-pool.example",
      smsPoolService: "671",
      smsPoolCountry: 1,
      smsPoolPool: "3",
      smsPoolPreferredPhoneNumber: "",
      smsPoolMaxPrice: 0.1,
      smsPoolPricingOption: 0,
      smsPoolPollAttempts: 11,
      smsPoolPollIntervalMs: 2000,
      smsBowerApiKey: "smsbower-key",
      smsBowerBaseUrl: "https://smsbower.example/stubs/handler_api.php",
      smsBowerService: "dr",
      smsBowerCountry: 1,
      smsBowerPreferredPhoneNumber: "573181231372",
      smsBowerMinPrice: 0.02,
      smsBowerMaxPrice: 0.09,
      smsBowerPollAttempts: 13,
      smsBowerPollIntervalMs: 2500,
    });
    expect(resolved.sub2apiApiUrl).toBe("");
    expect(resolved.sub2apiAccountPriority).toBe(1);
  });

  it("uses SMS env values as runtime defaults for database-backed settings", () => {
    const defaults = defaultRuntimeOverridesFromEnv({
      SIGNUP_SCENARIO: "chatgpt-phone-first",
      SMS_PROVIDER: "herosms",
      SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS: "4",
      HERO_SMS_API_KEY: "hero-key",
      HERO_SMS_BASE_URL: "https://hero.example/stubs/handler_api.php",
      HERO_SMS_SERVICE: "ot",
      HERO_SMS_COUNTRY: "6",
      HERO_SMS_OPERATOR: "lycamobile,ee",
      HERO_SMS_MIN_PRICE: "0.03",
      HERO_SMS_MAX_PRICE: "0.12",
      HERO_SMS_POLL_ATTEMPTS: "17",
      HERO_SMS_POLL_INTERVAL_MS: "2500",
      SMS_POOL_API_KEY: "sms-pool-key",
      SMS_POOL_BASE_URL: "https://sms-pool.example",
      SMS_POOL_SERVICE: "671",
      SMS_POOL_COUNTRY: "1",
      SMS_POOL_POOL: "3",
      SMS_POOL_MAX_PRICE: "0.1",
      SMS_POOL_PRICING_OPTION: "0",
      SMS_POOL_POLL_ATTEMPTS: "11",
      SMS_POOL_POLL_INTERVAL_MS: "2000",
      SMSBOWER_API_KEY: "smsbower-key",
      SMSBOWER_BASE_URL: "https://smsbower.example/stubs/handler_api.php",
      SMSBOWER_SERVICE: "dr",
      SMSBOWER_COUNTRY: "1",
      SMSBOWER_PREFERRED_PHONE_NUMBER: "+57 318 1231372",
      SMSBOWER_MIN_PRICE: "0.02",
      SMSBOWER_MAX_PRICE: "0.09",
      SMSBOWER_POLL_ATTEMPTS: "13",
      SMSBOWER_POLL_INTERVAL_MS: "2500",
    });

    expect(defaults.signupScenario).toBe("chatgpt-phone-first");
    expect(defaults.sms).toEqual({
      provider: "herosms",
      smsMaxSuccessfulTokenBindings: 4,
      heroSmsApiKey: "hero-key",
      heroSmsBaseUrl: "https://hero.example/stubs/handler_api.php",
      heroSmsService: "ot",
      heroSmsCountry: 6,
      heroSmsOperator: "lycamobile,ee",
      heroSmsMinPrice: 0.03,
      heroSmsMaxPrice: 0.12,
      heroSmsPollAttempts: 17,
      heroSmsPollIntervalMs: 2500,
      smsPoolApiKey: "sms-pool-key",
      smsPoolBaseUrl: "https://sms-pool.example",
      smsPoolService: "671",
      smsPoolCountry: 1,
      smsPoolPool: "3",
      smsPoolPreferredPhoneNumber: "",
      smsPoolMaxPrice: 0.1,
      smsPoolPricingOption: 0,
      smsPoolPollAttempts: 11,
      smsPoolPollIntervalMs: 2000,
      smsBowerApiKey: "smsbower-key",
      smsBowerBaseUrl: "https://smsbower.example/stubs/handler_api.php",
      smsBowerService: "dr",
      smsBowerCountry: 1,
      smsBowerPreferredPhoneNumber: "573181231372",
      smsBowerMinPrice: 0.02,
      smsBowerMaxPrice: 0.09,
      smsBowerPollAttempts: 13,
      smsBowerPollIntervalMs: 2500,
    });
  });

  it("normalizes SMSBower as a supported SMS provider", () => {
    const resolved = loadConfigFromEnv({
      SMS_PROVIDER: "smsbower",
      SMSBOWER_API_KEY: "smsbower-key",
    });

    expect(resolved.sms.provider).toBe("smsbower");
  });

  it("defaults HeroSMS to Japan with a three-resend polling window", () => {
    const defaults = defaultRuntimeOverrides();

    expect(defaults.signupScenario).toBe("chatgpt");
    expect(defaults.sms).toEqual(expect.objectContaining({
      heroSmsCountry: 182,
      heroSmsOperator: "",
      heroSmsMinPrice: 0,
      heroSmsMaxPrice: 0.3,
      heroSmsPollAttempts: 48,
      heroSmsPollIntervalMs: 5000,
      smsMaxSuccessfulTokenBindings: 3,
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
    }));
    expect(defaults.sub2apiAccountPriority).toBe(1);
  });

  it("applies runtime overrides from db over env boot config", () => {
    const bootConfig = loadConfigFromEnv({
      START_URL: "https://chatgpt.com",
      FLOW_DELAY_MS: "120",
      ARTIFACTS_DIR: "./runtime/artifacts",
      USER_DATA_DIR_BASE: "./runtime/profiles",
    });

    const overrides = defaultRuntimeOverrides();
    overrides.signupScenario = "chatgpt-phone-first";
    overrides.mail = {
      ...overrides.mail,
      provider: "mailpool",
      apiBase: "https://cloudmail.example.com",
      adminEmail: "admin@example.com",
      adminPassword: "db-password",
      otpTimeoutMs: 60000,
      pollIntervalMs: 5000,
    };
    overrides.sub2apiEnabled = true;
    overrides.sub2apiApiUrl = "https://relay.example.com";
    overrides.sub2apiApiKey = "secret-key";
    overrides.sub2apiGroupIds = "8,9";
    overrides.sub2apiAccountPriority = 6;

    const resolved = applyRuntimeOverrides(bootConfig, overrides);

    expect(resolved.signupScenario).toBe("chatgpt-phone-first");
    expect(resolved.mail.provider).toBe("mailpool");
    expect(resolved.package.cloakbrowser.humanPreset).toBe("careful");
    expect(resolved.mail.apiBase).toBe("https://cloudmail.example.com");
    expect(resolved.mail.adminEmail).toBe("admin@example.com");
    expect(resolved.mail.adminPassword).toBe("db-password");
    expect(resolved.mail.otpTimeoutMs).toBe(60000);
    expect(resolved.sub2apiEnabled).toBe(true);
    expect(resolved.sub2apiApiUrl).toBe("https://relay.example.com");
    expect(resolved.sub2apiApiKey).toBe("secret-key");
    expect(resolved.sub2apiGroupIds).toBe("8,9");
    expect(resolved.sub2apiAccountPriority).toBe(6);
  });

  it("requires an external browser path for the fingerprint-chromium profile", () => {
    expect(() => loadConfigFromEnv({
      BROWSER_PROFILE: "fingerprint-chromium",
      BROWSER_PATH: "",
    })).toThrow("fingerprint-chromium profile requires BROWSER_PATH");
  });

  it("rejects unsupported signup scenarios", () => {
    expect(() => loadConfigFromEnv({
      SIGNUP_SCENARIO: "phone-only",
    })).toThrow("Unsupported signup scenario");
  });
});
