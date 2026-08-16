jest.mock("../../../../../src/registration/automation/browser.utils", () => ({
  isCloudflareChallengePage: jest.fn(async (page: { evaluate: (fn: () => boolean) => Promise<unknown> }) => {
    try {
      return Boolean(await page.evaluate(() => true));
    } catch (error) {
      return false;
    }
  }),
  isCloudflareChallengeUrl: jest.fn((rawUrl: string) => {
    const url = String(rawUrl || "").toLowerCase();
    return url.includes("challenges.cloudflare.com")
      || url.includes("/cdn-cgi/challenge-platform")
      || url.includes("/cdn-cgi/")
      || url.includes("__cf_chl")
      || url.includes("cf_chl_");
  }),
  isOpenAiErrorPage: jest.fn(async () => false),
  recordPageSnapshot: jest.fn(async () => undefined),
  resolveFlowDelayMs: jest.fn(() => 1),
  runGuardedPageAction: jest.fn(async (_page: unknown, _timeoutMs: number, execute: () => Promise<void>) => execute()),
  saveScreenshot: jest.fn(async () => undefined),
  typeLikeHuman: jest.fn(async () => undefined),
  waitForCloudflareClear: jest.fn(async () => false),
  waitForPageSettled: jest.fn(async () => undefined),
}));

import {
  __test__ as oauthFlowTestExports,
  captureOAuthCallbackAfterActionError,
  completeAboutYou,
  detectOAuthPageState,
  generateOAuthStart,
  resolveOAuthPhoneInput,
  setHiddenBirthdayInput,
  submitPrimaryAction,
  submitHiddenBirthdayInput,
  waitForOAuthEmailSubmissionTransition,
  waitForOAuthPasswordOtpSwitchReady,
  waitForOAuthOtpSubmissionTransition,
  waitForOAuthPhoneCodeReady,
} from "../../../../../src/providers/openai/automation/shared/oauth-flow";
import { isCloudflareChallengePage, isCloudflareChallengeUrl, recordPageSnapshot, resolveFlowDelayMs, saveScreenshot, typeLikeHuman, waitForCloudflareClear } from "../../../../../src/registration/automation/browser.utils";
import { SmsResendCooldownError } from "../../../../../src/registration/automation/sms/provider";

const asOAuthPage = <T extends object>(page: T) => {
  return page as Parameters<typeof detectOAuthPageState>[0];
};

const mockedResolveFlowDelayMs = jest.mocked(resolveFlowDelayMs);
const mockedTypeLikeHuman = jest.mocked(typeLikeHuman);
const mockedRecordPageSnapshot = jest.mocked(recordPageSnapshot);
const mockedSaveScreenshot = jest.mocked(saveScreenshot);
const mockedIsCloudflareChallengePage = jest.mocked(isCloudflareChallengePage);
const mockedWaitForCloudflareClear = jest.mocked(waitForCloudflareClear);

const testGlobals = globalThis as Record<string, unknown>;

beforeEach(() => {
  mockedIsCloudflareChallengePage.mockReset();
  mockedIsCloudflareChallengePage.mockImplementation(async (page: { evaluate?: (fn: () => boolean) => Promise<unknown> }) => {
    const value = await page.evaluate?.(() => true).catch(() => false);
    if (typeof value === "string") {
      const text = value.toLowerCase();
      return text.includes("cloudflare")
        || text.includes("turnstile")
        || text.includes("checking your browser")
        || text.includes("正在验证")
        || text.includes("请验证您是真人");
    }
    return Boolean(value);
  });
  mockedWaitForCloudflareClear.mockReset();
  mockedWaitForCloudflareClear.mockResolvedValue(false);
});

function buildPage(
  url: string,
  visibleSelectors: string[] = [],
  options: { evaluateResult?: unknown } = {},
) {
  return {
    url: () => url,
    evaluate: jest.fn(async () => options.evaluateResult ?? false),
    $: jest.fn(async (selector: string) => {
      if (!visibleSelectors.includes(selector)) {
        return null;
      }
      return {
        boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
        isVisible: async () => true,
        dispose: async () => undefined,
      };
    }),
  };
}

function buildOtpTransitionPage() {
  let loopCount = 0;

  return {
    __flowDelayMs: 1,
    url: jest.fn(() => {
      loopCount += 1;
      return loopCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/email-verification";
    }),
    $: jest.fn(async (selector: string) => {
      if (selector !== "input[name='code']" || loopCount >= 3) {
        return null;
      }
      return {
        boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
        isVisible: async () => true,
        dispose: async () => undefined,
      };
    }),
  };
}

function buildEmailSubmissionTransitionPage() {
  let loopCount = 0;

  return {
    __flowDelayMs: 1,
    url: jest.fn(() => {
      loopCount += 1;
      return loopCount >= 3
        ? "https://auth.openai.com/log-in/password"
        : "https://auth.openai.com/log-in";
    }),
    $: jest.fn(async (selector: string) => {
      if (
        !["input[name='password']", "input[name='new-password']", "input[type='password']"].includes(selector)
        || loopCount < 3
      ) {
        return null;
      }
      return {
        boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
        isVisible: async () => true,
        dispose: async () => undefined,
      };
    }),
  };
}

function buildPasswordOtpSwitchReadyPage(options: { codeVisible?: boolean; switchReadySequence?: boolean[] } = {}) {
  const codeVisible = Boolean(options.codeVisible);
  const readiness = [...(options.switchReadySequence || [true, true, true])];

  return {
    __flowDelayMs: 1,
    waitForLoadState: jest.fn(async () => undefined),
    url: jest.fn(() => "https://auth.openai.com/log-in/password"),
    evaluate: jest.fn(async () => {
      if (codeVisible) {
        return false;
      }
      return readiness.shift() ?? true;
    }),
    $: jest.fn(async (selector: string) => {
      if (codeVisible && selector === "input[name='code']") {
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }

      if (["input[name='password']", "input[name='new-password']", "input[type='password']"].includes(selector)) {
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }

      return null;
    }),
  };
}

function buildPhoneCodeReadyPage() {
  return {
    __flowDelayMs: 1,
    url: jest.fn(() => "https://auth.openai.com/add-phone"),
    $: jest.fn(async (selector: string) => {
      if (["input[name='phone_number']", "input[name='code']"].includes(selector)) {
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }
      return null;
    }),
  };
}

function buildPhoneCodeSlowTransitionPage() {
  let loopCount = 0;

  return {
    __flowDelayMs: 1,
    url: jest.fn(() => {
      loopCount += 1;
      return loopCount >= 35
        ? "https://chatgpt.com/"
        : "https://auth.openai.com/phone-verification";
    }),
    evaluate: jest.fn(async () => false),
    $: jest.fn(async (selector: string) => {
      if (
        !["input[name='code']", "input[autocomplete='one-time-code']", "input[inputmode='numeric']"].includes(selector)
        || loopCount >= 35
      ) {
        return null;
      }
      return {
        boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
        isVisible: async () => true,
        dispose: async () => undefined,
      };
    }),
  };
}

describe("detectOAuthPageState", () => {
  beforeEach(() => {
    mockedResolveFlowDelayMs.mockReturnValue(1);
  });

  it("detects invalid_state session-expired pages before treating them as generic login pages", async () => {
    const page = buildPage("https://auth.openai.com/log-in", [], {
      evaluateResult: "会话已失效 您的登录会话已失效。请重新开始以继续。错误代码: invalid_state",
    });

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("session_invalid");
  });

  it("keeps the Codex Desktop entry URL in the authorize state while it redirects", async () => {
    const page = buildPage("https://chatgpt.com/codex/desktop-auth?authorize_url=https%3A%2F%2Fauth.openai.com%2Foauth%2Fauthorize");

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("authorize");
  });

  it("detects email_already_in_use before retrying the OAuth email page", async () => {
    const page = buildPage("https://auth.openai.com/log-in", [], {
      evaluateResult: "Oops, an error occurred! An account already exists for this email address. error_code: email_already_in_use",
    });

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("email_already_in_use");
  });

  it("prefers email_otp when the code input is visible on the password page", async () => {
    const page = buildPage("https://auth.openai.com/log-in/password", ["input[name='code']"]);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("email_otp");
  });

  it("recognizes the check-inbox email OTP page when the input only exposes one-time-code attributes", async () => {
    jest.mocked(isCloudflareChallengePage).mockResolvedValueOnce(false);
    const page = {
      url: () => "https://auth.openai.com/log-in/password",
      evaluate: jest.fn(async () => "检查您的收件箱\n输入验证码以继续"),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[autocomplete='one-time-code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("email_otp");
  });

  it("still reports password when no code input is visible", async () => {
    const page = buildPage("https://auth.openai.com/log-in/password");

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("password");
  });

  it("waits longer for delayed password selectors when flow delay is high", async () => {
    mockedResolveFlowDelayMs.mockReturnValue(80);
    let checks = 0;
    const page = {
      url: () => "https://auth.openai.com/log-in",
      evaluate: jest.fn(async () => false),
      $: jest.fn(async (selector: string) => {
        if (!["input[name='password']", "input[name='new-password']", "input[type='password']"].includes(selector)) {
          return null;
        }
        checks += 1;
        if (checks < 4) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("password");
  });

  it("detects Cloudflare challenge pages", async () => {
    const page = buildPage("https://auth.openai.com/api/accounts/authorize", [], {
      evaluateResult: true,
    });

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("cloudflare");
  });

  it("detects authorize URLs with Cloudflare tokens as Cloudflare transitions", async () => {
    const page = buildPage("https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=token");
    jest.mocked(isCloudflareChallengePage).mockResolvedValueOnce(false);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("cloudflare");
    expect(isCloudflareChallengeUrl).toHaveBeenCalledWith("https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=token");
  });

  it("prefers a visible OTP input over a stale Cloudflare token on authorize", async () => {
    const page = buildPage("https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=token", ["input[name='code']"]);
    jest.mocked(isCloudflareChallengePage).mockResolvedValueOnce(false);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("email_otp");
  });

  it("prefers a visible password input over a stale Cloudflare token after manual clearance", async () => {
    const page = buildPage("https://auth.openai.com/log-in/password?__cf_chl_rt_tk=token", ["input[name='password']"]);
    jest.mocked(isCloudflareChallengePage).mockResolvedValueOnce(false);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("password");
  });

  it("detects about-you pages", async () => {
    const page = buildPage("https://auth.openai.com/about-you", ["input[name='name']"]);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("about_you");
  });

  it("detects add-phone pages", async () => {
    const page = buildPage("https://auth.openai.com/add-phone");

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("add_phone");
  });

  it("detects phone verification pages before generic code inputs", async () => {
    const page = buildPage("https://auth.openai.com/phone-verification", ["input[name='code']"]);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("phone_verification");
  });

  it("recognizes an OTP code input even while the URL is still on authorize", async () => {
    const page = buildPage("https://auth.openai.com/api/accounts/authorize?foo=bar", ["input[name='code']"]);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("email_otp");
  });

  it("detects authorize transition pages before consent or callback settles", async () => {
    const page = buildPage("https://auth.openai.com/api/accounts/authorize?foo=bar");

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("authorize");
  });

  it("detects blocked authorize pages from a recorded 403 response", async () => {
    const page = buildPage("https://auth.openai.com/api/accounts/authorize?foo=bar");

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }, {
        url: "https://auth.openai.com/api/accounts/authorize?foo=bar",
        status: 403,
      }),
    ).resolves.toBe("authorize_blocked");
  });

  it("detects OpenAI operation timeout pages as blocked authorize pages", async () => {
    const page = buildPage("https://auth.openai.com/api/accounts/authorize?foo=bar", [], {
      evaluateResult: "糟糕，出错了！ Operation timed out 重试",
    });
    jest.mocked(isCloudflareChallengePage).mockResolvedValueOnce(false);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("authorize_blocked");
  });

  it("prefers the current login page over a stale authorize observation", async () => {
    const page = buildPage("https://auth.openai.com/log-in", ["input[name='email']"]);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }, {
        url: "https://auth.openai.com/api/accounts/authorize?foo=bar",
        status: 200,
      }),
    ).resolves.toBe("email");
  });

  it("prefers a visible password field over the generic log-in url", async () => {
    const page = buildPage("https://auth.openai.com/log-in", ["input[name='password']"]);

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("password");
  });

  it("detects the post-phone Email required page as an email-binding step", async () => {
    const page = buildPage("https://auth.openai.com/add-email", ["input[name='email']", "button[type='submit']"], {
      evaluateResult: "Email required You’ll be able to log in with this email.",
    });

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("email_binding");
  });

  it("recognizes callback error results immediately", async () => {
    const callbackUrl = "http://localhost:1455/auth/callback?error=access_denied&error_description=consent_verifier%20has%20already%20been%20used&state=test-state";
    const page = buildPage(callbackUrl, [], { evaluateResult: "" });

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("callback");
  });

  it("detects unsupported-country OAuth pages", async () => {
    const page = buildPage("https://auth.openai.com/oauth/authorize?foo=bar", [], {
      evaluateResult: "{\"error\":{\"code\":\"unsupported_country_region_territory\",\"message\":\"Country, region, or territory not supported\"}}",
    });

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("unsupported_country");
  });

  it("detects account-deactivated OAuth pages before retrying the flow", async () => {
    const page = buildPage("https://auth.openai.com/email-verification", [], {
      evaluateResult: "身份验证错误\n该账户已被删除或停用。\n错误代码：account_deactivated",
    });

    await expect(
      detectOAuthPageState(asOAuthPage(page), {
        issuer: "https://auth.openai.com",
        clientId: "test",
        redirectUri: "http://localhost:1455/auth/callback",
        scope: "openid",
        consentPathFragment: "/consent",
      }),
    ).resolves.toBe("account_deactivated");
  });
});

