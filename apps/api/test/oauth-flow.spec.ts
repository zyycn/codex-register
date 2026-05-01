jest.mock("../src/automation/browser.utils", () => ({
  isCloudflareChallengePage: jest.fn(async (page: { evaluate: (fn: () => boolean) => Promise<unknown> }) => {
    try {
      return Boolean(await page.evaluate(() => true));
    } catch (error) {
      return false;
    }
  }),
  recordPageSnapshot: jest.fn(async () => undefined),
  resolveFlowDelayMs: jest.fn(() => 1),
  runGuardedPageAction: jest.fn(async (_page: unknown, _timeoutMs: number, execute: () => Promise<void>) => execute()),
  saveScreenshot: jest.fn(async () => undefined),
  typeLikeHuman: jest.fn(async () => undefined),
  waitForCloudflareClear: jest.fn(async () => false),
  waitForPageSettled: jest.fn(async () => undefined),
}));

import {
  captureOAuthCallbackAfterActionError,
  detectOAuthPageState,
  generateOAuthStart,
  setHiddenBirthdayInput,
  submitPrimaryAction,
  submitHiddenBirthdayInput,
  waitForOAuthEmailSubmissionTransition,
  waitForOAuthPasswordOtpSwitchReady,
  waitForOAuthOtpSubmissionTransition,
  waitForOAuthPhoneCodeReady,
} from "../src/automation/oauth-flow";
import { resolveFlowDelayMs } from "../src/automation/browser.utils";

const asOAuthPage = <T extends object>(page: T) => {
  return page as Parameters<typeof detectOAuthPageState>[0];
};

const mockedResolveFlowDelayMs = jest.mocked(resolveFlowDelayMs);

const testGlobals = globalThis as Record<string, unknown>;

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

describe("detectOAuthPageState", () => {
  beforeEach(() => {
    mockedResolveFlowDelayMs.mockReturnValue(1);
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
});

describe("generateOAuthStart", () => {
  it("matches the current OpenAI OAuth query shape", () => {
    const oauthStart = generateOAuthStart({
      issuer: "https://auth.openai.com",
      clientId: "app_EMoamEEZ73f0CkXaXp7hrann",
      redirectUri: "http://localhost:1455/auth/callback",
      scope: "openid profile email offline_access",
      consentPathFragment: "/sign-in-with-chatgpt/codex/consent",
    });

    const url = new URL(oauthStart.authUrl);

    expect(`${url.origin}${url.pathname}`).toBe("https://auth.openai.com/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("app_EMoamEEZ73f0CkXaXp7hrann");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:1455/auth/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid profile email offline_access");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("codex_cli_simplified_flow")).toBe("true");
    expect(url.searchParams.get("id_token_add_organizations")).toBe("true");
    expect(url.searchParams.get("state")).toMatch(/^[a-f0-9]{64}$/);
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]+$/);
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

describe("waitForOAuthOtpSubmissionTransition", () => {
  it("waits for the OTP page to transition into consent before returning", async () => {
    const page = buildOtpTransitionPage();

    await expect(
      waitForOAuthOtpSubmissionTransition(asOAuthPage(page), "/sign-in-with-chatgpt/codex/consent", 500),
    ).resolves.toBeUndefined();
  });
});

describe("waitForOAuthEmailSubmissionTransition", () => {
  it("recognizes when the email step has advanced into the password page", async () => {
    const page = buildEmailSubmissionTransitionPage();

    await expect(
      waitForOAuthEmailSubmissionTransition(asOAuthPage(page), "/sign-in-with-chatgpt/codex/consent", 1200),
    ).resolves.toBe("password");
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

  it("skips the click when the page has already advanced into email_otp", async () => {
    const page = buildPasswordOtpSwitchReadyPage({ codeVisible: true });

    await expect(
      waitForOAuthPasswordOtpSwitchReady(asOAuthPage(page), 1200),
    ).resolves.toBe("email_otp");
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
});

describe("captureOAuthCallbackAfterActionError", () => {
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
