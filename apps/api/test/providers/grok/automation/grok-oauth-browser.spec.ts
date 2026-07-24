jest.mock("../../../../src/registration/automation/browser.utils", () => ({
  resolveFlowDelayMs: jest.fn(() => 1),
  typeLikeHuman: jest.fn(async () => undefined),
}));

import {
  authorizeGrokPkceInBrowser,
} from "../../../../src/providers/grok/automation/pkce-authorization.flow";
import { typeLikeHuman } from "../../../../src/registration/automation/browser.utils";

const mockedTypeLikeHuman = jest.mocked(typeLikeHuman);

type Snapshot = {
  manualAuthorizationCode: string;
  invalidAction: boolean;
  cookieBannerVisible: boolean;
  consentVisible: boolean;
  accountRedirectVisible: boolean;
  emailEntryVisible: boolean;
  emailInputVisible: boolean;
  emailHasValue: boolean;
  passwordInputVisible: boolean;
  passwordHasValue: boolean;
  turnstilePresent: boolean;
  turnstileTokenLength: number;
  turnstileVerifying: boolean;
  turnstileFailed: boolean;
  credentialError: boolean;
  blocked: boolean;
};

type PageStep = {
  snapshot: Snapshot;
  buttons?: string[];
  url?: string;
};

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    manualAuthorizationCode: "",
    invalidAction: false,
    cookieBannerVisible: false,
    consentVisible: false,
    accountRedirectVisible: false,
    emailEntryVisible: false,
    emailInputVisible: false,
    emailHasValue: false,
    passwordInputVisible: false,
    passwordHasValue: false,
    turnstilePresent: false,
    turnstileTokenLength: 0,
    turnstileVerifying: false,
    turnstileFailed: false,
    credentialError: false,
    blocked: false,
    ...overrides,
  };
}

function buildPage(steps: PageStep[]) {
  const sequence = steps.length > 0 ? steps : [{ snapshot: snapshot() }];
  let current = sequence[0];
  let evaluateIndex = 0;
  const clickedLabels: string[] = [];
  const turnstileClicks: Array<{ x: number; y: number }> = [];
  const page = {
    __flowDelayMs: 1,
    goto: jest.fn(async () => undefined),
    url: jest.fn(() => current.url || "https://accounts.x.ai/sign-in"),
    evaluate: jest.fn(async (fn: unknown) => {
      if (String(fn).includes("rect.width >= 250")) {
        return current.snapshot.turnstilePresent
          ? { x: 228, y: 486 }
          : null;
      }
      current = sequence[Math.min(evaluateIndex, sequence.length - 1)];
      evaluateIndex += 1;
      return current.snapshot;
    }),
    getByRole: jest.fn((_role: "button" | "link", options: { name: string }) => {
      const locator = {
        first: () => locator,
        isVisible: jest.fn(async () => Boolean(current.buttons?.includes(String(options.name)))),
        click: jest.fn(async () => {
          clickedLabels.push(String(options.name));
        }),
      };
      return locator;
    }),
    mouse: {
      click: jest.fn(async (x: number, y: number) => {
        turnstileClicks.push({ x, y });
      }),
    },
  };
  return {
    page,
    clickedLabels,
    turnstileClicks,
  };
}

function buildLogger() {
  return {
    action: jest.fn(),
    success: jest.fn(),
    wait: jest.fn(),
    warn: jest.fn(),
  };
}

function baseOptions(page: object, logger: ReturnType<typeof buildLogger>) {
  let now = 0;
  return {
    options: {
      page: page as any,
      authorizationUrl: "https://auth.x.ai/oauth2/authorize?client_id=test&state=expected-state",
      redirectUri: "http://127.0.0.1:56121/callback",
      expectedState: "expected-state",
      email: "person@example.com",
      password: "Password-Secret!",
      timeoutMs: 1000,
      logger: logger as any,
      now: () => now,
      sleep: async (delayMs: number) => {
        now += delayMs;
      },
    },
  };
}