describe("ensureOAuthCloudflareCheckpoint", () => {
  it("clears a challenge and requires the state machine to re-detect the page", async () => {
    const logger = {
      warn: jest.fn(),
      success: jest.fn(),
    };
    const page = {
      url: () => "https://auth.openai.com/log-in",
      __assertNotStopped: jest.fn(async () => undefined),
    };

    jest.mocked(isCloudflareChallengePage).mockClear();
    mockedWaitForCloudflareClear.mockClear();
    jest.mocked(isCloudflareChallengePage)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    mockedWaitForCloudflareClear.mockResolvedValueOnce(true);

    await expect(oauthFlowTestExports.ensureOAuthCloudflareCheckpoint(
      asOAuthPage(page),
      120_000,
      logger as never,
      "OAuth 邮箱步骤前",
    )).resolves.toBe(true);

    expect(mockedWaitForCloudflareClear).toHaveBeenCalledWith(
      page,
      90_000,
      logger,
      "OAuth 邮箱步骤前",
    );
    expect(page.__assertNotStopped).toHaveBeenCalledTimes(1);
  });

  it("fails closed when Cloudflare remains active after its step budget", async () => {
    const logger = {
      warn: jest.fn(),
      success: jest.fn(),
    };
    const page = {
      url: () => "https://auth.openai.com/log-in",
    };

    jest.mocked(isCloudflareChallengePage).mockClear();
    mockedWaitForCloudflareClear.mockClear();
    jest.mocked(isCloudflareChallengePage)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true);
    mockedWaitForCloudflareClear.mockResolvedValueOnce(false);

    await expect(oauthFlowTestExports.ensureOAuthCloudflareCheckpoint(
      asOAuthPage(page),
      500,
      logger as never,
      "OAuth 密码步骤后",
    )).rejects.toThrow("OAuth 密码步骤后 Cloudflare 人机验证未在 1000ms 内通过");
  });
});

