import {
  applyRuntimeOverrides,
  defaultRuntimeOverrides,
  defaultRuntimeOverridesFromEnv,
  loadConfigFromEnv,
} from "../../../src/platform/config/automation-config";

describe("automation config env loading", () => {
  it("uses stealth-safe CloakBrowser defaults without double-patching interactions", () => {
    const resolved = loadConfigFromEnv({});

    expect(resolved.package.cloakbrowser.geoip).toBe(true);
    expect(resolved.package.cloakbrowser.humanize).toBe(false);
    expect(resolved.package.cloakbrowser.stealthArgs).toBe(true);
  });

  it("loads boot config from env and leaves db-backed fields out of env source", () => {
    const resolved = loadConfigFromEnv({
      BROWSER_PROFILE: "fingerprint-chromium",
      BROWSER_PATH: process.execPath,
      SLOW_MO: "25",
      START_URL: "https://chatgpt.com",
      LOCALE: "zh-CN",
      ACCEPT_LANGUAGE: "zh-CN,zh;q=0.9",
      BROWSER_GEOIP: "false",
      BROWSER_HUMANIZE: "false",
      BROWSER_HUMAN_PRESET: "default",
      BROWSER_STEALTH_ARGS: "true",
      FINGERPRINT_RANDOM: "false",
      FINGERPRINT_SEED: "seed-1",
      FINGERPRINT_CHROMIUM_BRAND: "ungoogled-chromium",
      FINGERPRINT_CHROMIUM_PLATFORM: "windows",
      FINGERPRINT_CHROMIUM_EXTRA_ARGS: "--disable-blink-features=AutomationControlled,--test-flag=value",
      FLOW_DELAY_MS: "120",
      SIGNUP_SCENARIO: "chatgpt-phone-first",
      OPENAI_AGENT_IDENTITY_ENABLED: "true",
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
      SMSCODE_GG_API_KEY: "sc-token",
      SMSCODE_GG_BASE_URL: "https://smscode.example",
      SMSCODE_GG_COUNTRY_ID: "48",
      SMSCODE_GG_PLATFORM_ID: "62",
      SMSCODE_GG_PRODUCT_ID: "0",
      SMSCODE_GG_CATALOG_PRODUCT_ID: "88",
      SMSCODE_GG_OPERATOR_ID: "42",
      SMSCODE_GG_MIN_PRICE: "0.20",
      SMSCODE_GG_MAX_PRICE: "0.50",
      SMSCODE_GG_PREFER_PROVIDER: "carrier-a",
      SMSCODE_GG_POLICY: "best_success",
      SMSCODE_GG_POLL_ATTEMPTS: "7",
      SMSCODE_GG_POLL_INTERVAL_MS: "1200",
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
      GRIZZLYSMS_API_KEY: "grizzly-key",
      GRIZZLYSMS_BASE_URL: "https://grizzly.example/stubs/handler_api.php",
      GRIZZLYSMS_SERVICE: "dr",
      GRIZZLYSMS_COUNTRY: "1",
      GRIZZLYSMS_PREFERRED_PHONE_NUMBER: "+1 555 765 4321",
      GRIZZLYSMS_MIN_PRICE: "0.03",
      GRIZZLYSMS_MAX_PRICE: "0.11",
      GRIZZLYSMS_POLL_ATTEMPTS: "15",
      GRIZZLYSMS_POLL_INTERVAL_MS: "3000",
      SUB2API_API_URL: "https://relay.example.com",
    });

    expect(resolved.browser.profile).toBe("fingerprint-chromium");
    expect(resolved.browser.path).toBe(process.execPath);
    expect(resolved.package.slowMo).toBe(25);
    expect(resolved.browser.locale).toBe("zh-CN");
    expect(resolved.package.cloakbrowser.geoip).toBe(false);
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
    expect(resolved.signupScenario).toBe("chatgpt-phone-first");
    expect(resolved.agentIdentityEnabled).toBe(true);
    expect(resolved.mail.provider).toBe("mailpool");
    expect(resolved.sms).toEqual({
      provider: "herosms",
      smsMaxSuccessfulTokenBindings: 4,
      smsCodeGgApiKey: "sc-token",
      smsCodeGgBaseUrl: "https://smscode.example",
      smsCodeGgCountryId: 48,
      smsCodeGgPlatformId: 62,
      smsCodeGgProductId: 0,
      smsCodeGgCatalogProductId: 88,
      smsCodeGgOperatorId: 42,
      smsCodeGgMinPrice: "0.20",
      smsCodeGgMaxPrice: "0.50",
      smsCodeGgPreferProvider: "carrier-a",
      smsCodeGgPolicy: "best_success",
      smsCodeGgPollAttempts: 7,
      smsCodeGgPollIntervalMs: 1200,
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
      grizzlySmsApiKey: "grizzly-key",
      grizzlySmsBaseUrl: "https://grizzly.example/stubs/handler_api.php",
      grizzlySmsService: "dr",
      grizzlySmsCountry: 1,
      grizzlySmsPreferredPhoneNumber: "15557654321",
      grizzlySmsMinPrice: 0.03,
      grizzlySmsMaxPrice: 0.11,
      grizzlySmsPollAttempts: 15,
      grizzlySmsPollIntervalMs: 3000,
    });
    expect(resolved.sub2apiApiUrl).toBe("");
    expect(resolved.sub2apiAccountPriority).toBe(1);
    expect(resolved.providerId).toBe("grok");
    expect(resolved.providerFlow).toBe("oauth-only");
  });

  it("uses SMS env values as runtime defaults for database-backed settings", () => {
    const defaults = defaultRuntimeOverridesFromEnv({
      SMS_PROVIDER: "herosms",
      SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS: "4",
      SMSCODE_GG_API_KEY: "sc-token",
      SMSCODE_GG_BASE_URL: "https://smscode.example",
      SMSCODE_GG_COUNTRY_ID: "48",
      SMSCODE_GG_PLATFORM_ID: "62",
      SMSCODE_GG_PRODUCT_ID: "0",
      SMSCODE_GG_CATALOG_PRODUCT_ID: "88",
      SMSCODE_GG_OPERATOR_ID: "42",
      SMSCODE_GG_MIN_PRICE: "0.20",
      SMSCODE_GG_MAX_PRICE: "0.50",
      SMSCODE_GG_PREFER_PROVIDER: "carrier-a",
      SMSCODE_GG_POLICY: "best_success",
      SMSCODE_GG_POLL_ATTEMPTS: "7",
      SMSCODE_GG_POLL_INTERVAL_MS: "1200",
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
      GRIZZLYSMS_API_KEY: "grizzly-key",
      GRIZZLYSMS_BASE_URL: "https://grizzly.example/stubs/handler_api.php",
      GRIZZLYSMS_SERVICE: "dr",
      GRIZZLYSMS_COUNTRY: "1",
      GRIZZLYSMS_PREFERRED_PHONE_NUMBER: "+1 555 765 4321",
      GRIZZLYSMS_MIN_PRICE: "0.03",
      GRIZZLYSMS_MAX_PRICE: "0.11",
      GRIZZLYSMS_POLL_ATTEMPTS: "15",
      GRIZZLYSMS_POLL_INTERVAL_MS: "3000",
    });

    expect(defaults.sms).toEqual({
      provider: "herosms",
      smsMaxSuccessfulTokenBindings: 4,
      smsCodeGgApiKey: "sc-token",
      smsCodeGgBaseUrl: "https://smscode.example",
      smsCodeGgCountryId: 48,
      smsCodeGgPlatformId: 62,
      smsCodeGgProductId: 0,
      smsCodeGgCatalogProductId: 88,
      smsCodeGgOperatorId: 42,
      smsCodeGgMinPrice: "0.20",
      smsCodeGgMaxPrice: "0.50",
      smsCodeGgPreferProvider: "carrier-a",
      smsCodeGgPolicy: "best_success",
      smsCodeGgPollAttempts: 7,
      smsCodeGgPollIntervalMs: 1200,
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
      grizzlySmsApiKey: "grizzly-key",
      grizzlySmsBaseUrl: "https://grizzly.example/stubs/handler_api.php",
      grizzlySmsService: "dr",
      grizzlySmsCountry: 1,
      grizzlySmsPreferredPhoneNumber: "15557654321",
      grizzlySmsMinPrice: 0.03,
      grizzlySmsMaxPrice: 0.11,
      grizzlySmsPollAttempts: 15,
      grizzlySmsPollIntervalMs: 3000,
    });
  });

  it("uses source env values as runtime defaults for database-backed settings", () => {
    const defaults = defaultRuntimeOverridesFromEnv({
      REGISTRATION_PROVIDER: "grok",
      REGISTRATION_FLOW: "full",
      SIGNUP_SCENARIO: "chatgpt-phone-first",
      OPENAI_AGENT_IDENTITY_ENABLED: "true",
    });

    expect(defaults.providerId).toBe("grok");
    expect(defaults.providerFlow).toBe("full");
    expect(defaults.signupScenario).toBe("chatgpt-phone-first");
    expect(defaults.agentIdentityEnabled).toBe(true);
  });

  it("uses Sub2API env values as runtime defaults for OpenAI publishing", () => {
    const defaults = defaultRuntimeOverridesFromEnv({
      SUB2API_API_URL: "https://relay.example.com",
      SUB2API_API_KEY: "relay-key",
      SUB2API_GROUP_IDS: "1,2",
      SUB2API_ACCOUNT_PRIORITY: "7",
    });

    expect(defaults.sub2apiEnabled).toBe(true);
    expect(defaults.sub2apiApiUrl).toBe("https://relay.example.com");
    expect(defaults.sub2apiApiKey).toBe("relay-key");
    expect(defaults.sub2apiGroupIds).toBe("1,2");
    expect(defaults.sub2apiAccountPriority).toBe(7);
  });

  it("normalizes SMSBower as a supported SMS provider", () => {
    const resolved = loadConfigFromEnv({
      SMS_PROVIDER: "smsbower",
      SMSBOWER_API_KEY: "smsbower-key",
    });

    expect(resolved.sms.provider).toBe("smsbower");
  });

  it("normalizes GrizzlySMS as a supported SMS provider", () => {
    const resolved = loadConfigFromEnv({
      SMS_PROVIDER: "grizzly-sms",
      GRIZZLYSMS_API_KEY: "grizzly-key",
    });

    expect(resolved.sms.provider).toBe("grizzlysms");
  });

  it("normalizes SMSCode aliases as the v2 SDK provider", () => {
    const resolved = loadConfigFromEnv({
      SMS_PROVIDER: "smscode.gg",
      SMSCODE_GG_API_KEY: "sc-token",
      SMSCODE_GG_CATALOG_PRODUCT_ID: "88",
    });

    expect(resolved.sms).toEqual(expect.objectContaining({
      provider: "smscode",
      smsCodeGgApiKey: "sc-token",
      smsCodeGgCatalogProductId: 88,
    }));
  });

  it("defaults HeroSMS to Japan with a three-resend polling window", () => {
    const defaults = defaultRuntimeOverrides();

    expect(defaults.sms).toEqual(expect.objectContaining({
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
      grizzlySmsApiKey: "",
      grizzlySmsBaseUrl: "https://api.grizzlysms.com/stubs/handler_api.php",
      grizzlySmsService: "dr",
      grizzlySmsCountry: 1,
      grizzlySmsPreferredPhoneNumber: "",
      grizzlySmsMinPrice: 0,
      grizzlySmsMaxPrice: 0.3,
      grizzlySmsPollAttempts: 48,
      grizzlySmsPollIntervalMs: 5000,
    }));
    expect(defaults.sub2apiAccountPriority).toBe(1);
    expect(defaults.providerId).toBe("grok");
    expect(defaults.providerFlow).toBe("oauth-only");
    expect(defaults.signupScenario).toBe("chatgpt");
    expect(defaults.agentIdentityEnabled).toBe(false);
  });

  it("applies runtime overrides from db over env boot config", () => {
    const bootConfig = loadConfigFromEnv({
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
      otpTimeoutMs: 60000,
      pollIntervalMs: 5000,
    };
    overrides.sub2apiEnabled = true;
    overrides.sub2apiApiUrl = "https://relay.example.com";
    overrides.sub2apiApiKey = "secret-key";
    overrides.sub2apiGroupIds = "8,9";
    overrides.sub2apiAccountPriority = 6;
    overrides.providerId = "grok";
    overrides.providerFlow = "full";
    overrides.signupScenario = "chatgpt-phone-first";
    overrides.agentIdentityEnabled = true;

    const resolved = applyRuntimeOverrides(bootConfig, overrides);

    expect(resolved.providerId).toBe("grok");
    expect(resolved.providerFlow).toBe("full");
    expect(resolved.signupScenario).toBe("chatgpt-phone-first");
    expect(resolved.agentIdentityEnabled).toBe(true);
    expect(resolved.startUrl).toBe("");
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

  it("preserves an explicit start URL when switching sources at runtime", () => {
    const bootConfig = loadConfigFromEnv({
      START_URL: "https://custom.example/start",
    });
    const overrides = defaultRuntimeOverrides();
    overrides.providerId = "grok";

    const resolved = applyRuntimeOverrides(bootConfig, overrides);

    expect(resolved.providerId).toBe("grok");
    expect(resolved.startUrl).toBe("https://custom.example/start");
  });

  it("accepts provider ids without a core allowlist", () => {
    const resolved = loadConfigFromEnv({
      REGISTRATION_PROVIDER: "deepseek-browser",
      REGISTRATION_FLOW: "signup",
    });

    expect(resolved.providerId).toBe("deepseek-browser");
    expect(resolved.providerFlow).toBe("signup");
    expect(resolved.startUrl).toBe("");
  });

  it("rejects invalid provider ids", () => {
    expect(() => loadConfigFromEnv({
      REGISTRATION_PROVIDER: "DeepSeek Browser",
    })).toThrow("Provider id 无效");
  });

  it("rejects unsupported signup scenarios", () => {
    expect(() => loadConfigFromEnv({
      SIGNUP_SCENARIO: "phone_number",
    })).toThrow("Unsupported signup scenario");
  });

  it("uses CloakBrowser's bundled Chromium when no external browser path is configured", () => {
    expect(loadConfigFromEnv({
      BROWSER_PROFILE: "fingerprint-chromium",
      BROWSER_PATH: "",
    }).browser.path).toBe("");
  });
});
