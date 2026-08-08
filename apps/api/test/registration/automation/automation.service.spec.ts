import fs from "fs";
import os from "os";
import path from "path";

import { AutomationService } from "../../../src/registration/automation/automation.service";
import { nowIso } from "../../../src/platform/time/datetime";
import { MailboxTerminalError } from "../../../src/registration/automation/mail/utils";
import * as oauthFlow from "../../../src/providers/openai/automation/shared/oauth-flow";
import * as signupFlow from "../../../src/providers/openai/automation/shared/signup-flow";
import * as grokPkceOauthFlow from "../../../src/providers/grok/automation/pkce-oauth.flow";
import * as browserUtils from "../../../src/registration/automation/browser.utils";
import { openAiCodexDriver } from "../../../src/providers/openai/automation/codex/driver";
import { grokDriver } from "../../../src/providers/grok/automation/grok.driver";
import { AutomationRunPipeline } from "../../../src/registration/automation/run/run-pipeline";
import {
  buildSmsPreflightLogMeta,
  createStartupNavigationReplayableError,
} from "../../../src/registration/automation/run/run-helpers";
import type { AutomationConfig, AutomationIdentity, RunLogger } from "../../../src/registration/automation/automation.types";

const buildLogger = (): RunLogger => {
  const entries: RunLogger["entries"] = [];
  const push = (level: string, message: string, meta: Record<string, unknown> = {}) => {
    entries.push({ timestamp: nowIso(), level, emoji: "", message, meta });
  };
  return {
    entries,
    info: (message, meta) => push("info", message, meta),
    step: (message, meta) => push("step", message, meta),
    action: (message, meta) => push("action", message, meta),
    mail: (message, meta) => push("mail", message, meta),
    wait: (message, meta) => push("wait", message, meta),
    success: (message, meta) => push("success", message, meta),
    warn: (message, meta) => push("warn", message, meta),
    error: (message, meta) => push("error", message, meta),
  };
};