describe("generateOAuthStart", () => {
  it("matches the Codex Desktop OAuth query shape", () => {
    const oauthStart = generateOAuthStart({
      issuer: "https://auth.openai.com",
      clientId: "app_EMoamEEZ73f0CkXaXp7hrann",
      redirectUri: "http://localhost:1455/auth/callback",
      scope: "openid profile email offline_access api.connectors.read api.connectors.invoke",
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    });

    const outer = new URL(oauthStart.authUrl);
    const authorizeUrl = outer.searchParams.get("authorize_url");

    expect(`${outer.origin}${outer.pathname}`).toBe("https://chatgpt.com/codex/desktop-auth");
    expect([...outer.searchParams.keys()]).toEqual([
      "authorize_url",
      "codex_streamlined_login",
      "no_universal_links",
    ]);
    expect(outer.searchParams.get("codex_streamlined_login")).toBe("true");
    expect(outer.searchParams.get("no_universal_links")).toBe("1");
    expect(authorizeUrl).not.toBeNull();

    const inner = new URL(authorizeUrl!);
    expect(`${inner.origin}${inner.pathname}`).toBe("https://auth.openai.com/oauth/authorize");
    expect([...inner.searchParams.keys()]).toEqual([
      "response_type",
      "client_id",
      "redirect_uri",
      "scope",
      "code_challenge",
      "code_challenge_method",
      "id_token_add_organizations",
      "codex_cli_simplified_flow",
      "state",
      "originator",
      "codex_app_version",
      "source_surface_stable_id",
      "codex_origin_stable_id",
      "codex_streamlined_login",
    ]);
    expect(inner.searchParams.get("client_id")).toBe("app_EMoamEEZ73f0CkXaXp7hrann");
    expect(inner.searchParams.get("redirect_uri")).toBe("http://localhost:1455/auth/callback");
    expect(inner.searchParams.get("response_type")).toBe("code");
    expect(inner.searchParams.get("scope")).toBe("openid profile email offline_access api.connectors.read api.connectors.invoke");
    expect(inner.searchParams.get("code_challenge_method")).toBe("S256");
    expect(inner.searchParams.get("codex_cli_simplified_flow")).toBe("true");
    expect(inner.searchParams.get("id_token_add_organizations")).toBe("true");
    expect(inner.searchParams.get("state")).toBe(oauthStart.state);
    expect(oauthStart.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(oauthStart.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(inner.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(inner.searchParams.get("originator")).toBe("Codex Desktop");
    expect(inner.searchParams.get("codex_app_version")).toBe("26.803.81509");
    expect(inner.searchParams.get("source_surface_stable_id")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(inner.searchParams.get("codex_origin_stable_id")).toBe(inner.searchParams.get("source_surface_stable_id"));
    expect(inner.searchParams.get("codex_streamlined_login")).toBe("true");
  });

  it("derives surface stable IDs with the Codex Desktop domain separator", () => {
    expect(oauthFlowTestExports.deriveCodexDesktopSurfaceStableId("00112233-4455-6677-8899-aabbccddeeff"))
      .toBe("d8d5f47b-77d9-4348-9061-4965d18bc844");
  });
});

describe("setHiddenBirthdayInput", () => {
  it("uses the native input setter before dispatching events", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;

    const dispatchEvent = jest.fn();
    let storedValue = "0919-09-01";
    let setterCalls = 0;
    const input: Record<string, unknown> & { dispatchEvent: typeof dispatchEvent } = {
      dispatchEvent,
    };

    class FakeInputElement {}
    Object.defineProperty(FakeInputElement.prototype, "value", {
      configurable: true,
      get() {
        return storedValue;
      },
      set(next: string) {
        setterCalls += 1;
        storedValue = next;
      },
    });

    Object.setPrototypeOf(input, FakeInputElement.prototype);
    testGlobals.HTMLInputElement = FakeInputElement as unknown as typeof HTMLInputElement;
    testGlobals.document = {
      querySelector: (selector: string) => selector === "input[name='birthday']" ? input : null,
    };

    const page = {
      evaluate: jest.fn(async (fn: (value: string) => boolean, value: string) => fn(value)),
    };

    try {
      await expect(setHiddenBirthdayInput(asOAuthPage(page), "1991-07-17")).resolves.toBe(true);
      expect(storedValue).toBe("1991-07-17");
      expect(setterCalls).toBe(1);
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });
});

describe("submitHiddenBirthdayInput", () => {
  it("writes the hidden birthday field and submits the enclosing form immediately", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;

    const dispatchEvent = jest.fn();
    const requestSubmit = jest.fn();
    let storedValue = "";
    const input: Record<string, unknown> & { dispatchEvent: typeof dispatchEvent } = {
      dispatchEvent,
    };
    const form: Record<string, unknown> & { requestSubmit: typeof requestSubmit } = {
      requestSubmit,
    };

    class FakeInputElement {}
    Object.defineProperty(FakeInputElement.prototype, "value", {
      configurable: true,
      get() {
        return storedValue;
      },
      set(next: string) {
        storedValue = next;
      },
    });

    Object.setPrototypeOf(input, FakeInputElement.prototype);
    testGlobals.HTMLInputElement = FakeInputElement as unknown as typeof HTMLInputElement;
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector === "input[name='birthday']") {
          return input;
        }
        if (selector === "form") {
          return form;
        }
        return null;
      },
    };

    const page = {
      evaluate: jest.fn(async (fn: (value: string) => boolean, value: string) => fn(value)),
    };

    try {
      await expect(submitHiddenBirthdayInput(asOAuthPage(page), "1991-07-17", 1000)).resolves.toBe(true);
      expect(storedValue).toBe("1991-07-17");
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
      expect(requestSubmit).toHaveBeenCalledTimes(1);
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });
});

describe("fillAboutYouExtraFields", () => {
  it("fills age and rewrites the hidden birthday field when the page keeps today's default", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;

    const dispatchEvent = jest.fn();
    let storedValue = "2026-05-04";
    const input: Record<string, unknown> & { dispatchEvent: typeof dispatchEvent } = {
      dispatchEvent,
    };

    class FakeInputElement {}
    Object.defineProperty(FakeInputElement.prototype, "value", {
      configurable: true,
      get() {
        return storedValue;
      },
      set(next: string) {
        storedValue = next;
      },
    });

    Object.setPrototypeOf(input, FakeInputElement.prototype);
    testGlobals.HTMLInputElement = FakeInputElement as unknown as typeof HTMLInputElement;
    testGlobals.document = {
      querySelector: (selector: string) => selector === "input[name='birthday']" ? input : null,
    };

    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='age']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, value?: string) => {
        if (value !== undefined) {
          return callback(value);
        }
        return callback();
      }),
    };

    try {
      await expect(
        oauthFlowTestExports.fillAboutYouExtraFields(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1991-07-17",
        }, 1000),
      ).resolves.toEqual({ filled: true, submitted: false, kind: "age" });

      expect(mockedTypeLikeHuman).toHaveBeenCalledWith(
        page,
        "input[name='age']",
        "32",
        1000,
        expect.objectContaining({ charDelayMs: expect.any(Number) }),
      );
      expect(storedValue).toBe("1991-07-17");
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });

  it("prefers hidden birthday over React Aria birthday date field segments", async () => {
    const originalInput = testGlobals.HTMLInputElement;
    testGlobals.HTMLInputElement = class FakeInputElement {} as unknown as typeof HTMLInputElement;
    let hiddenValue = "2026-05-04";
    const filled: Record<string, string> = {};
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (![
          "[role='spinbutton'][data-type='year']",
          "[role='spinbutton'][data-type='month']",
          "[role='spinbutton'][data-type='day']",
        ].includes(selector)) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      locator: jest.fn((selector: string) => ({
        click: jest.fn(async () => undefined),
        fill: jest.fn(async (value: string) => {
          filled[selector] = value;
          if (
            filled["[role='spinbutton'][data-type='year']"]
            && filled["[role='spinbutton'][data-type='month']"]
            && filled["[role='spinbutton'][data-type='day']"]
          ) {
            hiddenValue = [
              filled["[role='spinbutton'][data-type='year']"],
              filled["[role='spinbutton'][data-type='month']"],
              filled["[role='spinbutton'][data-type='day']"],
            ].join("-");
          }
        }),
      })),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => callback(arg)),
      keyboard: {
        press: jest.fn(async () => undefined),
        type: jest.fn(async (value: string) => {
          const calls = page.locator.mock.calls;
          const selector = calls[calls.length - 1]?.[0] || "";
          filled[selector] = value;
          if (
            filled["[role='spinbutton'][data-type='year']"]
            && filled["[role='spinbutton'][data-type='month']"]
            && filled["[role='spinbutton'][data-type='day']"]
          ) {
            hiddenValue = [
              filled["[role='spinbutton'][data-type='year']"],
              filled["[role='spinbutton'][data-type='month']"],
              filled["[role='spinbutton'][data-type='day']"],
            ].join("-");
          }
        }),
      },
    };
    const previousDocument = testGlobals.document;
    const hiddenInput = {
      get value() {
        return hiddenValue;
      },
      set value(next: string) {
        hiddenValue = next;
      },
      dispatchEvent: jest.fn(),
    };
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector === "input[name='birthday']") {
          return hiddenInput;
        }
        if (selector in filled) {
          return {
            value: filled[selector],
            textContent: filled[selector],
          };
        }
        return null;
      },
    };

    try {
      await expect(
        oauthFlowTestExports.fillAboutYouExtraFields(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1991-07-17",
        }, 1000),
      ).resolves.toEqual({ filled: true, submitted: false, kind: "hidden-birthday" });
      expect(filled).toEqual({});
      expect(hiddenValue).toBe("1991-07-17");
      expect(page.keyboard.type).not.toHaveBeenCalled();
    } finally {
      testGlobals.document = previousDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });

  it("accepts the age variant when the page derives a safe hidden birthday from age", async () => {
    const originalDocument = testGlobals.document;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='age']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => callback(arg)),
    };
    const logger = { action: jest.fn() };
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector === "input[name='age']") {
          return { value: "27" };
        }
        if (selector === "input[name='birthday']") {
          return { value: "1999-05-05" };
        }
        return null;
      },
    };

    try {
      await expect(
        oauthFlowTestExports.ensureAboutYouBirthdateBeforeSubmit(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "27",
          birthdate: "1999-01-09",
        }, 50, logger as never),
      ).resolves.toBeUndefined();
      expect(logger.action).not.toHaveBeenCalledWith(
        "AboutYou 年龄提交前状态记录",
        expect.any(Object),
      );
    } finally {
      testGlobals.document = originalDocument;
    }
  });

  it("does not block submit when the age variant keeps a mismatched hidden birthday", async () => {
    const originalDocument = testGlobals.document;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='age']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => callback(arg)),
    };
    const logger = { action: jest.fn() };
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector === "input[name='age']") {
          return { value: "32" };
        }
        if (selector === "input[name='birthday']") {
          return { value: "2022-08-26" };
        }
        return null;
      },
    };

    try {
      await expect(
        oauthFlowTestExports.ensureAboutYouBirthdateBeforeSubmit(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1994-01-09",
        }, 50, logger as never),
      ).resolves.toBeUndefined();
      expect(logger.action).not.toHaveBeenCalledWith(
        "AboutYou 年龄提交前状态记录",
        expect.any(Object),
      );
    } finally {
      testGlobals.document = originalDocument;
    }
  });

  it("uses hidden birthday when birthday date segments stay empty", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;
    const dispatchEvent = jest.fn();
    let storedValue = "";
    const hiddenInput: Record<string, unknown> & { dispatchEvent: typeof dispatchEvent } = {
      dispatchEvent,
    };

    class FakeInputElement {}
    Object.defineProperty(FakeInputElement.prototype, "value", {
      configurable: true,
      get() {
        return storedValue;
      },
      set(next: string) {
        storedValue = next;
      },
    });

    Object.setPrototypeOf(hiddenInput, FakeInputElement.prototype);
    testGlobals.HTMLInputElement = FakeInputElement as unknown as typeof HTMLInputElement;
    const visibleSegments: Record<string, string> = {
      year: "",
      month: "",
      day: "",
    };
    const segmentTypeFromSelector = (selector: string) => {
      if (selector.includes("data-type='year'") || selector.includes("aria-label*='年'")) {
        return "year";
      }
      if (selector.includes("data-type='month'") || selector.includes("aria-label*='月'")) {
        return "month";
      }
      if (selector.includes("data-type='day'") || selector.includes("aria-label*='日'")) {
        return "day";
      }
      return "";
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      $: jest.fn(async (selector: string) => {
        if (!segmentTypeFromSelector(selector)) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      locator: jest.fn((_selector: string) => ({
        click: jest.fn(async () => undefined),
        fill: jest.fn(async () => undefined),
      })),
      keyboard: {
        press: jest.fn(async () => undefined),
        type: jest.fn(async () => undefined),
      },
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => callback(arg)),
    };
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector === "input[name='birthday']") {
          return hiddenInput;
        }
        const type = segmentTypeFromSelector(selector);
        if (type) {
          return {
            value: visibleSegments[type],
            textContent: visibleSegments[type],
          };
        }
        return null;
      },
    };

    try {
      await expect(
        oauthFlowTestExports.ensureAboutYouBirthdateBeforeSubmit(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1991-07-17",
        }, 50, { action: jest.fn() } as never),
      ).resolves.toBeUndefined();
      expect(storedValue).toBe("1991-07-17");
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });

  it("falls back to birthday date segments when hidden birthday is unavailable", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;
    testGlobals.HTMLInputElement = class FakeInputElement {} as unknown as typeof HTMLInputElement;
    const filled: Record<string, string> = {};
    const visibleSegments: Record<string, string> = {
      year: "",
      month: "",
      day: "",
    };
    const segmentTypeFromSelector = (selector: string) => {
      if (selector.includes("data-type='year'") || selector.includes("aria-label*='年'")) {
        return "year";
      }
      if (selector.includes("data-type='month'") || selector.includes("aria-label*='月'")) {
        return "month";
      }
      if (selector.includes("data-type='day'") || selector.includes("aria-label*='日'")) {
        return "day";
      }
      return "";
    };
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (!segmentTypeFromSelector(selector)) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      locator: jest.fn((selector: string) => ({
        click: jest.fn(async () => undefined),
        fill: jest.fn(async (value: string) => {
          const type = segmentTypeFromSelector(selector);
          filled[type || selector] = value;
          if (type) {
            visibleSegments[type] = value;
          }
        }),
      })),
      keyboard: {
        press: jest.fn(async () => undefined),
        type: jest.fn(async (value: string) => {
          const calls = page.locator.mock.calls;
          const selector = calls[calls.length - 1]?.[0] || "";
          const type = segmentTypeFromSelector(selector);
          filled[type || selector] = value;
          if (type) {
            visibleSegments[type] = value;
          }
        }),
      },
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => callback(arg)),
    };
    testGlobals.document = {
      querySelector: (selector: string) => {
        const type = segmentTypeFromSelector(selector);
        if (type) {
          return {
            value: visibleSegments[type],
            textContent: visibleSegments[type],
          };
        }
        return null;
      },
    };

    try {
      await expect(
        oauthFlowTestExports.fillAboutYouExtraFields(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1991-07-17",
        }, 1000),
      ).resolves.toEqual({ filled: true, submitted: false, kind: "birthday-segments" });
      expect(filled.year).toBe("1991");
      expect(filled.month).toBe("07");
      expect(filled.day).toBe("17");
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });

  it("targets birthday segments by visible order when aria labels are ambiguous", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;
    testGlobals.HTMLInputElement = class FakeInputElement {} as unknown as typeof HTMLInputElement;
    const visibleSegments: Record<string, string> = {
      year: "年",
      month: "月",
      day: "日",
    };
    const elements = [
      { value: visibleSegments.year, textContent: visibleSegments.year, getAttribute: () => "", setAttribute: (_name: string, value: string) => { visibleSegments.year = value; elements[0].value = value; elements[0].textContent = value; }, dispatchEvent: jest.fn(), getBoundingClientRect: () => ({ width: 10, height: 10 }) },
      { value: visibleSegments.month, textContent: visibleSegments.month, getAttribute: () => "", setAttribute: (_name: string, value: string) => { visibleSegments.month = value; elements[1].value = value; elements[1].textContent = value; }, dispatchEvent: jest.fn(), getBoundingClientRect: () => ({ width: 10, height: 10 }) },
      { value: visibleSegments.day, textContent: visibleSegments.day, getAttribute: () => "", setAttribute: (_name: string, value: string) => { visibleSegments.day = value; elements[2].value = value; elements[2].textContent = value; }, dispatchEvent: jest.fn(), getBoundingClientRect: () => ({ width: 10, height: 10 }) },
    ];
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (!selector.includes("[role='spinbutton']") || selector.includes("年龄") || selector.includes("Age")) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      locator: jest.fn(() => ({
        click: jest.fn(async () => undefined),
        fill: jest.fn(async () => undefined),
      })),
      keyboard: {
        press: jest.fn(async () => undefined),
        type: jest.fn(async () => undefined),
      },
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        const originalWindow = testGlobals.window;
        testGlobals.window = {
          getComputedStyle: () => ({ display: "block", visibility: "visible" }),
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.window = originalWindow;
        }
      }),
    };
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector.includes("[data-type=")) {
          return null;
        }
        if (selector.includes("[aria-label*='日']")) {
          return elements[0];
        }
        return null;
      },
      querySelectorAll: (selector: string) => selector === "[role='spinbutton']" ? elements : [],
    };

    try {
      await expect(
        oauthFlowTestExports.fillAboutYouExtraFields(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1990-09-28",
        }, 1000),
      ).resolves.toEqual({ filled: true, submitted: false, kind: "birthday-segments" });
      expect(visibleSegments).toEqual({ year: "1990", month: "09", day: "28" });
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });

  it("fills hidden birthday without submitting before required consent is accepted", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;

    const dispatchEvent = jest.fn();
    const requestSubmit = jest.fn();
    let storedValue = "";
    const input: Record<string, unknown> & { dispatchEvent: typeof dispatchEvent } = {
      dispatchEvent,
    };
    const form: Record<string, unknown> & { requestSubmit: typeof requestSubmit } = {
      requestSubmit,
    };

    class FakeInputElement {}
    Object.defineProperty(FakeInputElement.prototype, "value", {
      configurable: true,
      get() {
        return storedValue;
      },
      set(next: string) {
        storedValue = next;
      },
    });

    Object.setPrototypeOf(input, FakeInputElement.prototype);
    testGlobals.HTMLInputElement = FakeInputElement as unknown as typeof HTMLInputElement;
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector === "input[name='birthday']") {
          return input;
        }
        if (selector === "form") {
          return form;
        }
        return null;
      },
    };

    const page = {
      $: jest.fn(async () => null),
      evaluate: jest.fn(async (fn: (value: string) => boolean, value: string) => fn(value)),
    };

    try {
      await expect(
        oauthFlowTestExports.fillAboutYouExtraFields(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1991-07-17",
        }, 1000),
      ).resolves.toEqual({ filled: true, submitted: false, kind: "hidden-birthday" });
      expect(storedValue).toBe("1991-07-17");
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
      expect(requestSubmit).not.toHaveBeenCalled();
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });

  it("uses slash formatted value for visible masked birthday text input", async () => {
    mockedTypeLikeHuman.mockClear();
    const birthdaySelector = "input[aria-label*='生日日期']";
    let visibleBirthday = "";
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (selector !== birthdaySelector) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      $eval: jest.fn(async (_selector: string, callback: (element: { type: string }) => unknown) => {
        return callback({ type: "text" });
      }),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        const originalDocument = testGlobals.document;
        testGlobals.document = {
          querySelector: (selector: string) => {
            if (selector === birthdaySelector) {
              return { value: visibleBirthday, textContent: visibleBirthday };
            }
            return null;
          },
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.document = originalDocument;
        }
      }),
    };
    mockedTypeLikeHuman.mockImplementationOnce(async (_page, _selector, value) => {
      visibleBirthday = String(value || "");
    });

    await expect(
      oauthFlowTestExports.fillAboutYouExtraFields(asOAuthPage(page), {
        email: "test@example.com",
        password: "secret",
        firstName: "Test",
        lastName: "User",
        name: "Test User",
        age: "32",
        birthdate: "1991-07-17",
      }, 1000),
    ).resolves.toEqual({ filled: true, submitted: false, kind: "birthdate" });

    expect(mockedTypeLikeHuman).toHaveBeenCalledWith(
      page,
      birthdaySelector,
      "1991/07/17",
      1000,
      expect.objectContaining({ charDelayMs: expect.any(Number) }),
    );
    mockedTypeLikeHuman.mockClear();
    mockedTypeLikeHuman.mockImplementation(async () => undefined);
  });

  it("retries visible birthday input formats before relying on hidden birthday", async () => {
    mockedTypeLikeHuman.mockClear();
    const originalDocument = testGlobals.document;
    const birthdaySelector = "input[placeholder*='生日']";
    let visibleBirthday = "";
    let hiddenBirthday = "2026-05-06";
    const typedValues: string[] = [];
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      $: jest.fn(async (selector: string) => {
        if (selector !== birthdaySelector) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      $eval: jest.fn(async (_selector: string, callback: (element: { type: string }) => unknown) => {
        return callback({ type: "text" });
      }),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => callback(arg)),
    };
    testGlobals.document = {
      querySelector: (selector: string) => {
        if (selector === birthdaySelector) {
          return { value: visibleBirthday, textContent: visibleBirthday };
        }
        if (selector === "input[name='birthday']") {
          return { value: hiddenBirthday };
        }
        if (selector.includes("[role='spinbutton']")) {
          const type = selector.includes("year")
            ? "年"
            : selector.includes("month")
              ? "月"
              : "日";
          return { value: type, textContent: type };
        }
        return null;
      },
    };
    mockedTypeLikeHuman.mockImplementation(async (_page, _selector, value) => {
      const nextValue = String(value || "");
      typedValues.push(nextValue);
      visibleBirthday = nextValue === "19910717" ? "1991/07/17" : "";
      hiddenBirthday = "";
    });

    try {
      await expect(
        oauthFlowTestExports.ensureAboutYouBirthdateBeforeSubmit(asOAuthPage(page), {
          email: "test@example.com",
          password: "secret",
          firstName: "Test",
          lastName: "User",
          name: "Test User",
          age: "32",
          birthdate: "1991-07-17",
        }, 1000, { action: jest.fn() } as never),
      ).resolves.toBeUndefined();
      expect(typedValues).toEqual(["1991/07/17", "1991-07-17", "19910717"]);
    } finally {
      testGlobals.document = originalDocument;
      mockedTypeLikeHuman.mockClear();
      mockedTypeLikeHuman.mockImplementation(async () => undefined);
    }
  });
});