describe("Grok OAuth browser approval", () => {
  beforeEach(() => {
    mockedTypeLikeHuman.mockClear();
  });

  it("dismisses only the cookie banner before real-clicking exact OAuth consent", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({
          cookieBannerVisible: true,
          consentVisible: true,
        }),
        buttons: ["全部允许", "允许"],
      },
      {
        snapshot: snapshot({ consentVisible: true }),
        buttons: ["允许"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await authorizeGrokPkceInBrowser(baseOptions(page, logger).options);

    expect(clickedLabels).toEqual(["全部允许", "允许"]);
    expect(logger.action).toHaveBeenCalledWith("关闭 Grok Cookie 提示");
    expect(logger.action).toHaveBeenCalledWith("确认 Grok OAuth 授权");
    expect(logger.success).toHaveBeenCalledWith("Grok PKCE 浏览器授权回调已获取");
  });

  it("matches the current xAI accept-all-cookie label exactly", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({ cookieBannerVisible: true }),
        buttons: ["接受所有 Cookie"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await authorizeGrokPkceInBrowser(baseOptions(page, logger).options);

    expect(clickedLabels).toEqual(["接受所有 Cookie"]);
  });

  it("accepts the bare authorization code shown on the xAI consent page", async () => {
    const authorizationCode = "a".repeat(86);
    const { page } = buildPage([
      {
        snapshot: snapshot({ manualAuthorizationCode: authorizationCode }),
        url: "https://accounts.x.ai/oauth2/consent?state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await expect(authorizeGrokPkceInBrowser(baseOptions(page, logger).options)).resolves.toMatchObject({
      code: authorizationCode,
      state: "expected-state",
    });
    expect(logger.success).toHaveBeenCalledWith("Grok PKCE 浏览器授权码已获取");
  });

  it("continues when xAI account redirect aborts the initial authorization navigation", async () => {
    const { page } = buildPage([
      {
        snapshot: snapshot(),
        url: "https://accounts.x.ai/account",
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    page.goto.mockRejectedValueOnce(new Error("net::ERR_ABORTED"));
    const logger = buildLogger();

    await expect(authorizeGrokPkceInBrowser(baseOptions(page, logger).options)).resolves.toMatchObject({
      code: "auth-code",
      state: "expected-state",
    });
    expect(logger.warn).toHaveBeenCalledWith(
      "Grok PKCE 授权导航被账号重定向接管，继续等待页面稳定",
    );
  });

  it("fills email and password while waiting for Turnstile before PKCE consent", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({ emailEntryVisible: true }),
        buttons: ["Login with email"],
      },
      {
        snapshot: snapshot({ emailInputVisible: true }),
        buttons: ["次へ"],
      },
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          turnstilePresent: true,
          turnstileTokenLength: 0,
          turnstileVerifying: true,
        }),
      },
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileTokenLength: 100,
        }),
        buttons: ["Login"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await authorizeGrokPkceInBrowser(baseOptions(page, logger).options);

    expect(mockedTypeLikeHuman).toHaveBeenCalledTimes(2);
    expect(mockedTypeLikeHuman).toHaveBeenNthCalledWith(
      1,
      page,
      expect.arrayContaining(["input[type='email']"]),
      "person@example.com",
      expect.any(Number),
      expect.any(Object),
    );
    expect(mockedTypeLikeHuman).toHaveBeenNthCalledWith(
      2,
      page,
      expect.arrayContaining(["input[type='password']"]),
      "Password-Secret!",
      expect.any(Number),
      expect.any(Object),
    );
    expect(clickedLabels).toEqual(["Login with email", "次へ", "Login"]);
    expect(logger.wait).toHaveBeenCalledWith("等待 Grok 人机验证完成");

    const logs = Object.values(logger)
      .flatMap(mock => mock.mock.calls.flat())
      .map(value => String(value));
    expect(logs).not.toContain("Password-Secret!");
  });

  it("opens the PKCE consent URL after account login before asking for consent", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileTokenLength: 100,
        }),
        buttons: ["Login"],
      },
      {
        snapshot: snapshot({ accountRedirectVisible: true }),
        url: "https://accounts.x.ai/account",
      },
      {
        snapshot: snapshot({ consentVisible: true }),
        buttons: ["Allow"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await authorizeGrokPkceInBrowser(baseOptions(page, logger).options);

    expect(clickedLabels).toEqual(["Login", "Allow"]);
    expect(page.goto).toHaveBeenCalledTimes(2);
    expect(page.goto).toHaveBeenNthCalledWith(2,
      "https://accounts.x.ai/oauth2/consent?client_id=test&state=expected-state",
      expect.objectContaining({ waitUntil: "domcontentloaded" }),
    );
    expect(logger.action).toHaveBeenCalledWith("Grok 登录完成，新开 PKCE 授权确认页");
  });

  it("opens PKCE consent in a new tab after the login tab reaches the account center", async () => {
    const { page: loginPage } = buildPage([
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileTokenLength: 100,
        }),
        buttons: ["Login"],
      },
      {
        snapshot: snapshot({ accountRedirectVisible: true }),
        url: "https://accounts.x.ai/account",
      },
    ]);
    const { page: consentPage, clickedLabels } = buildPage([
      {
        snapshot: snapshot({ consentVisible: true }),
        buttons: ["Allow"],
        url: "https://accounts.x.ai/oauth2/consent?state=expected-state",
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const newPage = jest.fn(async () => consentPage);
    const loginGoto = loginPage.goto;
    const replaceTargetPage = jest.fn(async (nextPage: object) => {
      Object.assign(loginPage, nextPage);
    });
    (loginPage as any).context = jest.fn(() => ({ newPage }));
    (loginPage as any).__replaceTargetPage = replaceTargetPage;
    const logger = buildLogger();

    await authorizeGrokPkceInBrowser(baseOptions(loginPage, logger).options);

    expect(newPage).toHaveBeenCalledTimes(1);
    expect(replaceTargetPage).toHaveBeenCalledWith(consentPage);
    expect(loginGoto).toHaveBeenCalledTimes(1);
    expect(consentPage.goto).toHaveBeenCalledWith(
      "https://accounts.x.ai/oauth2/consent?client_id=test&state=expected-state",
      expect.objectContaining({ waitUntil: "domcontentloaded" }),
    );
    expect(clickedLabels).toEqual(["Allow"]);
  });

  it("fails instead of looping when the fresh PKCE consent tab returns to the account center", async () => {
    const { page } = buildPage([
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileTokenLength: 100,
        }),
        buttons: ["Login"],
      },
      {
        snapshot: snapshot({ accountRedirectVisible: true }),
        url: "https://accounts.x.ai/account",
      },
      {
        snapshot: snapshot({ accountRedirectVisible: true }),
        url: "https://accounts.x.ai/account",
      },
    ]);
    const logger = buildLogger();

    await expect(authorizeGrokPkceInBrowser(baseOptions(page, logger).options))
      .rejects.toMatchObject({
        code: "navigation_failed",
        message: "Grok PKCE 授权确认页跳回账户中心",
      });

    expect(logger.action).not.toHaveBeenCalledWith("继续 Grok 账号授权");
  });

  it("confirms OAuth consent before treating page copy as a security block", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({
          consentVisible: true,
          blocked: true,
        }),
        buttons: ["Allow"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await expect(authorizeGrokPkceInBrowser(baseOptions(page, logger).options))
      .resolves.toMatchObject({ code: "auth-code" });

    expect(clickedLabels).toEqual(["Allow"]);
    expect(logger.warn).not.toHaveBeenCalledWith("Grok 授权页面被安全验证拦截");
  });

  it("prioritizes the visible email input when the Japanese page heading still says email login", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({
          emailEntryVisible: true,
          emailInputVisible: true,
        }),
        buttons: ["次へ"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await authorizeGrokPkceInBrowser(baseOptions(page, logger).options);

    expect(mockedTypeLikeHuman).toHaveBeenCalledTimes(1);
    expect(mockedTypeLikeHuman).toHaveBeenCalledWith(
      page,
      expect.arrayContaining(["input[name='email']"]),
      "person@example.com",
      expect.any(Number),
      expect.any(Object),
    );
    expect(clickedLabels).toEqual(["次へ"]);
    expect(logger.action).toHaveBeenCalledWith("填写 Grok 登录邮箱");
    expect(logger.action).not.toHaveBeenCalledWith("选择使用邮箱登录 Grok");
  });

  it("prioritizes the password form when the Japanese page heading still says email login", async () => {
    const { page } = buildPage([
      {
        snapshot: snapshot({
          emailEntryVisible: true,
          emailInputVisible: true,
          emailHasValue: true,
          passwordInputVisible: true,
          turnstilePresent: true,
          turnstileTokenLength: 100,
        }),
        buttons: ["ログイン"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();

    await authorizeGrokPkceInBrowser(baseOptions(page, logger).options);

    expect(mockedTypeLikeHuman).toHaveBeenCalledTimes(1);
    expect(mockedTypeLikeHuman).toHaveBeenCalledWith(
      page,
      expect.arrayContaining(["input[name='password']"]),
      "Password-Secret!",
      expect.any(Number),
      expect.any(Object),
    );
    expect(logger.action).toHaveBeenCalledWith("填写 Grok 登录密码");
    expect(logger.action).not.toHaveBeenCalledWith("选择使用邮箱登录 Grok");
  });

  it("waits through the first Turnstile failure and submits only after the second token", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileFailed: true,
        }),
      },
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileVerifying: true,
        }),
      },
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileTokenLength: 100,
        }),
        buttons: ["登录"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();
    const harness = baseOptions(page, logger);
    harness.options.timeoutMs = 5000;

    await authorizeGrokPkceInBrowser(harness.options);

    expect(clickedLabels).toEqual(["登录"]);
    expect(logger.wait).toHaveBeenCalledWith(
      "Grok 首轮人机验证失败，等待 Cloudflare 刷新第二轮",
    );
    expect(logger.wait).toHaveBeenCalledWith("等待 Grok 人机验证完成");
  });

  it("re-clicks the blank-OOPIF host after eight seconds when Cloudflare refreshes a new round", async () => {
    const pendingRound = snapshot({
      passwordInputVisible: true,
      passwordHasValue: true,
      turnstilePresent: true,
    });
    const { page, turnstileClicks } = buildPage([
      ...Array.from({ length: 12 }, () => ({ snapshot: pendingRound })),
      {
        snapshot: snapshot({
          passwordInputVisible: true,
          passwordHasValue: true,
          turnstilePresent: true,
          turnstileTokenLength: 100,
        }),
        buttons: ["登录"],
      },
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=expected-state",
      },
    ]);
    const logger = buildLogger();
    const harness = baseOptions(page, logger);
    harness.options.timeoutMs = 20000;

    await authorizeGrokPkceInBrowser(harness.options);

    expect(turnstileClicks).toHaveLength(2);
    expect(logger.action).toHaveBeenCalledWith("点击 Grok 人机验证");
    expect(logger.action).toHaveBeenCalledWith("点击 Grok 第 2 轮人机验证");
  });

  it("fails fast on rejected credentials without retrying or logging secrets", async () => {
    const { page, clickedLabels } = buildPage([
      {
        snapshot: snapshot({ credentialError: true }),
      },
    ]);
    const logger = buildLogger();

    await expect(authorizeGrokPkceInBrowser(baseOptions(page, logger).options))
      .rejects.toMatchObject({
        code: "credentials_rejected",
      });

    expect(mockedTypeLikeHuman).not.toHaveBeenCalled();
    expect(clickedLabels).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("Grok 登录凭据被拒绝");
  });

  it("rejects a callback whose state does not match the PKCE session", async () => {
    const { page } = buildPage([
      {
        snapshot: snapshot(),
        url: "http://127.0.0.1:56121/callback?code=auth-code&state=wrong-state",
      },
    ]);
    const logger = buildLogger();

    await expect(authorizeGrokPkceInBrowser(baseOptions(page, logger).options))
      .rejects.toMatchObject({ code: "oauth_state_mismatch" });
  });

  it("times out when the page never reaches an actionable or done state", async () => {
    const { page } = buildPage([
      { snapshot: snapshot() },
    ]);
    const logger = buildLogger();
    const harness = baseOptions(page, logger);
    harness.options.timeoutMs = 3;

    await expect(authorizeGrokPkceInBrowser(harness.options)).rejects.toMatchObject({
      code: "timeout",
    });
  });
});