const buildConfig = (baseDir: string): AutomationConfig => ({
  providerId: "openai",
  providerFlow: "codex-oauth",
  browser: {
    profile: "default",
    path: "",
    locale: "zh-CN",
    acceptLanguage: "zh-CN,zh;q=0.9",
    fingerprintSeed: "",
    fingerprintRandom: false,
    fingerprintChromium: {
      brand: "",
      platform: "",
      extraArgs: [],
    },
  },
  package: {
    slowMo: 0,
    debugKeepBrowserOpen: false,
    browserVisible: false,
    navigationTimeoutMs: 1000,
    flowDelayMs: 120,
    artifactsDir: path.join(baseDir, "artifacts"),
    userDataDirBase: path.join(baseDir, "profiles"),
    cloakbrowser: {
      geoip: true,
      humanize: false,
      humanPreset: "careful",
      stealthArgs: true,
    },
  },
  signupScenario: "chatgpt",
  startUrl: "https://chatgpt.com",
  mail: {
    provider: "",
    apiBase: "",
    adminEmail: "",
    adminPassword: "",
    adminToken: "",
    domain: "",
    subdomain: "",
    mailPoolEmail: "",
    otpTimeoutMs: 1000,
    pollIntervalMs: 500,
    email: "",
    codes: [],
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
    heroSmsBaseUrl: "",
    heroSmsService: "dr",
    heroSmsCountry: 52,
    heroSmsOperator: "",
    heroSmsMinPrice: 0,
    heroSmsMaxPrice: 0.05,
    heroSmsPollAttempts: 24,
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
  oauth: {
    issuer: "https://auth.openai.com",
    clientId: "test",
    redirectUri: "http://localhost:1455/auth/callback",
    scope: "openid",
    consentPathFragment: "/consent",
  },
  sub2apiEnabled: false,
  sub2apiApiUrl: "",
  sub2apiApiKey: "",
  sub2apiGroupIds: "",
  sub2apiAccountPriority: 1,
  cprImportEnabled: false,
  cprImportApiUrl: "",
  cprImportAdminKey: "",
});

const buildIdentity = (): AutomationIdentity => ({
  email: "test@example.com",
  password: "Passw0rd!",
  firstName: "Test",
  lastName: "User",
  name: "Test User",
  birthdate: "1999-01-01",
  age: "25",
});

const buildGrokPkceResult = (email: string) => ({
  token: {
    accessToken: "grok-access",
    refreshToken: "grok-refresh",
    idToken: "",
    tokenType: "Bearer",
    expiresIn: 3600,
    expiresAt: 1893456000,
    scope: "openid profile email offline_access",
  },
  credentials: {
    access_token: "grok-access",
    refresh_token: "grok-refresh",
    token_type: "Bearer",
    client_id: "grok-client",
    scope: "openid profile email offline_access",
    base_url: "https://api.x.ai",
    expires_at: "2030-01-01T00:00:00Z",
    email,
  },
});

function createService(params: {
  browserService: Record<string, unknown>;
  mailProviderService?: Record<string, unknown>;
  smsProviderService?: Record<string, unknown>;
  identityService?: Record<string, unknown>;
  loggerService?: Record<string, unknown>;
  providerRegistryService?: Record<string, unknown>;
}): AutomationService {
  jest.spyOn(browserUtils, "launchBrowser").mockImplementation(
    (async (...args) => {
      const result = await (params.browserService.launch as typeof browserUtils.launchBrowser)(...args);
      return {
        ...result,
        ownsBrowserContext: result.ownsBrowserContext ?? true,
        ownsPage: result.ownsPage ?? true,
        ownsDebugPort: result.ownsDebugPort ?? true,
      };
    }) as typeof browserUtils.launchBrowser,
  );
  jest.spyOn(browserUtils, "saveScreenshot").mockImplementation(
    (params.browserService.saveScreenshot ?? jest.fn().mockResolvedValue(null)) as typeof browserUtils.saveScreenshot,
  );
  jest.spyOn(browserUtils, "saveActiveScreenshot").mockImplementation(
    (params.browserService.saveActiveScreenshot ?? jest.fn().mockResolvedValue(null)) as typeof browserUtils.saveActiveScreenshot,
  );
  jest.spyOn(browserUtils, "waitForPageSettled").mockImplementation(
    (params.browserService.waitForPageSettled ?? jest.fn().mockResolvedValue(undefined)) as typeof browserUtils.waitForPageSettled,
  );

  const mailProviderService = {
    create: jest.fn().mockReturnValue(null),
    markMailboxUsed: jest.fn().mockResolvedValue(undefined),
    markMailboxCooldownOnTerminalError: jest.fn().mockResolvedValue(false),
    markMailboxDisabledOnVerificationTimeout: jest.fn().mockResolvedValue(false),
    markMailboxDisabledOnPhoneRequired: jest.fn().mockResolvedValue(false),
    markMailboxDisabledOnOAuthEmailOtpEntryUnavailable: jest.fn().mockResolvedValue(false),
    markMailboxDisabledOnOpenAiAccountDeactivated: jest.fn().mockResolvedValue(false),
    ...(params.mailProviderService ?? {}),
  };

  const smsProviderService = {
    create: jest.fn().mockReturnValue(null),
    ...(params.smsProviderService ?? {}),
  };

  const pipeline = new AutomationRunPipeline(
    mailProviderService as unknown as ConstructorParameters<typeof AutomationRunPipeline>[0],
    smsProviderService as unknown as ConstructorParameters<typeof AutomationRunPipeline>[1],
    (params.identityService ?? { generate: jest.fn().mockReturnValue(buildIdentity()) }) as unknown as ConstructorParameters<typeof AutomationRunPipeline>[2],
    (params.loggerService ?? { createLogger: jest.fn().mockReturnValue(buildLogger()) }) as unknown as ConstructorParameters<typeof AutomationRunPipeline>[3],
    {
      resolveDriver: (config: AutomationConfig) => config.providerId === "grok" ? grokDriver : openAiCodexDriver,
      claimAccount: jest.fn().mockResolvedValue(null),
      releaseAccount: jest.fn().mockResolvedValue(true),
      ...(params.providerRegistryService ?? {}),
    } as unknown as ConstructorParameters<typeof AutomationRunPipeline>[4],
  );

  return new AutomationService(pipeline);
}

describe("AutomationService.runOnce", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("lets the OpenAI source compose mailbox creation with optional SMS preacquisition", () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    config.sms.provider = "none";
    expect(openAiCodexDriver.buildRunPlan(config, "run")).toEqual({
      stages: [
        "identity",
        "mailbox",
        "browser-session",
        "source-flow",
        "mailbox-success",
        "resource-release",
      ],
    });

    config.sms.provider = "sms-pool";
    expect(openAiCodexDriver.buildRunPlan(config, "run")).toEqual({
      stages: [
        "identity",
        "sms-preflight",
        "mailbox",
        "browser-session",
        "source-flow",
        "mailbox-success",
        "resource-release",
      ],
    });
  });

  it("logs SMSBower preflight settings without falling back to HeroSMS fields", () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.sms.provider = "smsbower";
    config.sms.smsBowerService = "dr";
    config.sms.smsBowerCountry = 33;
    config.sms.smsBowerPreferredPhoneNumber = "573181231372";
    config.sms.smsBowerMinPrice = 0.016;
    config.sms.smsBowerMaxPrice = 0.054;

    expect(buildSmsPreflightLogMeta(config)).toEqual({
      service: "dr",
      country: 33,
      preferredPhoneNumber: "573181231372",
      minPrice: 0.016,
      maxPrice: 0.054,
    });
  });

  it("logs GrizzlySMS preflight settings without falling back to HeroSMS fields", () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.sms.provider = "grizzlysms";
    config.sms.grizzlySmsService = "dr";
    config.sms.grizzlySmsCountry = 1;
    config.sms.grizzlySmsPreferredPhoneNumber = "15557654321";
    config.sms.grizzlySmsMinPrice = 0.017;
    config.sms.grizzlySmsMaxPrice = 0.055;

    expect(buildSmsPreflightLogMeta(config)).toEqual({
      service: "dr",
      country: 1,
      preferredPhoneNumber: "15557654321",
      minPrice: 0.017,
      maxPrice: 0.055,
    });
  });

  it("runs oauth-only flow and writes run.json", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-1"),
        runId: "run-1",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: true });

    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("completed");
    expect(result.tokenSnapshot?.refreshToken).toBe("refresh");
    expect(fs.existsSync(path.join(result.artifactsDir, "run.json"))).toBe(true);
  });

  it("runs the Grok source through its driver without OpenAI OAuth tokens", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = {
      ...buildConfig(baseDir),
      providerId: "grok" as const,
      providerFlow: "full",
      startUrl: "https://accounts.x.ai/sign-up?redirect=grok-com",
    };

    let grokState: "email" | "verification" | "profile" | "signed_in" = "email";
    const page = {
      __flowDelayMs: 1,
      url: () => grokState === "signed_in" ? "https://grok.com/" : "https://accounts.x.ai/sign-up?redirect=grok-com",
      goto: jest.fn(async () => {
        grokState = "email";
      }),
      waitForLoadState: jest.fn(async () => undefined),
      waitForSelector: jest.fn(async () => undefined),
      type: jest.fn(async (selector: string, value: string) => {
        if (selector.includes("email")) {
          expect(value).toBe("grok@example.com");
        }
      }),
      $eval: jest.fn(async (_selector: string, fn: (element: { value: string; isContentEditable?: boolean; getAttribute: (name: string) => string | null }) => string) => (
        fn({
          value: "grok@example.com",
          isContentEditable: false,
          getAttribute: () => null,
        })
      )),
      click: jest.fn(async () => {
        if (grokState === "email") {
          grokState = "verification";
          return;
        }
        if (grokState === "profile") {
          grokState = "signed_in";
        }
      }),
      focus: jest.fn(async () => undefined),
      keyboard: {
        press: jest.fn(async () => undefined),
      },
      $: jest.fn(async () => ({
        isVisible: async () => true,
        click: async () => {
          if (grokState === "email") {
            grokState = "verification";
            return;
          }
          if (grokState === "profile") {
            grokState = "signed_in";
          }
        },
        dispose: async () => undefined,
      })),
      evaluate: jest.fn(async (fn: unknown, _arg?: unknown) => {
        const text = String(fn);
        if (text.includes("queryVisible") || text.includes("getGrokPageState")) {
          if (grokState === "email") {
            return "email_entry";
          }
          if (grokState === "verification") {
            return "verification_code_entry";
          }
          if (grokState === "profile") {
            return "profile_entry";
          }
          return "signed_in";
        }
        if (text.includes("document.cookie")) {
          return grokState === "signed_in" ? "sso-cookie-value" : "";
        }
        if (text.includes("target.click")) {
          if (grokState === "email") {
            grokState = "verification";
            return true;
          }
          if (grokState === "profile") {
            grokState = "signed_in";
            return true;
          }
          return true;
        }
        if (text.includes("targetInputs")) {
          grokState = "profile";
          return true;
        }
        if (text.includes("selector") && text.includes("nextValue")) {
          return true;
        }
        if (text.includes("targetSelector") && text.includes("nextValue")) {
          return true;
        }
        if (text.includes("cf-turnstile-response")) {
          return "no_challenge";
        }
        if (text.includes("document.body?.innerText")) {
          return "";
        }
        if (text.includes("querySelectorAll(selector)")) {
          return 1;
        }
        return "";
      }),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
      cookies: jest.fn(async () => grokState === "signed_in"
        ? [{ name: "sso", value: "sso-cookie-value" }]
        : []),
    };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-grok"),
        runId: "run-grok",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const mailProvider = {
      createInbox: jest.fn().mockResolvedValue({ email: "grok@example.com" }),
      releaseInbox: jest.fn().mockResolvedValue(undefined),
      getVerificationCode: jest.fn().mockResolvedValue("123456"),
    };
    const runGrokPkceOAuthFlowSpy = jest.spyOn(grokPkceOauthFlow, "runGrokPkceOAuthFlow")
      .mockResolvedValue(buildGrokPkceResult("grok@example.com"));
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow");
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow");

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue(mailProvider),
        markMailboxUsed: jest.fn().mockResolvedValue(undefined),
      },
    });
    const result = await service.runOnce({ config });

    expect(result.status).toBe("completed");
    expect(result.tokenSnapshot).toBeNull();
    expect(result.accountSnapshot).toEqual(expect.objectContaining({
      source: "grok",
      credentialType: "grok_oauth",
    }));
    expect(result.accountSnapshot?.result).toEqual(expect.objectContaining({
      credentialPresent: true,
      refreshTokenPresent: true,
    }));
    expect(result.sourceCredentialSnapshot).toEqual(expect.objectContaining({
      source: "grok",
      kind: "oauth",
      email: "grok@example.com",
    }));
    expect(runSignupFlowSpy).not.toHaveBeenCalled();
    expect(runOAuthFlowSpy).not.toHaveBeenCalled();
    expect(runGrokPkceOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(mailProvider.releaseInbox).toHaveBeenCalledWith({ email: "grok@example.com" });
  });

  it("runs Grok oauth-only with an account claimed from the provider pool", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = {
      ...buildConfig(baseDir),
      providerId: "grok" as const,
      providerFlow: "oauth-only",
      startUrl: "https://accounts.x.ai/sign-up?redirect=grok-com",
    };
    const page = { url: () => "https://grok.com/" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-grok-oauth-only"),
        runId: "run-grok-oauth-only",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const claimAccount = jest.fn().mockResolvedValue({
      id: "grok-account-1",
      providerId: "grok",
      email: "existing-grok@example.com",
      password: "Existing!123",
      secrets: { ssoCookie: "existing-sso" },
    });
    const releaseAccount = jest.fn().mockResolvedValue(true);
    const runGrokPkceOAuthFlowSpy = jest.spyOn(grokPkceOauthFlow, "runGrokPkceOAuthFlow")
      .mockResolvedValue(buildGrokPkceResult("existing-grok@example.com"));
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow");
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow");
    const service = createService({
      browserService,
      providerRegistryService: {
        claimAccount,
        releaseAccount,
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("completed");
    expect(result.email).toBe("existing-grok@example.com");
    expect(result.accountSnapshot).toEqual(expect.objectContaining({
      source: "grok",
      credentialType: "grok_oauth",
      sourceAccountId: "grok-account-1",
    }));
    expect(claimAccount).toHaveBeenCalledWith(expect.objectContaining({
      providerId: "grok",
    }));
    expect(releaseAccount).not.toHaveBeenCalled();
    expect(browserService.launch).toHaveBeenCalledTimes(1);
    expect(runGrokPkceOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(runSignupFlowSpy).not.toHaveBeenCalled();
    expect(runOAuthFlowSpy).not.toHaveBeenCalled();
  });

  it("does not create unused SMS providers for source plans without SMS preflight", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = {
      ...buildConfig(baseDir),
      providerId: "grok" as const,
      providerFlow: "oauth-only",
      startUrl: "https://accounts.x.ai/sign-up?redirect=grok-com",
      sms: {
        ...buildConfig(baseDir).sms,
        provider: "sms-pool",
        smsPoolApiKey: "",
      },
    };
    const page = { url: () => "https://grok.com/" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-grok-no-sms"),
        runId: "run-grok-no-sms",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const smsProviderService = {
      create: jest.fn(() => {
        throw new Error("SMS provider should not be created");
      }),
    };
    jest.spyOn(grokPkceOauthFlow, "runGrokPkceOAuthFlow")
      .mockResolvedValue(buildGrokPkceResult("existing-grok@example.com"));
    const service = createService({
      browserService,
      smsProviderService,
      providerRegistryService: {
        claimAccount: jest.fn().mockResolvedValue({
          id: "grok-account-1",
          providerId: "grok",
          email: "existing-grok@example.com",
          password: "Existing!123",
          secrets: { ssoCookie: "existing-sso" },
        }),
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("completed");
    expect(smsProviderService.create).not.toHaveBeenCalled();
    expect(browserService.launch).toHaveBeenCalledTimes(1);
  });

  it("fails when the flow never reaches OAuth callback or stores tokens", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = { url: () => "https://auth.openai.com/api/accounts/authorize" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-missing-callback"),
        runId: "run-missing-callback",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(signupFlow, "runSignupFlow").mockResolvedValue({
      startUrl: "https://chatgpt.com",
      finalUrl: "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup",
      stepResults: [
        { name: "open-signup-modal", action: "click", url: "https://chatgpt.com", skipped: false },
        { name: "fill-email", action: "type", url: "https://chatgpt.com", skipped: false },
        { name: "submit-email", action: "click", url: "https://auth.openai.com/api/accounts/authorize", skipped: false },
      ],
    });
    jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(new Error("OAuth authorize 请求被拒绝: https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup"));

    const service = createService({ browserService });
    const result = await service.runOnce({ config });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("OAuth authorize 请求被拒绝");
    expect(result.tokenSnapshot).toBeNull();
    expect(result.accountSnapshot).toBeNull();
  });

  it("retries a transient browser launch failure once before running the flow", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    const onStart = jest.fn();

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest
        .fn()
        .mockRejectedValueOnce(new Error("browserType.launchPersistentContext: Failed to launch browser process"))
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext,
          page,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
        })),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: true, onStart });

    expect(result.status).toBe("completed");
    expect(browserService.launch).toHaveBeenCalledTimes(2);
    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(result.logs.some((entry) => entry.message === "浏览器启动失败，准备重试启动")).toBe(true);
  });

  it("releases the mail inbox after the run completes", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "alpha@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-release"),
        runId: "run-release",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({
      browserService,
      identityService: { generate: jest.fn().mockReturnValue({ ...buildIdentity(), mailboxAccount }) },
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });
    expect(result.status).toBe("completed");
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("does not log temp mailbox creation for mailpool", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "pool@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-mailpool"),
        runId: "run-mailpool",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);
    const logger = buildLogger();

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
      },
      loggerService: { createLogger: jest.fn().mockReturnValue(logger) },
    });

    const result = await service.runOnce({ config, oauthOnly: true });
    expect(result.status).toBe("completed");
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
    expect(logger.entries.some((entry) => entry.message === "开始创建临时邮箱")).toBe(false);
  });

  it("logs the generated password", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "pool@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const runId = "run-password-log";
    const artifactsDir = path.join(baseDir, "artifacts", runId);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir,
        runId,
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);
    const logger = buildLogger();
    const password = "Generated!123";

    const service = createService({
      browserService,
      identityService: { generate: jest.fn().mockReturnValue({ ...buildIdentity(), password }) },
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
      },
      loggerService: { createLogger: jest.fn().mockReturnValue(logger) },
    });

    const result = await service.runOnce({ config, oauthOnly: true, runId, artifactsDir });
    const passwordLog = logger.entries.find((entry) => entry.message === "账号密码已生成");
    const runRecord = JSON.parse(fs.readFileSync(path.join(result.artifactsDir, "run.json"), "utf8"));

    expect(result.status).toBe("completed");
    expect(passwordLog?.meta).toEqual(expect.objectContaining({
      runId,
      email: "pool@example.com",
      password,
      passwordPresent: true,
      name: "Test User",
      birthdate: "1999-01-01",
    }));
    expect(runRecord.logs).toEqual(expect.arrayContaining([
      expect.objectContaining({
        message: "账号密码已生成",
        meta: expect.objectContaining({
          email: "pool@example.com",
          password,
          passwordPresent: true,
        }),
      }),
    ]));
    const persistedPasswordLog = runRecord.logs.find(
      (entry: { message?: string }) => entry.message === "账号密码已生成",
    );
    expect(persistedPasswordLog.meta).toEqual(expect.objectContaining({ password }));
  });

  it("marks a mailpool mailbox as used after a successful run", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "pool@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const markMailboxUsed = jest.fn().mockResolvedValue(undefined);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-mailpool-used"),
        runId: "run-mailpool-used",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
        markMailboxUsed,
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });
    expect(result.status).toBe("completed");
    expect(markMailboxUsed).toHaveBeenCalledWith(config, mailboxAccount);
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("marks a mailbox as used before returning a failure once OAuth binding was committed", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = { url: () => "https://auth.openai.com/add-email" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "committed@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const markMailboxUsed = jest.fn().mockResolvedValue(undefined);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-mailbox-committed"),
        runId: "run-mailbox-committed",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockImplementation(async (params: any) => {
      params.context.mailboxBindingCommitted = true;
      throw new Error("OAuth callback 返回错误: access_denied: consent_verifier has already been used");
    });

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
        markMailboxUsed,
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("failed");
    expect(markMailboxUsed).toHaveBeenCalledWith(config, mailboxAccount);
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("puts a mailpool mailbox into cooldown after a terminal mailbox error", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = { url: () => "https://auth.openai.com/email-verification" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "pool@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const markMailboxCooldownOnTerminalError = jest.fn().mockResolvedValue(true);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-mailpool-cooldown"),
        runId: "run-mailpool-cooldown",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const terminalError = new MailboxTerminalError("provider_policy_block", {
      subject: "Several accounts created for OpenAI",
      from: "noreply@simplelogin.io",
      to: "pool@example.com",
    });
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(terminalError);

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
        markMailboxCooldownOnTerminalError,
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });
    expect(result.status).toBe("failed");
    expect(markMailboxCooldownOnTerminalError).toHaveBeenCalledWith(config, mailboxAccount, terminalError, expect.any(Object));
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("disables a mailpool mailbox on verification code timeout", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = { url: () => "https://auth.openai.com/email-verification" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "pool@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const markMailboxDisabledOnVerificationTimeout = jest.fn().mockResolvedValue(true);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-mailpool-timeout"),
        runId: "run-mailpool-timeout",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(new Error("等待邮箱验证码超时: pool@example.com"));

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
        markMailboxDisabledOnVerificationTimeout,
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });
    expect(result.status).toBe("failed");
    expect(markMailboxDisabledOnVerificationTimeout).toHaveBeenCalledWith(
      config,
      mailboxAccount,
      expect.any(Error),
      expect.any(Object),
    );
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("disables the selected OAuth mailbox when its one-time-code entry is unavailable", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "oauth-mailpool";

    const page = { url: () => "https://auth.openai.com/log-in/password" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "stuck@example.com", poolEntryId: "oauth-entry-stuck" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const markMailboxDisabledOnOAuthEmailOtpEntryUnavailable = jest.fn().mockResolvedValue(true);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-oauth-entry-unavailable"),
        runId: "run-oauth-entry-unavailable",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(
      new Error("OAuth 验证码登录入口未稳定出现"),
    );

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
        markMailboxDisabledOnOAuthEmailOtpEntryUnavailable,
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("failed");
    expect(markMailboxDisabledOnOAuthEmailOtpEntryUnavailable).toHaveBeenCalledWith(
      config,
      mailboxAccount,
      expect.any(Error),
      expect.any(Object),
    );
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("disables the selected OAuth mailbox when OpenAI reports account_deactivated", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "oauth-mailpool";

    const page = { url: () => "https://auth.openai.com/email-verification" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const mailboxAccount = { email: "deactivated@example.com", poolEntryId: "oauth-entry-deactivated" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const markMailboxDisabledOnOpenAiAccountDeactivated = jest.fn().mockResolvedValue(true);
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-account-deactivated"),
        runId: "run-account-deactivated",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(
      new Error("OpenAI 账号已被停用（account_deactivated）"),
    );

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
        markMailboxDisabledOnOpenAiAccountDeactivated,
      },
    });

    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("failed");
    expect(markMailboxDisabledOnOpenAiAccountDeactivated).toHaveBeenCalledWith(
      config,
      mailboxAccount,
      expect.any(Error),
      expect.any(Object),
    );
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("runs signup flow then finalizes oauth when about-you reached", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-2"),
        runId: "run-2",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow").mockResolvedValue({
      finalUrl: "https://auth.openai.com/about-you",
      stepResults: [],
    } as any);
    const logger = buildLogger();
    const loggerService = { createLogger: jest.fn().mockReturnValue(logger) };
    const completeAboutYouSpy = jest.spyOn(oauthFlow, "completeAboutYou").mockImplementation(async () => {
      const messages = logger.entries.map((entry) => entry.message);
      expect(messages).toContain("注册页面阶段结束，准备处理 AboutYou");
      expect(messages).not.toContain("AboutYou 阶段结束，准备打开 OAuth 授权链接");
      expect(messages).not.toContain("打开 OAuth 标签页");
      logger.action("开始填写 AboutYou");
      return { ok: true } as any;
    });
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow").mockImplementation(async () => {
      const messages = logger.entries.map((entry) => entry.message);
      expect(messages).toContain("AboutYou 阶段结束，准备打开 OAuth 授权链接");
      return {
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
      } as any;
    });

    const service = createService({ browserService, loggerService });
    const result = await service.runOnce({ config, oauthOnly: false });

    expect(runSignupFlowSpy).toHaveBeenCalledTimes(1);
    expect(completeAboutYouSpy).toHaveBeenCalledTimes(1);
    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(logger.entries.map((entry) => entry.message)).toEqual(expect.arrayContaining([
      "注册页面阶段结束，准备处理 AboutYou",
      "开始填写 AboutYou",
      "AboutYou 阶段结束，准备打开 OAuth 授权链接",
    ]));
    expect(result.status).toBe("completed");
  });

  it("runs signup flow then finalizes oauth when signup lands on authorize", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-authorize"),
        runId: "run-authorize",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow").mockResolvedValue({
      finalUrl: "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup",
      stepResults: [
        { name: "submit-email", action: "click", url: "https://auth.openai.com/api/accounts/authorize", skipped: false },
      ],
    } as any);
    const completeAboutYouSpy = jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: false });

    expect(runSignupFlowSpy).toHaveBeenCalledTimes(1);
    expect(completeAboutYouSpy).toHaveBeenCalledTimes(1);
    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("completed");
  });

  it("runs signup flow then finalizes oauth when signup lands on log-in password for an existing account", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-login-password"),
        runId: "run-login-password",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow").mockResolvedValue({
      finalUrl: "https://auth.openai.com/log-in/password",
      stepResults: [
        { name: "submit-email", action: "click", url: "https://auth.openai.com/log-in/password", skipped: false },
        { name: "fill-password", action: "type", url: "https://auth.openai.com/log-in/password", skipped: true },
        { name: "submit-password-step", action: "click", url: "https://auth.openai.com/log-in/password", skipped: true },
      ],
    } as any);
    const completeAboutYouSpy = jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: false });

    expect(runSignupFlowSpy).toHaveBeenCalledTimes(1);
    expect(completeAboutYouSpy).toHaveBeenCalledTimes(1);
    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("completed");
  });

  it("restarts once and replays OAuth with the registered phone and password after invalid_state", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.signupScenario = "chatgpt-phone-first";
    config.mail.provider = "mailpool";
    const onBrowserStateChange = jest.fn();
    const mailboxAccount = { email: "oauth-replay@example.com" };
    const releaseInbox = jest.fn().mockResolvedValue(undefined);
    const markMailboxUsed = jest.fn().mockResolvedValue(undefined);

    const firstPage = {
      url: () => "https://chatgpt.com/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const secondPage = {
      url: () => "about:blank",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const firstContext = { close: jest.fn().mockResolvedValue(undefined) };
    const secondContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest
        .fn()
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext: firstContext,
          page: firstPage,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
        }))
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext: secondContext,
          page: secondPage,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9224 },
        })),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow").mockImplementation(async (params: any) => {
      params.context.phoneSignupCredential = {
        phoneNumber: "+14303075895",
        countryIso: "US",
        countryDialCode: "1",
      };
      return {
        finalUrl: "https://chatgpt.com/",
        stepResults: [
          { name: "submit-verification-code", action: "click", url: "https://chatgpt.com/", skipped: false },
        ],
      } as any;
    });
    jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow")
      .mockImplementationOnce(async (params: any) => {
        params.context.mailboxBindingCommitted = true;
        throw new Error("OAuth callback 返回错误: invalid_state: 您的登录会话已失效。请重新开始以继续。");
      })
      .mockResolvedValueOnce({
        callbackUrl: "https://chatgpt.com/",
        tokens: {
          accessToken: "access",
          refreshToken: "refresh",
          idToken: "id",
          expiresIn: 3600,
          accountId: "acc",
        },
      } as any);

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue(mailboxAccount),
          releaseInbox,
        }),
        markMailboxUsed,
      },
    });
    const result = await service.runOnce({ config, oauthOnly: false, onBrowserStateChange });

    expect(result.status).toBe("completed");
    expect(browserService.launch).toHaveBeenCalledTimes(2);
    expect(runSignupFlowSpy).toHaveBeenCalledTimes(1);
    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(2);
    expect(runOAuthFlowSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({
      loginPreference: "phone-password",
      context: expect.objectContaining({
        password: expect.any(String),
        phoneSignupCredential: {
          phoneNumber: "+14303075895",
          countryIso: "US",
          countryDialCode: "1",
        },
      }),
    }));
    expect(onBrowserStateChange).toHaveBeenCalledWith(expect.objectContaining({
      runId: result.runId,
      reason: "oauth-session-restart-replay",
    }));
    expect(firstContext.close).toHaveBeenCalledTimes(1);
    expect(firstPage.close).toHaveBeenCalledTimes(1);
    expect(markMailboxUsed).toHaveBeenCalledTimes(1);
    expect(markMailboxUsed).toHaveBeenCalledWith(config, mailboxAccount);
    expect(releaseInbox).toHaveBeenCalledWith(mailboxAccount);
  });

  it("keeps phone replacement restarts independent from ordinary browser replay budget", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.signupScenario = "chatgpt-phone-first";
    const onBrowserStateChange = jest.fn();
    const pages = Array.from({ length: 5 }, (_, index) => ({
      url: () => index === 4
        ? "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup"
        : "https://chatgpt.com/",
      close: jest.fn().mockResolvedValue(undefined),
    }));
    const browserContexts = Array.from({ length: 5 }, () => ({
      close: jest.fn().mockResolvedValue(undefined),
    }));
    let launchIndex = 0;
    const browserService = {
      launch: jest.fn().mockImplementation(async (_config: AutomationConfig, session: any) => {
        const index = launchIndex;
        launchIndex += 1;
        return {
          browserContext: browserContexts[index],
          page: pages[index],
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: {
            browserVersion: "test",
            actualExecutablePath: "mock",
            debugPort: 9222 + index * 2,
          },
        };
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    const observedReplacementCounts: Array<number | undefined> = [];
    let signupCall = 0;
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow").mockImplementation(async (params: any) => {
      observedReplacementCounts.push(params.context.phoneSignupReplacementReplayCount);
      signupCall += 1;
      if (signupCall <= 2) {
        throw Object.assign(new Error("当前手机号已有账号，需要换号"), {
          code: "phone_signup_phone_replacement_restart",
        });
      }
      if (signupCall <= 4) {
        throw Object.assign(new Error("OpenAI 页面异常，需要复用当前手机号重放"), {
          code: "phone_signup_browser_restart",
        });
      }
      return {
        finalUrl: "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup",
        stepResults: [
          {
            name: "submit-phone",
            action: "click",
            url: "https://auth.openai.com/api/accounts/authorize",
            skipped: false,
          },
        ],
      } as any;
    });
    jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({ browserService });
    const result = await service.runOnce({
      config,
      oauthOnly: false,
      onBrowserStateChange,
    });

    expect(result.status).toBe("completed");
    expect(browserService.launch).toHaveBeenCalledTimes(5);
    expect(runSignupFlowSpy).toHaveBeenCalledTimes(5);
    expect(observedReplacementCounts).toEqual([undefined, 1, 2, 2, 2]);
    expect(onBrowserStateChange.mock.calls.map(([event]) => event.reason)).toEqual([
      "phone-replacement-replay",
      "phone-replacement-replay",
      "source-browser-restart-replay",
      "source-browser-restart-replay",
    ]);
    for (const browserContext of browserContexts.slice(0, -1)) {
      expect(browserContext.close).toHaveBeenCalledTimes(1);
    }
    for (const page of pages.slice(0, -1)) {
      expect(page.close).toHaveBeenCalledTimes(1);
    }
  });

  it("restarts browser once and replays signup flow after replayable startup failure", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    const onStart = jest.fn();
    const onBrowserStateChange = jest.fn();

    const firstPage = {
      url: () => "chrome-error://chromewebdata/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const secondPage = {
      url: () => "about:blank",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const firstContext = { close: jest.fn().mockResolvedValue(undefined) };
    const secondContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest
        .fn()
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext: firstContext,
          page: firstPage,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
        }))
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext: secondContext,
          page: secondPage,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9224 },
        })),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    const runSignupFlowSpy = jest.spyOn(signupFlow, "runSignupFlow")
      .mockRejectedValueOnce(createStartupNavigationReplayableError(
        "https://chatgpt.com",
        new Error("page.goto: net::ERR_CONNECTION_CLOSED"),
        firstPage as any,
      ))
      .mockResolvedValueOnce({
        finalUrl: "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup",
        stepResults: [
          { name: "submit-email", action: "click", url: "https://auth.openai.com/api/accounts/authorize", skipped: false },
        ],
      } as any);
    jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: false, onStart, onBrowserStateChange });

    expect(result.status).toBe("completed");
    expect(runSignupFlowSpy).toHaveBeenCalledTimes(2);
    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(browserService.launch).toHaveBeenCalledTimes(2);
    expect(browserService.launch.mock.calls[0][1].runId).toBe(browserService.launch.mock.calls[1][1].runId);
    expect(String(browserService.launch.mock.calls[1][1].userDataDir || "")).toContain("-launch-2");
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onBrowserStateChange).toHaveBeenCalledWith(expect.objectContaining({
      runId: result.runId,
      reason: "startup-navigation-replay",
    }));
    expect(firstContext.close).toHaveBeenCalledTimes(1);
    expect(firstPage.close).toHaveBeenCalledTimes(1);
  });

  it("keeps the browser open on replayable startup failure when debug preservation is enabled", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.package.debugKeepBrowserOpen = true;

    const firstPage = {
      url: () => "chrome-error://chromewebdata/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const firstContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
        browserContext: firstContext,
        page: firstPage,
        artifactsDir: session.artifactsDir,
        runId: session.runId,
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
      })),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    jest.spyOn(signupFlow, "runSignupFlow").mockRejectedValueOnce(createStartupNavigationReplayableError(
      "https://chatgpt.com",
      new Error("page.goto: net::ERR_CONNECTION_CLOSED"),
      firstPage as any,
    ));

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: false });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("起始页面打开失败");
    expect(browserService.launch).toHaveBeenCalledTimes(1);
    expect(firstContext.close).not.toHaveBeenCalled();
    expect(firstPage.close).not.toHaveBeenCalled();

    await service.stopAllActiveRuns("test-cleanup");
    expect(firstContext.close).toHaveBeenCalledTimes(1);
    expect(firstPage.close).toHaveBeenCalledTimes(1);
  });

  it("fails after browser replay still cannot recover the startup page", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const firstPage = {
      url: () => "chrome-error://chromewebdata/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const secondPage = {
      url: () => "chrome-error://chromewebdata/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const thirdPage = {
      url: () => "chrome-error://chromewebdata/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const firstContext = { close: jest.fn().mockResolvedValue(undefined) };
    const secondContext = { close: jest.fn().mockResolvedValue(undefined) };
    const thirdContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest
        .fn()
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext: firstContext,
          page: firstPage,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
        }))
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext: secondContext,
          page: secondPage,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9224 },
        }))
        .mockImplementationOnce(async (_config: AutomationConfig, session: any) => ({
          browserContext: thirdContext,
          page: thirdPage,
          artifactsDir: session.artifactsDir,
          runId: session.runId,
          browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9226 },
        })),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    jest.spyOn(signupFlow, "runSignupFlow")
      .mockRejectedValueOnce(createStartupNavigationReplayableError(
        "https://chatgpt.com",
        new Error("page.goto: net::ERR_CONNECTION_CLOSED"),
        firstPage as any,
      ))
      .mockRejectedValueOnce(createStartupNavigationReplayableError(
        "https://chatgpt.com",
        new Error("page.goto: net::ERR_CONNECTION_CLOSED"),
        secondPage as any,
      ))
      .mockRejectedValueOnce(createStartupNavigationReplayableError(
        "https://chatgpt.com",
        new Error("page.goto: net::ERR_CONNECTION_CLOSED"),
        thirdPage as any,
      ));

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: false });

    expect(result.status).toBe("failed");
    expect(result.error).toContain("起始页面打开失败，浏览器重启后仍未恢复");
    expect(browserService.launch).toHaveBeenCalledTimes(3);
    expect(firstContext.close).toHaveBeenCalledTimes(1);
    expect(secondContext.close).toHaveBeenCalledTimes(1);
    expect(thirdContext.close).toHaveBeenCalledTimes(1);
  });

  it("closes the browser for HeroSMS phone-provider failures unless debug preservation is enabled", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = {
      url: () => "https://auth.openai.com/add-phone",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-herosms-failed"),
        runId: "run-herosms-failed",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(
      new Error("HeroSMS getNumberV2 请求失败: NO_BALANCE: Payment Required"),
    );

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("failed");
    expect(result.error).toBe("HeroSMS getNumberV2 请求失败: NO_BALANCE: Payment Required");
    expect(browserContext.close).toHaveBeenCalledTimes(1);
    expect(page.close).toHaveBeenCalledTimes(1);

    const stopped = await service.stopAllActiveRuns("test-cleanup");
    expect(stopped).toBe(0);
  });

  it("pre-acquires a HeroSMS number before launching the browser", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = {
      ...buildConfig(baseDir),
      sms: {
        ...buildConfig(baseDir).sms,
        provider: "herosms",
        heroSmsApiKey: "key-1",
      },
    };

    const browserService = {
      launch: jest.fn(),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const broker = {
      getActivation: jest.fn().mockRejectedValue(new Error("HeroSMS getNumberV2 取号超时: 120 秒内仍无号码: NO_NUMBERS")),
      markAsFailed: jest.fn(),
    };
    const service = createService({
      browserService,
      smsProviderService: {
        create: jest.fn().mockReturnValue(broker),
      },
    });

    const result = await service.runOnce({ config });

    expect(result.status).toBe("failed");
    expect(result.email).toBe("");
    expect(result.error).toContain("HeroSMS getNumberV2 取号超时");
    expect(broker.getActivation).toHaveBeenCalledTimes(1);
    expect(browserService.launch).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(result.artifactsDir, "run.json"))).toBe(true);
    const runJson = JSON.parse(fs.readFileSync(path.join(result.artifactsDir, "run.json"), "utf8"));
    expect(runJson.email).toBe("");
  });

  it("uses an SMS reservation without requesting another activation", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = {
      ...buildConfig(baseDir),
      sms: {
        ...buildConfig(baseDir).sms,
        provider: "smsbower",
        smsBowerApiKey: "key-1",
      },
    };
    const page = { url: () => "about:blank" };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-reserved"),
        runId: "run-reserved",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    const runOAuthFlowSpy = jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);
    const broker = {
      getActivation: jest.fn(),
      getCurrentActivationIdentity: jest.fn().mockReturnValue({
        provider: "smsbower",
        activationId: "act-reserved",
        phoneNumber: "573181231372",
      }),
      getCurrentActivationNodeProxy: jest.fn().mockResolvedValue(null),
      setCurrentActivationNodeProxy: jest.fn(),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(false),
      releaseUnusedAttempt: jest.fn().mockResolvedValue(undefined),
    };
    const consumeActivationReservation = jest.fn().mockReturnValue({
      reservation: {
        reservationId: "reservation-1",
        provider: "smsbower",
        activationId: "act-reserved",
        phoneNumber: "573181231372",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        createdAt: "2026-04-15T01:18:00.000Z",
      },
      broker,
      lease: {
        activationId: "act-reserved",
        phoneNumber: "573181231372",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
    });
    const create = jest.fn();
    const service = createService({
      browserService,
      smsProviderService: {
        create,
        consumeActivationReservation,
      },
    });

    const result = await service.runOnce({
      config,
      oauthOnly: true,
      smsActivationReservationId: "reservation-1",
    });

    expect(result.status).toBe("completed");
    expect(consumeActivationReservation).toHaveBeenCalledWith("reservation-1", config, expect.any(Object));
    expect(create).not.toHaveBeenCalled();
    expect(broker.getActivation).not.toHaveBeenCalled();
    expect(runOAuthFlowSpy).toHaveBeenCalledTimes(1);
    expect(broker.discardCurrentActivationIfUnused).toHaveBeenCalledWith("preacquired_run_completed_without_phone");
  });

  it("delays SMS acquisition for phone-first debug runs until the phone form is reached", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = {
      ...buildConfig(baseDir),
      signupScenario: "chatgpt-phone-first" as const,
      package: {
        ...buildConfig(baseDir).package,
        debugKeepBrowserOpen: true,
      },
      sms: {
        ...buildConfig(baseDir).sms,
        provider: "herosms",
        heroSmsApiKey: "key-1",
      },
    };

    const page = {
      url: () => "https://chatgpt.com/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-phone-debug"),
        runId: "run-phone-debug",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue({
        activationId: "act-delayed",
        phoneNumber: "818012345678",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      }),
    };
    jest.spyOn(signupFlow, "runSignupFlow").mockRejectedValue(new Error("phone entry debug stop"));

    const service = createService({
      browserService,
      smsProviderService: {
        create: jest.fn().mockReturnValue(broker),
      },
    });
    const result = await service.runOnce({ config });

    expect(result.status).toBe("failed");
    expect(result.error).toBe("phone entry debug stop");
    expect(browserService.launch).toHaveBeenCalledTimes(1);
    expect(broker.getActivation).not.toHaveBeenCalled();

    await service.stopAllActiveRuns("test-cleanup");
    expect(browserContext.close).toHaveBeenCalledTimes(1);
    expect(page.close).toHaveBeenCalledTimes(1);
  });

  it("cancels a pre-acquired SMS attempt when the run fails before phone usage", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = {
      ...buildConfig(baseDir),
      sms: {
        ...buildConfig(baseDir).sms,
        provider: "herosms",
        heroSmsApiKey: "key-1",
      },
    };
    const page = {
      url: () => "https://chatgpt.com/",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-preacquire-failed"),
        runId: "run-preacquire-failed",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue({
        activationId: "act-1",
        phoneNumber: "818012345678",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      }),
      markAsFailed: jest.fn(),
      releaseAttempt: jest.fn().mockResolvedValue(undefined),
      releaseUnusedAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(true),
    };
    jest.spyOn(signupFlow, "runSignupFlow").mockRejectedValue(new Error("dev reload"));

    const service = createService({
      browserService,
      smsProviderService: {
        create: jest.fn().mockReturnValue(broker),
      },
    });
    const result = await service.runOnce({ config });

    expect(result.status).toBe("failed");
    expect(result.error).toBe("dev reload");
    expect(broker.discardCurrentActivationIfUnused).toHaveBeenCalledWith("preacquired_run_failed_before_phone");
    expect(broker.releaseAttempt).not.toHaveBeenCalled();
    expect(broker.releaseUnusedAttempt).not.toHaveBeenCalled();
    expect(broker.markAsFailed).not.toHaveBeenCalled();
  });

  it("releases a preacquired SMS activation as unused when OAuth completes without phone binding", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.sms.provider = "sms-pool";
    config.sms.smsPoolApiKey = "key";
    const page = {
      url: () => "https://auth.openai.com/sign-in-with-chatgpt/codex/consent",
      goto: jest.fn().mockResolvedValue(undefined),
      waitForLoadState: jest.fn().mockResolvedValue(undefined),
      click: jest.fn().mockResolvedValue(undefined),
      fill: jest.fn().mockResolvedValue(undefined),
      selectOption: jest.fn().mockResolvedValue(undefined),
      evaluate: jest.fn().mockResolvedValue(""),
      $: jest.fn().mockResolvedValue(null),
      screenshot: jest.fn().mockResolvedValue(Buffer.from("")),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-oauth-without-phone"),
        runId: "run-oauth-without-phone",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue({
        activationId: "act-unused",
        phoneNumber: "16815929519",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      }),
      releaseUnusedAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(true),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "http://localhost:1455/auth/callback?code=ok",
      tokens: {
        access_token: "access",
        refresh_token: "refresh",
        id_token: "id",
        expires_in: 3600,
      },
    } as any);

    const service = createService({
      browserService,
      smsProviderService: {
        create: jest.fn().mockReturnValue(broker),
      },
    });
    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("completed");
    expect(result.smsBindingAttempted).toBe(false);
    expect(broker.discardCurrentActivationIfUnused).toHaveBeenCalledWith("preacquired_run_completed_without_phone");
    expect(broker.releaseUnusedAttempt).not.toHaveBeenCalled();
  });

  it("keeps the browser open in debug mode until manually stopped", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = {
      url: () => "about:blank",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-debug"),
        runId: "run-debug",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    config.package.debugKeepBrowserOpen = true;
    const service = createService({ browserService });
    const result = await service.runOnce({
      config,
      oauthOnly: true,
    });

    expect(result.status).toBe("completed");
    expect(browserContext.close).not.toHaveBeenCalled();
    expect(page.close).not.toHaveBeenCalled();

    const stopped = await service.stopAllActiveRuns("manual-stop");
    expect(stopped).toBe(1);
    expect(browserContext.close).toHaveBeenCalledTimes(1);
    expect(page.close).toHaveBeenCalledTimes(1);
  });

  it("does not preserve the browser after a manual stop even when debug preservation is enabled", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.package.debugKeepBrowserOpen = true;

    const page = {
      url: () => "https://auth.openai.com/email-verification",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-debug-stop"),
        runId: "run-debug-stop",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };

    let releaseFlow!: () => void;
    const flowCanFinish = new Promise<void>((resolve) => {
      releaseFlow = resolve;
    });
    let flowStarted!: () => void;
    const flowStartedSignal = new Promise<void>((resolve) => {
      flowStarted = resolve;
    });
    jest.spyOn(oauthFlow, "runOAuthFlow").mockImplementation(async ({ context }: any) => {
      flowStarted();
      await flowCanFinish;
      await context.assertNotStopped();
      throw new Error("unreachable");
    });

    const service = createService({ browserService });
    const runPromise = service.runOnce({
      config,
      oauthOnly: true,
    });

    await flowStartedSignal;
    const stopped = await service.stopAllActiveRuns("manual-stop");
    releaseFlow();
    const result = await runPromise;

    expect(stopped).toBe(1);
    expect(result.status).toBe("failed");
    expect(result.error).toBe("任务已停止");
    expect(browserContext.close).toHaveBeenCalledTimes(1);
    expect(page.close).toHaveBeenCalledTimes(1);
    expect(result.logs.some((entry) => entry.message === "保留浏览器用于 CDP 调试")).toBe(false);
  });

  it("keeps an attached browser context alive and only closes the attached page", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);

    const page = {
      url: () => "about:blank",
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = {
      close: jest.fn().mockResolvedValue(undefined),
    };
    const releaseDebugPortSpy = jest.spyOn(browserUtils, "releaseDebugPort");
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-attached"),
        runId: "run-attached",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock", debugPort: 9222 },
        ownsBrowserContext: false,
        ownsPage: true,
        ownsDebugPort: false,
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
      saveActiveScreenshot: jest.fn().mockResolvedValue(null),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockResolvedValue({
      callbackUrl: "https://chatgpt.com/",
      tokens: {
        accessToken: "access",
        refreshToken: "refresh",
        idToken: "id",
        expiresIn: 3600,
        accountId: "acc",
      },
    } as any);

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: true });

    expect(result.status).toBe("completed");
    expect(page.close).toHaveBeenCalledTimes(1);
    expect(browserContext.close).not.toHaveBeenCalled();
    expect(releaseDebugPortSpy).not.toHaveBeenCalled();
  });

  it("emits a page snapshot event when the run fails", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    const onEvent = jest.fn();

    const page = {
      url: () => "https://auth.openai.com/add-phone",
      title: jest.fn().mockResolvedValue("Add phone"),
      evaluate: jest.fn().mockResolvedValue("Phone required"),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-fail"),
        runId: "run-fail",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(new Error("OAuth 流程进入 add-phone"));

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: true, onEvent });

    expect(result.status).toBe("failed");
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({
      runId: result.runId,
      eventType: "page",
      message: "运行失败时页面快照",
      meta: expect.objectContaining({
        label: "run-failed",
        url: "https://auth.openai.com/add-phone",
        title: "Add phone",
      }),
    }));
  });

  it("disables a mailpool mailbox on add-phone without persisting a failed account snapshot", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = {
      url: () => "https://auth.openai.com/add-phone",
      title: jest.fn().mockResolvedValue("Add phone"),
      evaluate: jest.fn().mockResolvedValue("Phone required"),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-add-phone"),
        runId: "run-add-phone",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(signupFlow, "runSignupFlow").mockResolvedValue({
      startUrl: "https://chatgpt.com",
      finalUrl: "https://auth.openai.com/about-you",
      stepResults: [
        { name: "open-signup-modal", action: "click", url: "https://chatgpt.com", skipped: false },
        { name: "fill-email", action: "type", url: "https://chatgpt.com", skipped: false },
        { name: "submit-email", action: "click", url: "https://auth.openai.com/create-account/password", skipped: false },
        { name: "fill-password", action: "type", url: "https://auth.openai.com/create-account/password", skipped: false },
        { name: "submit-password-step", action: "click", url: "https://auth.openai.com/email-verification", skipped: false },
      ],
    } as any);
    jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(
      new Error("OAuth 流程进入 add-phone（电话号码必填），当前实现未接入手机号验证"),
    );
    const markMailboxDisabledOnPhoneRequired = jest.fn().mockResolvedValue(true);

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue({ email: "pool@example.com" }),
          releaseInbox: jest.fn().mockResolvedValue(undefined),
        }),
        markMailboxDisabledOnPhoneRequired,
      },
    });
    const result = await service.runOnce({ config });

    expect(result.status).toBe("failed");
    expect(result.accountSnapshot).toBeNull();
    expect(markMailboxDisabledOnPhoneRequired).toHaveBeenCalledWith(
      config,
      expect.objectContaining({ email: "pool@example.com" }),
      expect.any(Error),
      expect.any(Object),
    );
  });

  it("finishes with warning when a reused phone reaches OpenAI max usage", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = {
      url: () => "https://auth.openai.com/add-phone",
      title: jest.fn().mockResolvedValue("Add phone"),
      evaluate: jest.fn().mockResolvedValue("phone_max_usage_exceeded"),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-phone-max-usage"),
        runId: "run-phone-max-usage",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(signupFlow, "runSignupFlow").mockResolvedValue({
      startUrl: "https://chatgpt.com",
      finalUrl: "https://auth.openai.com/about-you",
      stepResults: [
        { name: "submit-verification-code", action: "click", url: "https://auth.openai.com/about-you", skipped: false },
      ],
    } as any);
    jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(
      new oauthFlow.OAuthPhoneMaxUsageExceededError(
        "OAuth 手机号不可继续使用: 验证过程中出错(phone_max_usage_exceeded)。请重试。",
        {
          activationId: "act-reused",
          phoneNumber: "66800000000",
          round: 3,
        },
      ),
    );
    const markMailboxDisabledOnPhoneRequired = jest.fn().mockResolvedValue(true);

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue({ email: "pool@example.com" }),
          releaseInbox: jest.fn().mockResolvedValue(undefined),
        }),
        markMailboxDisabledOnPhoneRequired,
      },
    });
    const result = await service.runOnce({ config });

    expect(result.status).toBe("warning");
    expect(result.error).toContain("phone_max_usage_exceeded");
    expect(result.tokenSnapshot).toBeNull();
    expect(result.accountSnapshot).toBeNull();
    expect(markMailboxDisabledOnPhoneRequired).not.toHaveBeenCalled();
    expect(browserContext.close).toHaveBeenCalledTimes(1);
  });

  it("finishes with warning when a previously bound phone is already in use", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    config.mail.provider = "mailpool";

    const page = {
      url: () => "https://auth.openai.com/add-phone",
      title: jest.fn().mockResolvedValue("Add phone"),
      evaluate: jest.fn().mockResolvedValue("phone_number_in_use"),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-phone-in-use"),
        runId: "run-phone-in-use",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(signupFlow, "runSignupFlow").mockResolvedValue({
      startUrl: "https://chatgpt.com",
      finalUrl: "https://auth.openai.com/about-you",
      stepResults: [
        { name: "submit-verification-code", action: "click", url: "https://auth.openai.com/about-you", skipped: false },
      ],
    } as any);
    jest.spyOn(oauthFlow, "completeAboutYou").mockResolvedValue({
      skipped: true,
      reason: "about-you-not-found",
    } as any);
    jest.spyOn(oauthFlow, "runOAuthFlow").mockRejectedValue(
      new oauthFlow.OAuthPhoneNumberInUseAfterBindingError(
        "OAuth 手机号不可继续使用: 验证过程中出错(phone_number_in_use)。请重试。",
        {
          activationId: "act-bound",
          phoneNumber: "66800000000",
          successfulTokenBindings: 1,
        },
      ),
    );
    const markMailboxDisabledOnPhoneRequired = jest.fn().mockResolvedValue(true);

    const service = createService({
      browserService,
      mailProviderService: {
        create: jest.fn().mockReturnValue({
          createInbox: jest.fn().mockResolvedValue({ email: "pool@example.com" }),
          releaseInbox: jest.fn().mockResolvedValue(undefined),
        }),
        markMailboxDisabledOnPhoneRequired,
      },
    });
    const result = await service.runOnce({ config });

    expect(result.status).toBe("warning");
    expect(result.error).toContain("phone_number_in_use");
    expect(result.tokenSnapshot).toBeNull();
    expect(result.accountSnapshot).toBeNull();
    expect(markMailboxDisabledOnPhoneRequired).not.toHaveBeenCalled();
    expect(browserContext.close).toHaveBeenCalledTimes(1);
  });

  it("emits network events for failed requests and abnormal responses", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    const onEvent = jest.fn();
    const listeners = new Map<string, Function[]>();

    const page = {
      url: () => "https://chatgpt.com",
      on: jest.fn((event: string, handler: Function) => {
        const current = listeners.get(event) ?? [];
        current.push(handler);
        listeners.set(event, current);
      }),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-network"),
        runId: "run-network",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockImplementation(async () => {
      for (const handler of listeners.get("requestfailed") ?? []) {
        handler({
          url: () => "https://chatgpt.com/api/auth",
          method: () => "POST",
          resourceType: () => "xhr",
          failure: () => ({ errorText: "net::ERR_TIMED_OUT" }),
        });
      }
      for (const handler of listeners.get("response") ?? []) {
        handler({
          status: () => 429,
          url: () => "https://auth.openai.com/api/challenge",
          request: () => ({
            method: () => "GET",
            resourceType: () => "fetch",
          }),
        });
        handler({
          status: () => 403,
          url: () => "https://auth.openai.com/awe/api/v2/rum?ddsource=browser",
          request: () => ({
            method: () => "POST",
            resourceType: () => "fetch",
          }),
        });
      }
      return {
        callbackUrl: "https://chatgpt.com/",
        tokens: {
          accessToken: "access",
          refreshToken: "refresh",
          idToken: "id",
          expiresIn: 3600,
          accountId: "acc",
        },
      } as any;
    });

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: true, onEvent });

    expect(result.status).toBe("completed");
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({
      runId: result.runId,
      eventType: "network",
      message: "网络请求失败",
      meta: expect.objectContaining({
        url: "https://chatgpt.com/api/auth",
        errorText: "net::ERR_TIMED_OUT",
      }),
    }));
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({
      runId: result.runId,
      eventType: "network",
      message: "网络响应异常",
      meta: expect.objectContaining({
        url: "https://auth.openai.com/api/challenge",
        status: 429,
      }),
    }));
    expect(onEvent).not.toHaveBeenCalledWith(expect.objectContaining({
      runId: result.runId,
      eventType: "network",
      meta: expect.objectContaining({
        url: expect.stringContaining("/awe/api/v2/rum"),
      }),
    }));
  });

  it("ignores aborted requests and cloudflare challenge noise", async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "automation-"));
    const config = buildConfig(baseDir);
    const onEvent = jest.fn();
    const listeners = new Map<string, Function[]>();

    const page = {
      url: () => "https://chatgpt.com",
      on: jest.fn((event: string, handler: Function) => {
        const current = listeners.get(event) ?? [];
        current.push(handler);
        listeners.set(event, current);
      }),
      close: jest.fn().mockResolvedValue(undefined),
    };
    const browserContext = { close: jest.fn().mockResolvedValue(undefined) };
    const browserService = {
      launch: jest.fn().mockResolvedValue({
        browserContext,
        page,
        artifactsDir: path.join(baseDir, "artifacts", "run-network-ignore"),
        runId: "run-network-ignore",
        browserInfo: { browserVersion: "test", actualExecutablePath: "mock" },
      }),
      saveScreenshot: jest.fn().mockResolvedValue(null),
      waitForPageSettled: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(oauthFlow, "runOAuthFlow").mockImplementation(async () => {
      for (const handler of listeners.get("requestfailed") ?? []) {
        handler({
          url: () => "https://auth.openai.com/cdn-cgi/challenge-platform/h/g/jsd/oneshot/test",
          method: () => "POST",
          resourceType: () => "xhr",
          failure: () => ({ errorText: "net::ERR_ABORTED" }),
        });
        handler({
          url: () => "https://chatgpt.com/assets/logo.svg",
          method: () => "GET",
          resourceType: () => "image",
          failure: () => ({ errorText: "net::ERR_CONNECTION_RESET" }),
        });
      }
      for (const handler of listeners.get("response") ?? []) {
        handler({
          status: () => 429,
          url: () => "https://auth.openai.com/cdn-cgi/challenge-platform/h/g/jsd/oneshot/test",
          request: () => ({
            method: () => "GET",
            resourceType: () => "fetch",
          }),
        });
      }
      return {
        callbackUrl: "https://chatgpt.com/",
        tokens: {
          accessToken: "access",
          refreshToken: "refresh",
          idToken: "id",
          expiresIn: 3600,
          accountId: "acc",
        },
      } as any;
    });

    const service = createService({ browserService });
    const result = await service.runOnce({ config, oauthOnly: true, onEvent });

    expect(result.status).toBe("completed");
    expect(onEvent).not.toHaveBeenCalledWith(expect.objectContaining({
      runId: result.runId,
      eventType: "network",
    }));
  });
});