describe("ensureAboutYouBirthdate", () => {
  it("rewrites birthday when the page has reset hidden birthday to today", async () => {
    const originalDocument = testGlobals.document;
    const originalInput = testGlobals.HTMLInputElement;

    const dispatchEvent = jest.fn();
    let storedValue = "2026-05-04";
    const input: Record<string, unknown> & { dispatchEvent: typeof dispatchEvent } = {
      dispatchEvent,
    };

    class FakeInputElement {}
    Object.defineProperty(FakeInputElement.prototype, "value", {
      configurable: true,
      get() {
        return storedValue;
      },
      set(next: string) {
        storedValue = next;
      },
    });

    Object.setPrototypeOf(input, FakeInputElement.prototype);
    testGlobals.HTMLInputElement = FakeInputElement as unknown as typeof HTMLInputElement;
    testGlobals.document = {
      querySelector: (selector: string) => selector === "input[name='birthday']" ? input : null,
    };

    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, value?: string) => {
        if (value !== undefined) {
          return callback(value);
        }
        return callback();
      }),
      $: jest.fn(async () => null),
    };

    try {
      await expect(
        oauthFlowTestExports.ensureAboutYouBirthdate(asOAuthPage(page), "1991-07-17", 1000),
      ).resolves.toBe(true);
      expect(storedValue).toBe("1991-07-17");
      expect(dispatchEvent).toHaveBeenCalledTimes(2);
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.HTMLInputElement = originalInput;
    }
  });
});

describe("waitForOAuthOtpSubmissionTransition", () => {
  it("waits for the OTP page to transition into consent before returning", async () => {
    const page = buildOtpTransitionPage();

    await expect(
      waitForOAuthOtpSubmissionTransition(asOAuthPage(page), "/sign-in-with-chatgpt/codex/consent", 500),
    ).resolves.toBeUndefined();
  });

  it("fails when OAuth OTP submission stays on the same code page", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/email-verification"),
      evaluate: jest.fn(async () => "检查你的收件箱\n验证码\n继续"),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(
      waitForOAuthOtpSubmissionTransition(asOAuthPage(page), "/sign-in-with-chatgpt/codex/consent", 100),
    ).rejects.toThrow("OAuth 邮箱验证码提交未推进");
  });

  it("stops immediately when OTP submission reaches an account-deactivated page", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/email-verification"),
      evaluate: jest.fn(async () => "身份验证错误\n该账户已被删除或停用。\n错误代码：account_deactivated"),
      $: jest.fn(async () => null),
    };

    await expect(
      waitForOAuthOtpSubmissionTransition(asOAuthPage(page), "/sign-in-with-chatgpt/codex/consent", 500),
    ).rejects.toThrow("OpenAI 账号已被停用（account_deactivated）");
  });
});

describe("waitForOAuthEmailSubmissionTransition", () => {
  it("recognizes when the email step has advanced into the password page", async () => {
    const page = buildEmailSubmissionTransitionPage();

    await expect(
      waitForOAuthEmailSubmissionTransition(asOAuthPage(page), "/sign-in-with-chatgpt/codex/consent", 1200),
    ).resolves.toBe("password");
  });

  it("waits through an authorize Cloudflare transition after email submission", async () => {
    let checks = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => checks >= 4
        ? "https://auth.openai.com/email-verification"
        : "https://auth.openai.com/api/accounts/authorize"),
      evaluate: jest.fn(async () => false),
      $: jest.fn(async (selector: string) => {
        checks += 1;
        if (checks < 4 || selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };
    jest.mocked(isCloudflareChallengePage).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(
      waitForOAuthEmailSubmissionTransition(asOAuthPage(page), "/sign-in-with-chatgpt/codex/consent", 500),
    ).resolves.toBe("email_otp");
  });
});

describe("waitForOAuthPasswordOtpSwitchReady", () => {
  it("waits for the OTP-login entry to remain stable before switching", async () => {
    const page = buildPasswordOtpSwitchReadyPage({
      switchReadySequence: [true, true, true],
    });

    await expect(
      waitForOAuthPasswordOtpSwitchReady(asOAuthPage(page), 1200),
    ).resolves.toBe("switch_ready");
  });

  it("recognizes the live Log in with a one-time code entry", async () => {
    const page = {
      __flowDelayMs: 1,
      waitForLoadState: jest.fn(async () => undefined),
      url: jest.fn(() => "https://auth.openai.com/log-in/password"),
      evaluate: jest.fn(async (_callback: unknown, patterns?: string[]) => {
        return Array.isArray(patterns) ? patterns.includes("one-time code") : "";
      }),
      $: jest.fn(async (selector: string) => {
        if (!["input[name='password']", "input[name='new-password']", "input[type='password']"].includes(selector)) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(
      waitForOAuthPasswordOtpSwitchReady(asOAuthPage(page), 1200),
    ).resolves.toBe("switch_ready");
    expect(page.evaluate).toHaveBeenCalledWith(
      expect.any(Function),
      expect.arrayContaining(["one-time code"]),
    );
  });

  it("skips the click when the page has already advanced into email_otp", async () => {
    const page = buildPasswordOtpSwitchReadyPage({ codeVisible: true });

    await expect(
      waitForOAuthPasswordOtpSwitchReady(asOAuthPage(page), 1200),
    ).resolves.toBe("email_otp");
  });
});

describe("switchToEmailOtpLogin", () => {
  it("stops immediately when the OTP switch reaches invalid_state", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/log-in"),
      evaluate: jest.fn(async (_fn: unknown, patterns?: string[]) => {
        if (Array.isArray(patterns)) {
          return true;
        }
        return "会话已失效 错误代码: invalid_state";
      }),
      $: jest.fn(async () => null),
    };

    await expect(
      oauthFlowTestExports.switchToEmailOtpLogin(asOAuthPage(page), 1000),
    ).rejects.toThrow("OAuth 登录会话已失效: invalid_state");
  });

  it("fails instead of reporting success when the OTP switch click leaves the page on password", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/log-in/password"),
      evaluate: jest.fn(async (_fn: unknown, patterns?: string[]) => {
        if (Array.isArray(patterns)) {
          return true;
        }
        return false;
      }),
      $: jest.fn(async (selector: string) => {
        if (["input[name='password']", "input[name='new-password']", "input[type='password']"].includes(selector)) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(
      oauthFlowTestExports.switchToEmailOtpLogin(asOAuthPage(page), 100),
    ).rejects.toThrow("OAuth 切换一次性验证码登录后页面未进入验证码页");
  });

  it("succeeds when the OTP switch opens the check-inbox code page with a one-time-code input", async () => {
    let switched = false;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => switched
        ? "https://auth.openai.com/email-verification"
        : "https://auth.openai.com/log-in/password"),
      evaluate: jest.fn(async (_fn: unknown, patterns?: string[]) => {
        if (Array.isArray(patterns)) {
          switched = true;
          return true;
        }
        return switched ? "检查您的收件箱\n输入验证码以继续" : "";
      }),
      $: jest.fn(async (selector: string) => {
        if (!switched || selector !== "input[autocomplete='one-time-code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(
      oauthFlowTestExports.switchToEmailOtpLogin(asOAuthPage(page), 100),
    ).resolves.toBeUndefined();
  });

  it("waits through Cloudflare on authorize before deciding whether the OTP page opened", async () => {
    let switched = false;
    let otpVisibleChecks = 0;
    const page = {
      __flowDelayMs: 1,
      waitForLoadState: jest.fn(async () => undefined),
      url: jest.fn(() => otpVisibleChecks >= 3
        ? "https://auth.openai.com/email-verification"
        : "https://auth.openai.com/api/accounts/authorize"),
      evaluate: jest.fn(async (_fn: unknown, patterns?: string[]) => {
        if (Array.isArray(patterns)) {
          switched = true;
          return true;
        }
        return false;
      }),
      $: jest.fn(async (selector: string) => {
        if (!switched || selector !== "input[name='code']") {
          return null;
        }
        otpVisibleChecks += 1;
        if (otpVisibleChecks < 3) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };
    jest.mocked(isCloudflareChallengePage).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(
      oauthFlowTestExports.switchToEmailOtpLogin(asOAuthPage(page), 1000),
    ).resolves.toBeUndefined();
  });
});

describe("OAuth phone login recovery", () => {
  it("uses a real mouse click for the localized phone-login option", async () => {
    const mouseClick = jest.fn().mockResolvedValue(undefined);
    const page = {
      __flowDelayMs: 1,
      mouse: { click: mouseClick },
      url: jest.fn(() => "https://auth.openai.com/log-in"),
      evaluate: jest.fn(async (_fn: unknown, patterns?: string[]) => {
        expect(patterns).toContain("使用电话号码继续");
        return {
          x: 796,
          y: 670,
          text: "使用电话号码继续",
        };
      }),
    };

    await expect(
      oauthFlowTestExports.clickOAuthPhoneLoginOption(asOAuthPage(page), undefined),
    ).resolves.toBe(true);

    expect(mouseClick).toHaveBeenCalledWith(796, 670, expect.objectContaining({ delay: expect.any(Number) }));
  });

  it("waits and retries when the phone-login option renders late", async () => {
    let phoneInputVisible = false;
    let optionProbeCount = 0;
    const mouseClick = jest.fn(async () => {
      phoneInputVisible = true;
    });
    const page = {
      __flowDelayMs: 1,
      mouse: { click: mouseClick },
      url: jest.fn(() => "https://auth.openai.com/log-in"),
      evaluate: jest.fn(async (_fn: unknown, patterns?: string[]) => {
        if (!Array.isArray(patterns)) {
          return "";
        }
        optionProbeCount += 1;
        if (optionProbeCount < 2) {
          return null;
        }
        return {
          x: 796,
          y: 670,
          text: "continue with phone",
        };
      }),
      $: jest.fn(async (selector: string) => {
        if (!phoneInputVisible || selector !== "input[name='phone_number']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(
      oauthFlowTestExports.ensureOAuthPhoneLoginInput(asOAuthPage(page), 1500),
    ).resolves.toBeUndefined();

    expect(optionProbeCount).toBeGreaterThanOrEqual(2);
    expect(mouseClick).toHaveBeenCalledTimes(1);
  });
});

describe("handleOAuthPasswordState", () => {
  it("stops retrying the password OTP switch after the OAuth-level budget is exhausted", async () => {
    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
    };
    const page = {
      url: jest.fn(() => "https://auth.openai.com/log-in/password"),
    };

    await expect(oauthFlowTestExports.handleOAuthPasswordState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 100,
      artifactsDir: "/tmp",
      logger: logger as any,
      stepIndex: 3,
      runtimeBudget: { passwordOtpSwitchAttempts: 3 },
    })).rejects.toThrow("OAuth 密码页无法切换到验证码登录，已重试 3 次");
  });
});

describe("waitForOAuthPhoneCodeReady", () => {
  it("accepts a visible phone OTP input even when the phone input remains mounted", async () => {
    const page = buildPhoneCodeReadyPage();

    await expect(waitForOAuthPhoneCodeReady(asOAuthPage(page), 500)).resolves.toBeUndefined();
  });

  it("reports OpenAI phone_number_in_use instead of a generic missing OTP input", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      evaluate: jest.fn(async () => "糟糕，出错了！ 验证过程中出错 (phone_number_in_use)。请重试。"),
      $: jest.fn(async () => null),
    };

    await expect(waitForOAuthPhoneCodeReady(asOAuthPage(page), 500)).rejects.toThrow("OAuth 手机号不可继续使用");
  });

  it("reports OpenAI phone_max_usage_exceeded instead of a generic missing OTP input", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      evaluate: jest.fn(async () => "验证过程中出错(phone_max_usage_exceeded)。请重试。"),
      $: jest.fn(async () => null),
    };

    await expect(waitForOAuthPhoneCodeReady(asOAuthPage(page), 500)).rejects.toThrow("OAuth 手机号不可继续使用");
  });

  it("reports OpenAI invalid phone copy instead of waiting for a missing OTP input", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      evaluate: jest.fn(async () => "电话号码是必填项 电话号码无效。"),
      $: jest.fn(async () => null),
    };

    await expect(waitForOAuthPhoneCodeReady(asOAuthPage(page), 500)).rejects.toThrow("OAuth 手机号不可继续使用");
  });

  it("reports OpenAI phone-code send rejection instead of waiting for SMS", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      evaluate: jest.fn(async () => "无法向此电话号码发送验证码。请稍后重试或使用其他号码。"),
      $: jest.fn(async () => null),
    };

    await expect(waitForOAuthPhoneCodeReady(asOAuthPage(page), 500)).rejects.toThrow("OAuth 手机号不可继续使用");
  });

  it("reports OpenAI phone verification rate limiting instead of waiting for SMS", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      evaluate: jest.fn(async () => "你请求手机验证的次数过多。请稍后再试。"),
      $: jest.fn(async () => null),
    };

    await expect(waitForOAuthPhoneCodeReady(asOAuthPage(page), 500)).rejects.toThrow("OAuth 手机号不可继续使用");
  });
});

describe("waitForOAuthPhoneOtpSubmissionTransition", () => {
  it("waits longer than the old 30 second cutoff when phone code submission is slow", async () => {
    const page = buildPhoneCodeSlowTransitionPage();

    await expect(
      oauthFlowTestExports.waitForOAuthPhoneOtpSubmissionTransition(
        asOAuthPage(page),
        "/sign-in-with-chatgpt/codex/consent",
        120000,
      ),
    ).resolves.toBe("advanced");
    expect(page.url).toHaveBeenCalledTimes(35);
  });
});

describe("fillOAuthPhoneVerificationCode", () => {
  it("writes the phone code through the human typing helper first", async () => {
    let inputValue = "";
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      $eval: jest.fn(async () => "612348"),
      evaluate: jest.fn(async (_callback: unknown, arg?: { value?: string }) => {
        inputValue = String(arg?.value || "");
        return inputValue;
      }),
    };

    await expect(
      oauthFlowTestExports.fillOAuthPhoneVerificationCode(asOAuthPage(page), "612348", 500),
    ).resolves.toBe("input[name='code']");

    expect(mockedTypeLikeHuman).toHaveBeenCalledWith(
      asOAuthPage(page),
      "input[name='code']",
      "612348",
      500,
      expect.objectContaining({
        charDelayMs: expect.any(Number),
        postTypeDelayMs: expect.any(Number),
      }),
    );
    expect(page.evaluate).not.toHaveBeenCalled();
  });

  it("falls back to DOM setter when human typing does not populate the phone code", async () => {
    let inputValue = "";
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      $eval: jest.fn()
        .mockResolvedValueOnce("")
        .mockResolvedValueOnce("612348"),
      evaluate: jest.fn(async (_callback: unknown, arg?: { value?: string }) => {
        inputValue = String(arg?.value || "");
        return inputValue;
      }),
    };

    await expect(
      oauthFlowTestExports.fillOAuthPhoneVerificationCode(asOAuthPage(page), "612348", 500),
    ).resolves.toBe("input[name='code']");

    expect(inputValue).toBe("612348");
  });
});

describe("ensureOAuthSmsDeliveryChannel", () => {
  it("clicks the SMS delivery option when WhatsApp is currently selected", async () => {
    const smsClick = jest.fn();
    const whatsappClick = jest.fn();
    const makeOption = (options: {
      text: string;
      ariaPressed: string;
      click: jest.Mock;
    }) => ({
      textContent: options.text,
      disabled: false,
      getAttribute: jest.fn((name: string) => {
        if (name === "aria-label") {
          return options.text;
        }
        if (name === "aria-pressed") {
          return options.ariaPressed;
        }
        return "";
      }),
      getBoundingClientRect: jest.fn(() => ({ width: 120, height: 32 })),
      click: options.click,
    });
    const smsOption = makeOption({ text: "短信", ariaPressed: "false", click: smsClick });
    const whatsappOption = makeOption({ text: "WhatsApp", ariaPressed: "true", click: whatsappClick });
    const page = {
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        const previousDocument = testGlobals.document;
        const previousWindow = testGlobals.window;
        testGlobals.document = {
          querySelectorAll: jest.fn(() => [whatsappOption, smsOption]),
        };
        testGlobals.window = {
          getComputedStyle: jest.fn(() => ({
            display: "block",
            visibility: "visible",
          })),
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.document = previousDocument;
          testGlobals.window = previousWindow;
        }
      }),
    };

    await expect(
      (oauthFlowTestExports as any).ensureOAuthSmsDeliveryChannel(asOAuthPage(page), 1000),
    ).resolves.toBe(true);

    expect(smsClick).toHaveBeenCalledTimes(1);
    expect(whatsappClick).not.toHaveBeenCalled();
  });

  it("rechecks the delivery option after filling the phone number before submitting", async () => {
    const events: string[] = [];
    let phoneFilled = false;
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    const makeOption = (options: {
      text: string;
      ariaPressed: string;
      click: jest.Mock;
    }) => ({
      textContent: options.text,
      disabled: false,
      getAttribute: jest.fn((name: string) => {
        if (name === "aria-label") {
          return options.text;
        }
        if (name === "aria-pressed") {
          return options.ariaPressed;
        }
        return "";
      }),
      getBoundingClientRect: jest.fn(() => ({ width: 120, height: 32 })),
      click: options.click,
    });
    const smsClick = jest.fn(() => {
      events.push("sms-click");
    });
    const whatsappClick = jest.fn(() => {
      events.push("whatsapp-click");
    });
    const lease = {
      activationId: "act-channel-after-fill",
      phoneNumber: "573181231372",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue(lease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        events.push("submit");
        if (stage === "add-phone") {
          stage = "phone-verification";
          return;
        }
        if (stage === "phone-verification") {
          stage = "consent";
        }
      }),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        if (arg && typeof arg === "object" && "smsTexts" in arg) {
          const previousDocument = testGlobals.document;
          const previousWindow = testGlobals.window;
          const smsOption = makeOption({ text: "短信", ariaPressed: "false", click: smsClick });
          const whatsappOption = makeOption({ text: "WhatsApp", ariaPressed: "true", click: whatsappClick });
          testGlobals.document = {
            body: {
              innerText: phoneFilled ? "选择发送方式 WhatsApp 短信" : "添加手机号",
            },
            querySelectorAll: jest.fn(() => phoneFilled && stage === "add-phone" ? [whatsappOption, smsOption] : []),
          };
          testGlobals.window = {
            getComputedStyle: jest.fn(() => ({
              display: "block",
              visibility: "visible",
            })),
          };
          try {
            return callback(arg);
          } finally {
            testGlobals.document = previousDocument;
            testGlobals.window = previousWindow;
          }
        }
        if (arg && typeof arg === "object" && "fullNumber" in arg) {
          phoneFilled = true;
          events.push("fill-phone");
          return true;
        }
        return stage === "phone-verification" ? "查看你的手机 重新发送短信" : "";
      }),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "button[type='submit']"
          || (stage === "add-phone" && selector === "input[name='phone_number']")
          || (stage === "phone-verification" && selector === "input[name='code']")
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(events.indexOf("sms-click")).toBeGreaterThan(events.indexOf("fill-phone"));
    expect(events.indexOf("sms-click")).toBeLessThan(events.indexOf("submit"));
    expect(whatsappClick).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      "OAuth 手机验证码发送方式校验",
      expect.objectContaining({
        stage: "after-phone-input",
      }),
    );
  });

  it("replaces the phone when the verification page says the code was sent through WhatsApp", async () => {
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    let currentPhoneNumber = "";
    const firstLease = {
      activationId: "act-whatsapp-channel",
      phoneNumber: "573181231372",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockRejectedValue(new Error("should not wait for SMS")),
    };
    const secondLease = {
      activationId: "act-sms-channel",
      phoneNumber: "573001234567",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const getPageText = () => {
      if (stage !== "phone-verification") {
        return "添加手机号";
      }
      if (currentPhoneNumber === firstLease.phoneNumber) {
        return "查看你的手机 输入我们刚刚通过 WhatsApp 发送到 +57 318 1231372 的验证码。 重新发送 WhatsApp 消息";
      }
      return "查看你的手机 输入我们刚刚通过短信发送到 +57 300 1234567 的验证码。 重新发送短信";
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => {
        stage = "add-phone";
      }),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        if (stage === "add-phone") {
          stage = "phone-verification";
          return;
        }
        if (stage === "phone-verification") {
          stage = "consent";
        }
      }),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        if (arg && typeof arg === "object" && "fullNumber" in arg) {
          currentPhoneNumber = String((arg as { fullNumber?: string }).fullNumber || "").replace(/^\+/, "");
          return true;
        }
        if (arg && typeof arg === "object" && "smsTexts" in arg) {
          const previousDocument = testGlobals.document;
          const previousWindow = testGlobals.window;
          testGlobals.document = {
            body: {
              innerText: getPageText(),
            },
            querySelectorAll: jest.fn(() => []),
          };
          testGlobals.window = {
            getComputedStyle: jest.fn(() => ({
              display: "block",
              visibility: "visible",
            })),
          };
          try {
            return callback(arg);
          } finally {
            testGlobals.document = previousDocument;
            testGlobals.window = previousWindow;
          }
        }
        return getPageText();
      }),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "button[type='submit']"
          || (stage === "add-phone" && selector === "input[name='phone_number']")
          || (stage === "phone-verification" && selector === "input[name='code']")
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).not.toHaveBeenCalled();
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("non_sms_delivery_channel");
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 手机验证码发送方式不是短信，取消当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-whatsapp-channel",
        stage: "after-phone-submit",
      }),
    );
  });

  it("does not click the SMS resend button while checking the sent channel after phone submit", async () => {
    const resendClick = jest.fn();
    const resendButton = {
      textContent: "重新发送短信",
      disabled: false,
      getAttribute: jest.fn((name: string) => {
        if (name === "aria-label") {
          return "重新发送短信";
        }
        return "";
      }),
      getBoundingClientRect: jest.fn(() => ({ width: 140, height: 36 })),
      click: resendClick,
    };
    const logger = {
      info: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        const previousDocument = testGlobals.document;
        const previousWindow = testGlobals.window;
        testGlobals.document = {
          body: {
            innerText: "查看你的手机 输入我们刚刚通过短信发送到 +57 300 1234567 的验证码。 重新发送短信",
          },
          querySelectorAll: jest.fn(() => [resendButton]),
        };
        testGlobals.window = {
          getComputedStyle: jest.fn(() => ({
            display: "block",
            visibility: "visible",
          })),
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.document = previousDocument;
          testGlobals.window = previousWindow;
        }
      }),
    };

    await expect(
      (oauthFlowTestExports as any).ensureOAuthSmsDeliveryChannel(asOAuthPage(page), 1000, logger, {
        stage: "after-phone-submit",
        requireSmsWhenNonSmsVisible: true,
        clickSmsOption: false,
      }),
    ).resolves.toBe(false);

    expect(resendClick).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      "OAuth 手机验证码发送方式校验",
      expect.objectContaining({
        stage: "after-phone-submit",
        action: "none",
        hasSmsText: true,
      }),
    );
  });

  it("treats a submit-time switch to WhatsApp as a non-SMS channel even when the page stays on add-phone", async () => {
    const logger = {
      info: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        const previousDocument = testGlobals.document;
        const previousWindow = testGlobals.window;
        testGlobals.document = {
          body: {
            innerText: "We couldn't send a text message to this phone number, so we switched to WhatsApp. Continue to send a verification code on WhatsApp.",
          },
          querySelectorAll: jest.fn(() => []),
        };
        testGlobals.window = {
          getComputedStyle: jest.fn(() => ({
            display: "block",
            visibility: "visible",
          })),
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.document = previousDocument;
          testGlobals.window = previousWindow;
        }
      }),
    };

    await expect(
      (oauthFlowTestExports as any).ensureOAuthSmsDeliveryChannel(asOAuthPage(page), 1000, logger, {
        stage: "after-phone-submit",
        requireSmsWhenNonSmsVisible: true,
        clickSmsOption: false,
      }),
    ).rejects.toThrow("OAuth 手机验证码发送方式不是短信");

    expect(logger.info).toHaveBeenCalledWith(
      "OAuth 手机验证码发送方式校验",
      expect.objectContaining({
        stage: "after-phone-submit",
        hasActiveNonSmsChannel: true,
        hasNonSmsText: true,
      }),
    );
  });
});

describe("handleOAuthPhoneVerificationState", () => {
  it("fails fast when a Sub2API recovery account reaches phone verification", async () => {
    const page = {
      url: () => "https://auth.openai.com/phone-verification",
    };

    await expect(oauthFlowTestExports.handleOAuthPhoneVerificationState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        failFastOnPhoneVerification: true,
      } as any,
      logger: {} as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("OAuth 流程进入手机号验证");
  });

  it("fails fast on phone-verification when SMS is not configured", async () => {
    const page = {
      url: () => "https://auth.openai.com/phone-verification",
      title: jest.fn().mockResolvedValue("Phone verification"),
      evaluate: jest.fn().mockResolvedValue("查看你的手机 继续 重新发送短信"),
    };

    await expect(oauthFlowTestExports.handleOAuthPhoneVerificationState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {} as any,
      logger: {} as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("OAuth 流程进入手机号验证（电话号码必填），但未配置 SMS provider");

    expect(mockedRecordPageSnapshot).toHaveBeenCalledWith(asOAuthPage(page), expect.objectContaining({
      label: "oauth-phone-verification",
      message: "OAuth 进入 phone-verification",
    }));
  });

  it("fails fast when a standalone phone-verification page shows an invalid code", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/phone-verification"),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        const previousDocument = testGlobals.document;
        testGlobals.document = {
          body: {
            innerText: "查看你的手机 验证码错误 继续 重新发送短信",
          },
          querySelector: jest.fn(() => ({ value: "123456" })),
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.document = previousDocument;
        }
      }),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthPhoneVerificationState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        smsActivationBroker: {},
      } as any,
      logger: {} as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("OAuth 手机验证码提交未通过: invalid");
  });

  it("fails fast when a standalone phone-verification page says the phone was used recently", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/phone-verification"),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        const previousDocument = testGlobals.document;
        testGlobals.document = {
          body: {
            innerText: "此电话号码近期已被使用。请稍后再试。 继续 重新发送短信",
          },
          querySelector: jest.fn(() => ({ value: "123456" })),
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.document = previousDocument;
        }
      }),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthPhoneVerificationState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        smsActivationBroker: {},
      } as any,
      logger: {} as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("此电话号码近期已被使用");
  });
});

describe("handleOAuthAddPhoneState", () => {
  it("fails fast when a Sub2API recovery account reaches add-phone", async () => {
    const page = {
      url: () => "https://auth.openai.com/add-phone",
      title: jest.fn().mockResolvedValue("Add phone"),
      evaluate: jest.fn().mockResolvedValue("查看你的手机"),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        failFastOnPhoneVerification: true,
      } as any,
      logger: {} as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("OAuth 流程进入手机号验证");
  });

  it("cancels an unbound invalid phone and retries on the add-phone page with a new number", async () => {
    const firstLease = {
      activationId: "act-invalid",
      phoneNumber: "17302858383",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn(),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
      blockCurrentActivation: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
      releaseAttempt: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => clickCount <= 1 ? "电话号码是必填项 电话号码无效。" : ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        if (selector === "input[name='code']" && clickCount >= 2) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).not.toHaveBeenCalled();
    expect(broker.getCurrentUsage).toHaveBeenCalledTimes(1);
    expect(broker.blockCurrentActivation).toHaveBeenCalledWith("phone_number_invalid");
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(broker.releaseAttempt).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 判定手机号无效，取消当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-invalid",
        successfulTokenBindings: 0,
      }),
    );
  });

  it("cancels an unbound phone when the code input never appears and retries with a new number", async () => {
    const firstLease = {
      activationId: "act-missing-code-input",
      phoneNumber: "17302858383",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn(),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        if (selector === "input[name='code']" && clickCount >= 2) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 100,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).not.toHaveBeenCalled();
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_code_input_missing");
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 手机号提交后验证码输入框未出现，取消当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-missing-code-input",
        successfulTokenBindings: 0,
        phoneAttempt: 1,
      }),
    );
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 手机号提交后验证码输入框未出现，已保存页面证据",
      expect.objectContaining({
        activationId: "act-missing-code-input",
        phoneAttempt: 1,
      }),
    );
    expect(mockedRecordPageSnapshot).toHaveBeenCalledWith(
      asOAuthPage(page),
      expect.objectContaining({
        label: "oauth-phone-code-input-missing",
        message: "OAuth 手机号提交后验证码输入框未出现",
        meta: expect.objectContaining({
          activationId: "act-missing-code-input",
          phoneAttempt: 1,
        }),
      }),
    );
    expect(mockedSaveScreenshot).toHaveBeenCalledWith(
      asOAuthPage(page),
      "/tmp",
      "13-oauth-phone-code-input-missing-1",
    );
  });

  it("replaces the phone immediately when add-phone says submission was switched to WhatsApp", async () => {
    const firstLease = {
      activationId: "act-submit-switched-whatsapp",
      phoneNumber: "573224980224",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn(),
    };
    const secondLease = {
      activationId: "act-submit-switched-sms",
      phoneNumber: "573001234567",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    let currentPhoneNumber = "";
    let firstPhoneSubmitted = false;
    const getPageText = () => {
      if (stage === "add-phone" && firstPhoneSubmitted && currentPhoneNumber === firstLease.phoneNumber) {
        return "We couldn't send a text message to this phone number, so we switched to WhatsApp. Continue to send a verification code on WhatsApp.";
      }
      if (stage === "phone-verification") {
        return "查看你的手机 输入我们刚刚通过短信发送到 +57 300 1234567 的验证码。 重新发送短信";
      }
      return "添加手机号";
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => {
        stage = "add-phone";
      }),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        if (stage === "add-phone") {
          if (currentPhoneNumber === firstLease.phoneNumber) {
            firstPhoneSubmitted = true;
          }
          if (currentPhoneNumber === secondLease.phoneNumber) {
            stage = "phone-verification";
          }
          return;
        }
        if (stage === "phone-verification") {
          stage = "consent";
        }
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        if (arg && typeof arg === "object" && "fullNumber" in arg) {
          currentPhoneNumber = String((arg as { fullNumber?: string }).fullNumber || "").replace(/^\+/, "");
          return true;
        }
        if (typeof callback === "function") {
          const previousDocument = testGlobals.document;
          const previousWindow = testGlobals.window;
          testGlobals.document = {
            body: {
              innerText: getPageText(),
            },
            querySelectorAll: jest.fn(() => []),
          };
          testGlobals.window = {
            getComputedStyle: jest.fn(() => ({
              display: "block",
              visibility: "visible",
            })),
          };
          try {
            return callback(arg);
          } finally {
            testGlobals.document = previousDocument;
            testGlobals.window = previousWindow;
          }
        }
        return getPageText();
      }),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        if (selector === "input[name='code']" && stage === "phone-verification") {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).not.toHaveBeenCalled();
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("non_sms_delivery_channel");
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 手机验证码发送方式不是短信，取消当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-submit-switched-whatsapp",
        stage: "after-phone-submit",
      }),
    );
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
  });

  it("blocks a phone that OpenAI says has reached the maximum associated accounts even if it has prior bindings", async () => {
    const firstLease = {
      activationId: "act-max-associated",
      phoneNumber: "17067637286",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 2,
      waitForVerificationCode: jest.fn(),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "14722761894",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 2,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
      blockCurrentActivation: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => clickCount <= 1 ? "此电话号码已关联到可关联的最多账户。" : ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        if (selector === "input[name='code']" && clickCount >= 2) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 100,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.blockCurrentActivation).toHaveBeenCalledWith("phone_max_usage_exceeded");
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 判定手机号已达可关联账户上限，取消当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-max-associated",
        successfulTokenBindings: 1,
        phoneAttempt: 1,
      }),
    );
  });

  it("blocks a phone immediately when OpenAI refuses to send a phone code", async () => {
    const firstLease = {
      activationId: "act-send-rejected",
      phoneNumber: "14474505825",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 3,
      waitForVerificationCode: jest.fn(),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 2 }),
      blockCurrentActivation: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
      releaseAttempt: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => clickCount <= 1
        ? "无法向此电话号码发送验证码。请稍后重试或使用其他号码。"
        : ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        if (selector === "input[name='code']" && clickCount >= 2) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(broker.blockCurrentActivation).toHaveBeenCalledWith("phone_code_send_unavailable");
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 判定手机号无法发送验证码，取消当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-send-rejected",
        successfulTokenBindings: 2,
      }),
    );
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
  });

  it("blocks a previously bound phone on verification rate limit and retries with a new number", async () => {
    const firstLease = {
      activationId: "act-rate-limited",
      phoneNumber: "14795894291",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 2,
      waitForVerificationCode: jest.fn(),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
      blockCurrentActivation: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      releaseAttempt: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => clickCount <= 1
        ? "你请求手机验证的次数过多。请稍后再试。"
        : ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        if (selector === "input[name='code']" && clickCount >= 2) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(broker.blockCurrentActivation).toHaveBeenCalledWith("phone_verification_rate_limited");
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
    expect(broker.releaseAttempt).not.toHaveBeenCalled();
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 判定已绑定手机号触发手机验证频率限制，拉黑当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-rate-limited",
        successfulTokenBindings: 1,
        phoneAttempt: 1,
      }),
    );
  });

  it("uses a short page-state window for phone-code readiness in real runs", () => {
    expect(oauthFlowTestExports.resolveOAuthPhoneCodeReadyTimeoutMs(120000)).toBe(15000);
    expect(oauthFlowTestExports.resolveOAuthPhoneCodeReadyTimeoutMs(100)).toBe(100);
  });

  it("cancels the final unbound phone when the add-phone page never opens the code input", async () => {
    const leases = Array.from({ length: 10 }, (_, index) => index + 1).map(index => ({
      activationId: `act-missing-code-final-${index}`,
      phoneNumber: `1334483567${index}`,
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn(),
    }));
    const broker = {
      getActivation: jest.fn()
        .mockImplementation(async () => leases[broker.getActivation.mock.calls.length - 1]),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => undefined),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 100,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("手机号验证码输入框未出现");

    expect(broker.getActivation).toHaveBeenCalledTimes(10);
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledTimes(10);
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenLastCalledWith("phone_code_input_missing");
    expect(page.goto).toHaveBeenCalledTimes(9);
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 手机号提交后验证码输入框未出现，已到最大换号次数",
      expect.objectContaining({
        activationId: "act-missing-code-final-10",
        phoneAttempt: 10,
      }),
    );
    expect(leases[9].waitForVerificationCode).not.toHaveBeenCalled();
    expect(broker.markAsFailed).not.toHaveBeenCalled();
  });

  it("cancels an unbound SMS timeout and retries on the add-phone page with a new number", async () => {
    const firstLease = {
      activationId: "act-timeout",
      phoneNumber: "12566155128",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockRejectedValue(new Error("SMSPool 长时间未收到验证码")),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(true),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "input[name='code']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      waitTimeoutMs: 180000,
      maxResendAttempts: 0,
      keepAttemptOpenOnFailure: true,
    }));
    expect(broker.discardCurrentActivationIfUnused).toHaveBeenCalledWith("sms_code_timeout_unused");
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "短信验证码等待超时，未绑定号码已取消，原地更换新号",
      expect.objectContaining({
        activationId: "act-timeout",
        phoneAttempt: 1,
      }),
    );
  });

  it("cancels a reused SMS timeout and retries on the add-phone page with a new number", async () => {
    const firstLease = {
      activationId: "act-reused-timeout",
      phoneNumber: "19382986580",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 2,
      waitForVerificationCode: jest.fn().mockRejectedValue(new Error("SMSPool 长时间未收到验证码")),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(false),
      discardCurrentActivationForReplacement: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "input[name='code']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      waitTimeoutMs: 240000,
      resendIntervalMs: 60000,
      maxResendAttempts: 4,
      resendImmediately: true,
      suppressImmediateResendAction: true,
      keepAttemptOpenOnFailure: true,
    }));
    expect(broker.discardCurrentActivationIfUnused).toHaveBeenCalledWith("sms_code_timeout_unused");
    expect(broker.discardCurrentActivationForReplacement).toHaveBeenCalledWith("sms_code_timeout_bound");
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "短信验证码等待超时，已绑定历史号码已取消，原地更换新号",
      expect.objectContaining({
        activationId: "act-reused-timeout",
        phoneAttempt: 1,
      }),
    );
  });

  it("arms a reused SMS activation before submitting the phone number", async () => {
    const events: string[] = [];
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    const lease = {
      activationId: "act-reused-early-wait",
      phoneNumber: "19382986580",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 2,
      waitForVerificationCode: jest.fn().mockImplementation(async () => {
        events.push("wait-sms");
        return { code: "123456", source: "sms" };
      }),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue(lease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        events.push("submit");
        if (stage === "add-phone") {
          stage = "phone-verification";
          return;
        }
        if (stage === "phone-verification") {
          stage = "consent";
        }
      }),
      fill: jest.fn(async () => {
        events.push("fill-phone");
      }),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "button[type='submit']"
          || (stage === "add-phone" && selector === "input[name='phone_number']")
          || (stage === "phone-verification" && selector === "input[name='code']")
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(events.indexOf("wait-sms")).toBeGreaterThan(events.indexOf("fill-phone"));
    expect(events.indexOf("wait-sms")).toBeLessThan(events.indexOf("submit"));
    expect(lease.waitForVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      waitTimeoutMs: 240000,
      resendIntervalMs: 60000,
      maxResendAttempts: 4,
      resendImmediately: true,
      suppressImmediateResendAction: true,
    }));
  });

  it("waits to poll a new SMS activation until OpenAI shows the code input", async () => {
    const events: string[] = [];
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    const lease = {
      activationId: "act-new-after-code-ready",
      phoneNumber: "19382986580",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockImplementation(async () => {
        events.push("wait-sms");
        return { code: "123456", source: "sms" };
      }),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue(lease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        events.push("submit");
        if (stage === "add-phone") {
          stage = "phone-verification";
          return;
        }
        if (stage === "phone-verification") {
          stage = "consent";
        }
      }),
      fill: jest.fn(async () => {
        events.push("fill-phone");
      }),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "button[type='submit']"
          || (stage === "add-phone" && selector === "input[name='phone_number']")
          || (stage === "phone-verification" && selector === "input[name='code']")
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(events.indexOf("wait-sms")).toBeGreaterThan(events.indexOf("submit"));
    expect(lease.waitForVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      waitTimeoutMs: 180000,
      maxResendAttempts: 0,
      resendImmediately: false,
      suppressImmediateResendAction: false,
    }));
  });

  it("keeps the current phone page when SMSPool resend is cooling down after phone submit", async () => {
    const firstLease = {
      activationId: "act-cooldown",
      phoneNumber: "19382986580",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 2,
      waitForVerificationCode: jest.fn()
        .mockRejectedValueOnce(new SmsResendCooldownError(
          "This phonenumber is not available at the moment, please try again later in 1137 seconds!",
          1137,
        ))
        .mockResolvedValueOnce({
          code: "123456",
          source: "sms",
        }),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue(firstLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      deferCurrentActivationUntil: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(false),
      discardCurrentActivationForReplacement: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        if (stage === "add-phone") {
          stage = "phone-verification";
          return;
        }
        if (stage === "phone-verification") {
          stage = "consent";
        }
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "input[name='code']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).toHaveBeenCalledTimes(2);
    expect(firstLease.waitForVerificationCode).toHaveBeenNthCalledWith(2, expect.objectContaining({
      resendImmediately: false,
      maxResendAttempts: 0,
      waitTimeoutMs: 240000,
    }));
    expect(broker.deferCurrentActivationUntil).not.toHaveBeenCalled();
    expect(broker.discardCurrentActivationIfUnused).not.toHaveBeenCalled();
    expect(broker.discardCurrentActivationForReplacement).not.toHaveBeenCalled();
    expect(page.goto).not.toHaveBeenCalled();
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "SMSPool 当前号码 resend 冷却中，保留当前验证码页继续等待当前号码短信",
      expect.objectContaining({
        activationId: "act-cooldown",
        retryAfterSeconds: 1137,
      }),
    );
  });

  it("does not log another replacement after the final SMS timeout attempt", async () => {
    const leases = Array.from({ length: 10 }, (_, index) => index + 1).map(index => ({
      activationId: `act-timeout-${index}`,
      phoneNumber: `1334483567${index}`,
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockRejectedValue(new Error("SMSPool 长时间未收到验证码")),
    }));
    const broker = {
      getActivation: jest.fn()
        .mockImplementation(async () => leases[broker.getActivation.mock.calls.length - 1]),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(true),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => undefined),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "input[name='code']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("SMSPool 长时间未收到验证码");

    expect(broker.getActivation).toHaveBeenCalledTimes(10);
    expect(broker.discardCurrentActivationIfUnused).toHaveBeenCalledTimes(10);
    expect(page.goto).toHaveBeenCalledTimes(9);
    expect(logger.warn).toHaveBeenCalledWith(
      "短信验证码等待超时，未绑定号码已取消，但已到最大换号次数",
      expect.objectContaining({
        activationId: "act-timeout-10",
        phoneAttempt: 10,
      }),
    );
    expect(logger.warn).not.toHaveBeenCalledWith(
      "短信验证码等待超时，未绑定号码已取消，原地更换新号",
      expect.objectContaining({
        activationId: "act-timeout-10",
      }),
    );
  });

  it("archives the current SMS order and changes number after repeated invalid phone OTP codes", async () => {
    const firstLease = {
      activationId: "act-invalid-code",
      phoneNumber: "19382986580",
      isNewActivation: false,
      requestedAnotherSms: true,
      round: 2,
      waitForVerificationCode: jest.fn()
        .mockResolvedValueOnce({ code: "111111", source: "sms" })
        .mockResolvedValueOnce({ code: "222222", source: "sms" }),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "333333",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationForReplacement: jest.fn().mockResolvedValue(undefined),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    let codeSubmissions = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => {
        stage = "add-phone";
      }),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        if (stage === "add-phone") {
          stage = "phone-verification";
          return;
        }
        if (stage === "phone-verification") {
          codeSubmissions += 1;
          if (codeSubmissions >= 3) {
            stage = "consent";
          }
        }
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => codeSubmissions > 0 && codeSubmissions <= 2 ? "验证码无效" : ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "button[type='submit']"
          || (stage === "add-phone" && selector === "input[name='phone_number']")
          || (stage === "phone-verification" && selector === "input[name='code']")
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).toHaveBeenCalledTimes(2);
    expect(broker.discardCurrentActivationForReplacement).toHaveBeenCalledWith("sms_code_repeated_invalid");
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 手机验证码连续无效，归档当前 SMS 订单并原地更换新号",
      expect.objectContaining({
        activationId: "act-invalid-code",
        attempt: 2,
      }),
    );
  });

  it("blocks the current number and retries when OpenAI says the phone was used recently after code submission", async () => {
    const firstLease = {
      activationId: "act-recently-used",
      phoneNumber: "573181013920",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "162655",
        source: "sms",
      }),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "573206158910",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "333333",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      getCurrentUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
      blockCurrentActivation: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      completeCurrentActivation: jest.fn().mockResolvedValue("archived"),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let stage: "add-phone" | "phone-verification" | "consent" = "add-phone";
    let codeSubmissions = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => stage === "consent"
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : `https://auth.openai.com/${stage}`),
      goto: jest.fn(async () => {
        stage = "add-phone";
      }),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        if (stage === "add-phone") {
          stage = "phone-verification";
          return;
        }
        if (stage === "phone-verification") {
          codeSubmissions += 1;
          if (codeSubmissions >= 2) {
            stage = "consent";
          }
        }
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => {
        if (stage === "phone-verification" && codeSubmissions === 1) {
          return "此电话号码近期已被使用。请稍后再试。";
        }
        return "";
      }),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "button[type='submit']"
          || (stage === "add-phone" && selector === "input[name='phone_number']")
          || (stage === "phone-verification" && selector === "input[name='code']")
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({ action: "continue", stepIndex: 1 });

    expect(firstLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.blockCurrentActivation).toHaveBeenCalledWith("phone_number_unavailable");
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
    expect(broker.completeCurrentActivation).not.toHaveBeenCalled();
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(secondLease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.markAsSucceed).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "OAuth 判定手机号已被使用，取消当前号码并更换新号",
      expect.objectContaining({
        activationId: "act-recently-used",
        successfulTokenBindings: 0,
        phoneAttempt: 1,
        message: expect.stringContaining("此电话号码近期已被使用"),
      }),
    );
  });

  it("waits for SMS timeout cancellation to finish before reloading and buying a new number", async () => {
    let resolveCancel!: (value: boolean) => void;
    const cancelPromise = new Promise<boolean>((resolve) => {
      resolveCancel = resolve;
    });
    const firstLease = {
      activationId: "act-timeout",
      phoneNumber: "12566155128",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockRejectedValue(new Error("SMSPool 长时间未收到验证码")),
    };
    const secondLease = {
      activationId: "act-ok",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn()
        .mockResolvedValueOnce(firstLease)
        .mockResolvedValueOnce(secondLease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn(() => cancelPromise),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => clickCount >= 3
        ? "https://auth.openai.com/sign-in-with-chatgpt/codex/consent"
        : "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "input[name='code']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    const runPromise = oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    });
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(broker.discardCurrentActivationIfUnused).toHaveBeenCalledWith("sms_code_timeout_unused");
    expect(page.goto).not.toHaveBeenCalled();
    expect(broker.getActivation).toHaveBeenCalledTimes(1);

    resolveCancel(true);
    await expect(runPromise).resolves.toEqual({ action: "continue", stepIndex: 1 });
    expect(page.goto).toHaveBeenCalledWith("https://auth.openai.com/add-phone", expect.any(Object));
    expect(broker.getActivation).toHaveBeenCalledTimes(2);
  });

  it("archives the current SMS order when a received phone code fails later in the OAuth flow", async () => {
    const lease = {
      activationId: "act-code-received",
      phoneNumber: "13344835678",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn().mockResolvedValue({
        code: "123456",
        source: "sms",
      }),
    };
    const broker = {
      getActivation: jest.fn().mockResolvedValue(lease),
      recordAttempt: jest.fn().mockResolvedValue(undefined),
      completeCurrentActivation: jest.fn().mockResolvedValue("The order has been successfully archived."),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      markAsSucceed: jest.fn().mockResolvedValue(undefined),
    };
    const logger = {
      entries: [],
      action: jest.fn(),
      warn: jest.fn(),
      mail: jest.fn(),
      info: jest.fn(),
      step: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
    };
    let clickCount = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/add-phone"),
      goto: jest.fn(async () => undefined),
      waitForLoadState: jest.fn(async () => undefined),
      click: jest.fn(async () => {
        clickCount += 1;
      }),
      fill: jest.fn(async () => undefined),
      selectOption: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => ""),
      $: jest.fn(async (selector: string) => {
        if (
          selector === "input[name='phone_number']"
          || selector === "input[name='code']"
          || selector === "button[type='submit']"
        ) {
          return {
            boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      }),
    };

    await expect(oauthFlowTestExports.handleOAuthAddPhoneState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {
        email: "user@example.com",
        password: "pass",
        firstName: "A",
        lastName: "B",
        name: "A B",
        birthdate: "1990-01-01",
        age: "32",
        runId: "run-1",
        smsActivationBroker: broker as any,
      } as any,
      logger: logger as any,
      callbackState: { callbackUrl: "" },
      stepIndex: 0,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).rejects.toThrow("OAuth 手机验证码提交未通过");

    expect(lease.waitForVerificationCode).toHaveBeenCalledTimes(1);
    expect(broker.completeCurrentActivation).toHaveBeenCalledTimes(1);
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "短信验证码已收到但后续流程失败，当前 SMS 订单已单独归档",
      expect.objectContaining({
        activationId: "act-code-received",
        result: "The order has been successfully archived.",
      }),
    );
    expect(clickCount).toBeGreaterThan(0);
  });
});

describe("resolveOAuthPhoneInput", () => {
  it("splits SMSPool US numbers into country and local number", () => {
    expect(resolveOAuthPhoneInput("+14197237021")).toEqual({
      countryCode: "US",
      fullNumber: "+14197237021",
      localNumber: "4197237021",
    });
  });

  it("keeps ambiguous numbers as a full international number", () => {
    expect(resolveOAuthPhoneInput("+4197237021")).toEqual({
      countryCode: "",
      fullNumber: "+4197237021",
      localNumber: "4197237021",
    });
  });

  it("splits Argentina numbers into country and local number", () => {
    expect(resolveOAuthPhoneInput("+5491123456789")).toEqual({
      countryCode: "AR",
      fullNumber: "+5491123456789",
      localNumber: "91123456789",
    });
  });

  it("uses provider country metadata before the fallback prefix table", () => {
    expect(resolveOAuthPhoneInput("+5491123456789", {
      countryIso: "AR",
      countryDialCode: "54",
    })).toEqual({
      countryCode: "AR",
      fullNumber: "+5491123456789",
      localNumber: "91123456789",
    });
  });
});

describe("submitPrimaryAction", () => {
  it("falls back to a visible form button when submit-specific selectors are absent", async () => {
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (selector !== "form button") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      click: jest.fn(async () => undefined),
    };

    await submitPrimaryAction(asOAuthPage(page), 500);

    expect(page.click).toHaveBeenCalledWith("form button");
  });

  it("waits for a visible submit button to become enabled before clicking", async () => {
    let checks = 0;
    const page = {
      __flowDelayMs: 1,
      $: jest.fn(async (selector: string) => {
        if (selector !== "button[type='submit']") {
          return null;
        }
        checks += 1;
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          isEnabled: async () => checks >= 3,
          dispose: async () => undefined,
        };
      }),
      click: jest.fn(async () => undefined),
    };

    await submitPrimaryAction(asOAuthPage(page), 500);

    expect(checks).toBeGreaterThanOrEqual(3);
    expect(page.click).toHaveBeenCalledWith("button[type='submit']");
  });
});

describe("handleOAuthConsentState", () => {
  it("waits for the callback after submitting consent without retrying the consent button", async () => {
    const callbackUrl = "http://localhost:1455/auth/callback?code=test-code&state=test-state";
    let currentUrl = "https://auth.openai.com/sign-in-with-chatgpt/codex/consent";
    let hasSubmitButton = true;
    let urlReadsAfterClick = 0;
    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => {
        if (!hasSubmitButton) {
          urlReadsAfterClick += 1;
          if (urlReadsAfterClick >= 3) {
            currentUrl = callbackUrl;
          }
        }
        return currentUrl;
      }),
      evaluate: jest.fn(async () => currentUrl),
      $: jest.fn(async (selector: string) => {
        if (!hasSubmitButton || selector !== "button[type='submit']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          isEnabled: async () => true,
          dispose: async () => undefined,
        };
      }),
      click: jest.fn(async () => {
        hasSubmitButton = false;
      }),
    };
    const callbackState = {
      callbackUrl: "",
    };

    await expect(oauthFlowTestExports.handleOAuthConsentState({
      oauthPage: asOAuthPage(page),
      oauthTimeoutMs: 1000,
      artifactsDir: "/tmp",
      context: {} as any,
      logger: logger as any,
      callbackState,
      stepIndex: 4,
      runtimeBudget: { passwordOtpSwitchAttempts: 0 },
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    })).resolves.toEqual({
      action: "break",
      stepIndex: 5,
    });

    expect(callbackState.callbackUrl).toBe(callbackUrl);
    expect(page.click).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      "OAuth 授权确认已提交，等待 callback",
      expect.objectContaining({
        stepIndex: 5,
      }),
    );
  });
});

describe("about-you checkbox handling", () => {
  it("refills name before about-you submit when the page clears controlled inputs", async () => {
    const previousDocument = testGlobals.document;
    let nameValue = "";
    let ageValue = "38";
    let hiddenBirthday = "1988-05-06";
    const clicks: string[] = [];
    const logger = {
      action: jest.fn(),
      warn: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      click: jest.fn(async (selector: string) => {
        clicks.push(selector);
      }),
      keyboard: {
        press: jest.fn(async () => undefined),
      },
      $: jest.fn(async (selector: string) => {
        if (!["input[name='name']", "input[name='age']", "button[type='submit']"].includes(selector)) {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      focus: jest.fn(async () => undefined),
      type: jest.fn(async (selector: string, text: string) => {
        if (selector === "input[name='name']") {
          nameValue = text;
        }
      }),
      $eval: jest.fn(async (_selector: string, callback: (element: HTMLInputElement) => unknown) => {
        const source = String(callback);
        if (source.includes("document.activeElement")) {
          return true;
        }
        return "";
      }),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, arg?: unknown) => {
        testGlobals.document = {
          querySelector: (selector: string) => {
            if (selector === "input[name='name']") {
              return { value: nameValue };
            }
            if (selector === "input[name='age']") {
              return { value: ageValue };
            }
            if (selector === "input[name='birthday']") {
              return { value: hiddenBirthday };
            }
            return null;
          },
          querySelectorAll: (selector: string) => selector === "label" ? [] : [],
          getElementById: jest.fn(() => null),
        };
        try {
          return callback(arg);
        } finally {
          testGlobals.document = previousDocument;
        }
      }),
    };

    try {
      mockedTypeLikeHuman.mockClear();
      await expect(
        oauthFlowTestExports.submitAboutYouForm(
          asOAuthPage(page),
          {
            email: "test@example.com",
            password: "secret",
            firstName: "Emanuel",
            lastName: "Lebsack",
            name: "Emanuel Lebsack",
            age: "38",
            birthdate: "1988-05-06",
          },
          1000,
          logger as never,
        ),
      ).resolves.toBeUndefined();
    } finally {
      testGlobals.document = previousDocument;
      nameValue = "";
      ageValue = "";
      hiddenBirthday = "";
    }

    expect(mockedTypeLikeHuman).toHaveBeenCalledWith(
      page,
      "input[name='name']",
      "Emanuel Lebsack",
      1000,
      expect.objectContaining({ postTypeDelayMs: expect.any(Number) }),
    );
    expect(clicks).toEqual(["button[type='submit']"]);
    expect(logger.warn).toHaveBeenCalledWith("AboutYou 姓名提交前丢失，重新填写", expect.objectContaining({
      currentName: "",
      targetName: "Emanuel Lebsack",
    }));
  });

  it("checks the agree-all checkbox before about-you submit", async () => {
    const page = {
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='name']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 10, height: 10 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
      evaluate: jest.fn(async (callback: (...args: unknown[]) => unknown, patterns: string[]) => {
        const checkbox = {
          checked: false,
          disabled: false,
          click() {
            this.checked = true;
          },
          dispatchEvent: jest.fn(),
        };
        const label = {
          textContent: "我同意以下所有各项",
          querySelector: jest.fn(() => checkbox),
          getAttribute: jest.fn(() => null),
        };
        const previousDocument = testGlobals.document;
        const previousWindow = testGlobals.window;
        testGlobals.document = {
          querySelectorAll: jest.fn((selector: string) => selector === "label" ? [label] : []),
          getElementById: jest.fn(() => null),
        };
        testGlobals.window = {
          getComputedStyle: jest.fn(() => ({ display: "block", visibility: "visible" })),
        };
        (checkbox as unknown as { getBoundingClientRect: () => { width: number; height: number } }).getBoundingClientRect = () => ({
          width: 10,
          height: 10,
        });

        try {
          return callback(patterns);
        } finally {
          testGlobals.document = previousDocument;
          testGlobals.window = previousWindow;
        }
      }),
    };
    const logger = {
      action: jest.fn(),
    };

    await expect(
      oauthFlowTestExports.acceptAboutYouRequiredCheckboxes(asOAuthPage(page), logger as never),
    ).resolves.toBe(1);

    expect(logger.action).toHaveBeenCalledWith("AboutYou 已勾选必选复选框", {
      url: "https://auth.openai.com/about-you",
      checked: 1,
    });
  });
});

describe("waitForAboutYouCompletion", () => {
  it("fails immediately on the AboutYou Route Error page", async () => {
    const page = buildPage("https://auth.openai.com/about-you", [], {
      evaluateResult: "Oops, an error occurred! Route Error (400 Invalid content type: text/html; charset=UTF-8)",
    });

    await expect(
      oauthFlowTestExports.waitForAboutYouNameInputOrCompletion(asOAuthPage(page), 1000),
    ).rejects.toThrow("OpenAI 页面异常");
  });

  it("waits for the name input while still on about-you", async () => {
    const page = buildPage("https://auth.openai.com/about-you", ["input[name='name']"]);

    await expect(
      oauthFlowTestExports.waitForAboutYouNameInputOrCompletion(asOAuthPage(page), 1000),
    ).resolves.toEqual({
      status: "input",
      selector: "input[name='name']",
    });
  });

  it("does not treat ordinary help text containing error and try again as an error shell", async () => {
    const page = {
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      title: jest.fn(async () => "Tell us about you - OpenAI"),
      evaluate: jest.fn(async (fn: unknown) => String(fn).includes("document.body?.innerText")
        ? "If you see a validation error, correct the field and try again."
        : null),
      $: jest.fn(async (selector: string) => {
        if (selector !== "input[name='name']") {
          return null;
        }
        return {
          boundingBox: async () => ({ x: 0, y: 0, width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      }),
    };

    await expect(
      oauthFlowTestExports.waitForAboutYouNameInputOrCompletion(asOAuthPage(page), 1000),
    ).resolves.toEqual({
      status: "input",
      selector: "input[name='name']",
    });
  });

  it("does not fail when about-you has already landed on the ChatGPT app", async () => {
    let urlCalls = 0;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => {
        urlCalls += 1;
        return urlCalls === 1
          ? "https://auth.openai.com/about-you"
          : "https://chatgpt.com/";
      }),
      $: jest.fn(async () => null),
      on: jest.fn(),
      off: jest.fn(),
    };
    const logger = {
      info: jest.fn(),
    };

    await expect(completeAboutYou({
      page: asOAuthPage(page),
      context: {
        email: "test@example.com",
        password: "secret",
        firstName: "Heather",
        lastName: "Murray",
        name: "Heather Murray",
        age: "24",
        birthdate: "2002-01-16",
      },
      artifactsDir: "/tmp",
      timeoutMs: 1000,
      logger: logger as never,
    })).resolves.toEqual(expect.objectContaining({
      success: true,
      skipped: true,
      reason: "about-you-already-completed",
      currentUrl: "https://chatgpt.com/",
      pageType: "chatgpt",
    }));

    expect(logger.info).toHaveBeenCalledWith("AboutYou 已完成，跳过资料填写", {
      url: "https://chatgpt.com/",
      pageType: "chatgpt",
    });
    expect(page.on).not.toHaveBeenCalled();
  });

  it("skips AboutYou immediately when phone signup already completed on ChatGPT", async () => {
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://chatgpt.com/"),
      $: jest.fn(async () => null),
      on: jest.fn(),
      off: jest.fn(),
    };
    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
    };

    await expect(completeAboutYou({
      page: asOAuthPage(page),
      context: {
        email: "test@example.com",
        password: "secret",
        firstName: "Heather",
        lastName: "Murray",
        name: "Heather Murray",
        age: "24",
        birthdate: "2002-01-16",
      },
      artifactsDir: "/tmp",
      timeoutMs: 90000,
      logger: logger as never,
    })).resolves.toEqual({
      success: true,
      skipped: true,
      reason: "about-you-already-completed",
      currentUrl: "https://chatgpt.com/",
      continueUrl: "https://chatgpt.com/",
      pageType: "chatgpt",
    });

    expect(page.$).not.toHaveBeenCalled();
    expect(page.on).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith("AboutYou 已完成，跳过资料填写", {
      url: "https://chatgpt.com/",
      pageType: "chatgpt",
    });
  });

  it("clicks the about-you ready-page continuation and retries when the first click stalls", async () => {
    let currentUrl = "https://auth.openai.com/about-you";
    let clickCount = 0;
    const completionTarget = {
      x: 796,
      y: 512,
      width: 318,
      height: 44,
      text: "继续",
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => currentUrl),
      evaluate: jest.fn(async (_callback: unknown, payload?: { completionTexts?: string[] }) => (
        payload?.completionTexts ? completionTarget : ""
      )),
      $: jest.fn(async () => null),
      mouse: {
        click: jest.fn(async () => {
          clickCount += 1;
          if (clickCount >= 2) {
            currentUrl = "https://chatgpt.com/";
          }
        }),
      },
      on: jest.fn(),
      off: jest.fn(),
    };
    const logger = {
      action: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
    };

    await expect(completeAboutYou({
      page: asOAuthPage(page),
      context: {
        email: "test@example.com",
        password: "secret",
        firstName: "Heather",
        lastName: "Murray",
        name: "Heather Murray",
        age: "24",
        birthdate: "2002-01-16",
      },
      artifactsDir: "/tmp",
      timeoutMs: 40,
      logger: logger as never,
    })).resolves.toEqual(expect.objectContaining({
      success: true,
      skipped: true,
      reason: "about-you-completion-confirmed",
      currentUrl: "https://chatgpt.com/",
      pageType: "chatgpt",
      continuationClicked: true,
    }));

    expect(page.mouse.click).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(
      "AboutYou 完成页点击继续后仍未跳转，准备重试",
      expect.objectContaining({ attempt: 1, clicked: true }),
    );
    expect(logger.info).toHaveBeenCalledWith("AboutYou 完成页已处理，继续后续 OAuth", {
      url: "https://chatgpt.com/",
      continuationClicked: true,
    });
    expect(page.on).not.toHaveBeenCalled();
  });

  it("continues OAuth when about-you create_account reports the email already exists", async () => {
    let now = 0;
    const dateNow = jest.spyOn(Date, "now").mockImplementation(() => {
      now += 100;
      return now;
    });
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      evaluate: jest.fn(async () => true),
    };
    const logger = {
      warn: jest.fn(),
    };

    await expect(oauthFlowTestExports.waitForAboutYouCompletion(
      asOAuthPage(page),
      {
        status: 400,
        continueUrl: "",
        responsePageType: "",
        error: JSON.stringify({
          error: {
            message: "An account already exists for this email address.",
            code: "user_already_exists",
          },
        }),
      },
      1000,
      logger as never,
    )).resolves.toEqual(expect.objectContaining({
      success: true,
      existingAccount: true,
      pageType: "existing_account",
    }));

    expect(logger.warn).toHaveBeenCalledWith("AboutYou 返回邮箱已存在，按已有账号继续 OAuth", expect.objectContaining({
      createStatus: 400,
    }));
    dateNow.mockRestore();
  });

  it("continues OAuth when the about-you page renders user_already_exists", async () => {
    let now = 0;
    const dateNow = jest.spyOn(Date, "now").mockImplementation(() => {
      now += 100;
      return now;
    });
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/about-you"),
      evaluate: jest.fn(async () => "糟糕，出错了！ 验证过程中出错 (user_already_exists)。请重试。"),
    };
    const logger = {
      warn: jest.fn(),
    };

    await expect(oauthFlowTestExports.waitForAboutYouCompletion(
      asOAuthPage(page),
      {
        status: 0,
        continueUrl: "",
        responsePageType: "",
        error: "",
      },
      1000,
      logger as never,
    )).resolves.toEqual(expect.objectContaining({
      success: true,
      existingAccount: true,
      pageType: "existing_account",
    }));

    expect(logger.warn).toHaveBeenCalledWith("AboutYou 页面提示邮箱已存在，按已有账号继续 OAuth", expect.objectContaining({
      url: "https://auth.openai.com/about-you",
    }));
    dateNow.mockRestore();
  });
});

describe("captureOAuthCallbackAfterActionError", () => {
  it("commits the mailbox binding only once after an irreversible OAuth step", () => {
    const context = {
      email: "binding@example.com",
      mailboxBindingCommitted: false,
    } as any;
    const logger = {
      warn: jest.fn(),
    };

    oauthFlowTestExports.commitOAuthMailboxBinding(context, logger as never, "oauth_email_otp_submitted");
    oauthFlowTestExports.commitOAuthMailboxBinding(context, logger as never, "oauth_callback");

    expect(context.mailboxBindingCommitted).toBe(true);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("treats a consent click error as success once the page has already reached the callback url", async () => {
    const state = {
      callbackUrl: "",
    };
    const callbackUrl = "http://localhost:1455/auth/callback?code=test-code&state=test-state";
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => callbackUrl),
      evaluate: jest.fn(async () => callbackUrl),
    };

    await expect(
      captureOAuthCallbackAfterActionError(asOAuthPage(page), state, 500),
    ).resolves.toBe(true);

    expect(state.callbackUrl).toBe(callbackUrl);
  });
});
