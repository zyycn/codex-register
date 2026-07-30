import net from "net";

import {
  createManagedPage,
  createRunId,
  buildLaunchArgs,
  buildInvisibleBrowserEnv,
  isCloudflareChallengePage,
  isOpenAiErrorPage,
  isCloudflareChallengeUrl,
  isRetryableBrowserLaunchError,
  recoverNavigationWithFreshPage,
  releaseDebugPort,
  resolveDebugPort,
  runGuardedPageAction,
  saveScreenshot,
  waitForPageSettled,
  waitForCloudflareClear,
} from "../../../src/registration/automation/browser.utils";
import type { RunLogger } from "../../../src/registration/automation/automation.types";
import type { AutomationConfig } from "../../../src/registration/automation/automation.types";

const asBrowserPage = <T extends object>(page: T) => {
  return page as Parameters<typeof waitForPageSettled>[0];
};

const asRunLogger = <T extends object>(logger: T) => {
  return logger as RunLogger;
};

const buildBrowserArgsConfig = (browserVisible: boolean): AutomationConfig => ({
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
    browserVisible,
    navigationTimeoutMs: 1000,
    flowDelayMs: 120,
    artifactsDir: "/tmp/artifacts",
    userDataDirBase: "/tmp/profiles",
    cloakbrowser: {
      geoip: true,
      humanize: false,
      humanPreset: "careful",
      stealthArgs: true,
    },
  },
  signupScenario: "chatgpt",
  startUrl: "https://chatgpt.com",
  mail: {} as AutomationConfig["mail"],
  sms: {} as AutomationConfig["sms"],
  oauth: {} as AutomationConfig["oauth"],
  sub2apiEnabled: false,
  sub2apiApiUrl: "",
  sub2apiApiKey: "",
  sub2apiGroupIds: "",
  sub2apiAccountPriority: 1,
  cprImportEnabled: false,
  cprImportApiUrl: "",
  cprImportAdminKey: "",
});

describe("waitForCloudflareClear", () => {
  it("caps networkidle settling so noisy pages do not stall for the full settle timeout", async () => {
    const waitForLoadState = jest.fn(async () => undefined);
    const page = {
      waitForLoadState,
      evaluate: jest.fn(async () => undefined),
      __flowDelayMs: 120,
    };

    await expect(
      waitForPageSettled(asBrowserPage(page), 10000, { timeoutMs: 5000, postIdleDelayMs: 0 }),
    ).resolves.toBeUndefined();

    expect(waitForLoadState).toHaveBeenNthCalledWith(1, "domcontentloaded", { timeout: 5000 });
    expect(waitForLoadState).toHaveBeenNthCalledWith(2, "networkidle", { timeout: 1200 });
  });

  it("clicks the Cloudflare checkbox before waiting for clearance", async () => {
    let challengeActive = true;
    let checkboxClicks = 0;
    const logs: string[] = [];

    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      evaluate: jest.fn(async () => challengeActive),
      reload: jest.fn(async () => undefined),
      frames: () => [
        {
          url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/orchestrate/jsch/v1",
          $: async (selector: string) => {
            if (selector !== "input[type='checkbox']") {
              return null;
            }

            return {
              isVisible: async () => true,
              isChecked: async () => false,
              scrollIntoViewIfNeeded: async () => undefined,
              click: async () => {
                checkboxClicks += 1;
                challengeActive = false;
              },
              dispose: async () => undefined,
            };
          },
        },
      ],
    };

    const logger = {
      warn: (message: string) => logs.push(`warn:${message}`),
      success: (message: string) => logs.push(`success:${message}`),
    };

    await expect(
      waitForCloudflareClear(asBrowserPage(page), 2000, asRunLogger(logger), "Signup"),
    ).resolves.toBe(true);
    expect(checkboxClicks).toBe(1);
    expect(logs.some((line) => line.includes("识别到确认框"))).toBe(true);
    expect(page.reload).not.toHaveBeenCalled();
  });

  it("recognizes Cloudflare clearance token URLs as challenge transitions", () => {
    expect(isCloudflareChallengeUrl("https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=abc")).toBe(true);
    expect(isCloudflareChallengeUrl("https://auth.openai.com/api/accounts/authorize?foo=bar")).toBe(false);
  });

  it("treats a real Turnstile response as clear even while the iframe remains mounted", async () => {
    const previousDocument = globalThis.document;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        body: { innerText: "Please verify you are human" },
        title: "Cloudflare",
        querySelectorAll: (selector: string) => {
          if (selector.includes("cf-turnstile-response")) {
            return [{ value: "t".repeat(80) }];
          }
          return [{
            getAttribute: (name: string) => name === "src"
              ? "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/turnstile"
              : "",
          }];
        },
      },
    });
    const page = {
      url: () => "https://auth.openai.com/log-in?__cf_chl_rt_tk=stale",
      evaluate: async (callback: () => string) => callback(),
    };

    try {
      await expect(isCloudflareChallengePage(asBrowserPage(page))).resolves.toBe(false);
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: previousDocument,
      });
    }
  });

  it("treats a stale Cloudflare token URL as clear once a real form is visible", async () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    const passwordInput = {
      getAttribute: (name: string) => name === "type" ? "password" : "",
      getBoundingClientRect: () => ({ width: 320, height: 52 }),
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        body: { innerText: "输入密码" },
        title: "ChatGPT",
        querySelectorAll: (selector: string) => {
          if (selector.includes("cf-turnstile-response") || selector === "iframe") {
            return [];
          }
          return [passwordInput];
        },
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        getComputedStyle: () => ({ display: "block", visibility: "visible" }),
      },
    });
    const page = {
      url: () => "https://auth.openai.com/log-in/password?__cf_chl_rt_tk=stale",
      evaluate: async (callback: () => string) => callback(),
    };

    try {
      await expect(isCloudflareChallengePage(asBrowserPage(page))).resolves.toBe(false);
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: previousDocument,
      });
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: previousWindow,
      });
    }
  });

  it("detects Cloudflare from Playwright child frames when the top DOM is still empty", async () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        body: { innerText: "" },
        title: "",
        querySelectorAll: () => [],
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        getComputedStyle: () => ({ display: "block", visibility: "visible" }),
      },
    });
    const page = {
      url: () => "https://chatgpt.com/",
      evaluate: async (callback: () => string) => callback(),
      frames: () => [
        { url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile" },
      ],
    };

    try {
      await expect(isCloudflareChallengePage(asBrowserPage(page))).resolves.toBe(true);
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: previousDocument,
      });
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: previousWindow,
      });
    }
  });

  it("rechecks clearance at the timeout edge before logging incomplete Cloudflare clearance", async () => {
    let urlChecks = 0;
    const logger = {
      warn: jest.fn(),
      success: jest.fn(),
    };
    const page = {
      __flowDelayMs: 20,
      url: () => {
        urlChecks += 1;
        return urlChecks >= 3
          ? "https://auth.openai.com/email-verification"
          : "https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=abc";
      },
      evaluate: jest.fn(async () => false),
    };

    await expect(
      waitForCloudflareClear(asBrowserPage(page), 10, asRunLogger(logger), "Signup"),
    ).resolves.toBe(true);
    expect(logger.success).toHaveBeenCalledWith(
      expect.stringContaining("已放行"),
      expect.objectContaining({ url: "https://auth.openai.com/email-verification" }),
    );
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.stringContaining("放行确认未完成"),
      expect.any(Object),
    );
  });

  it("falls back to clicking the Cloudflare iframe when selectors are unavailable", async () => {
    let challengeActive = true;
    const mouseClicks: Array<{ x: number; y: number }> = [];
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      evaluate: jest.fn(async () => challengeActive),
      $$: jest.fn(async (selector: string) => {
        if (selector !== "iframe") {
          return [];
        }

        return [
          {
            boundingBox: async () => ({ x: 100, y: 200, width: 320, height: 120 }),
            evaluate: async () => ({
              src: "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/orchestrate/jsch/v1",
              title: "Cloudflare security challenge",
              ariaLabel: "",
            }),
            dispose: async () => undefined,
          },
        ];
      }),
      mouse: {
        click: async (x: number, y: number) => {
          mouseClicks.push({ x, y });
          challengeActive = false;
        },
      },
    };

    const logger = {
      warn: jest.fn(),
      success: jest.fn(),
    };

    await expect(
      waitForCloudflareClear(asBrowserPage(page), 2000, asRunLogger(logger), "OAuth"),
    ).resolves.toBe(true);
    expect(mouseClicks.length).toBeGreaterThan(0);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("iframe 验证框"),
      expect.any(Object),
    );
  });

  it("does not treat the Cloudflare title text as a checkbox target", async () => {
    let challengeActive = true;
    const mouseClicks: Array<{ x: number; y: number }> = [];
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      evaluate: jest.fn(async () => challengeActive),
      frames: () => [
        {
          url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/orchestrate/jsch/v1",
          $: async () => null,
          locator: (selector: string) => {
            return {
              first: () => ({
                boundingBox: async () => (
                  selector === "text=/正在进行安全验证/i"
                    ? { x: 420, y: 120, width: 220, height: 28 }
                    : null
                ),
              }),
            };
          },
        },
      ],
      $$: jest.fn(async (selector: string) => {
        if (selector !== "iframe") {
          return [];
        }

        return [
          {
            boundingBox: async () => ({ x: 100, y: 200, width: 320, height: 120 }),
            evaluate: async () => ({
              src: "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/orchestrate/jsch/v1",
              title: "Cloudflare security challenge",
              ariaLabel: "",
            }),
            dispose: async () => undefined,
          },
        ];
      }),
      mouse: {
        click: async (x: number, y: number) => {
          mouseClicks.push({ x, y });
          challengeActive = false;
        },
      },
    };

    await expect(
      waitForCloudflareClear(asBrowserPage(page), 2000, asRunLogger({ warn: jest.fn(), success: jest.fn() }), "OAuth"),
    ).resolves.toBe(true);
    expect(mouseClicks).toHaveLength(1);
    expect(mouseClicks[0].x).toBeLessThan(300);
  });

  it("wraps page actions with Cloudflare checks before and after execution", async () => {
    let challengeActive = true;
    let actionRuns = 0;
    const page = {
      url: () => "https://auth.openai.com/oauth/authorize",
      waitForLoadState: jest.fn(async () => undefined),
      evaluate: jest.fn(async () => challengeActive),
      frames: () => [
        {
          url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/orchestrate/jsch/v1",
          $: async (selector: string) => {
            if (selector !== "input[type='checkbox']") {
              return null;
            }
            return {
              isVisible: async () => true,
              isChecked: async () => false,
              scrollIntoViewIfNeeded: async () => undefined,
              click: async () => {
                challengeActive = false;
              },
              dispose: async () => undefined,
            };
          },
        },
      ],
      __flowDelayMs: 1,
    };

    await runGuardedPageAction(
      asBrowserPage(page),
      2000,
      async () => {
        actionRuns += 1;
        challengeActive = true;
      },
      {
        label: "OAuth",
        preSettleMs: 0,
        postSettleMs: 0,
      },
    );

    expect(actionRuns).toBe(1);
    expect(page.evaluate).toHaveBeenCalled();
    expect(challengeActive).toBe(false);
  });

  it("clicks the Chinese真人 prompt when the checkbox is exposed as text", async () => {
    let challengeActive = true;
    let promptClicks = 0;
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      evaluate: jest.fn(async () => challengeActive),
      frames: () => [
        {
          url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/orchestrate/jsch/v1",
          $: async () => null,
          locator: (selector: string) => {
            return {
              first: () => ({
                boundingBox: async () => {
                  if (selector === "text=/请验证您是真人/i") {
                    promptClicks += 1;
                    return { x: 420, y: 220, width: 180, height: 28 };
                  }
                  return null;
                },
              }),
            };
          },
        },
      ],
      mouse: {
        click: async () => {
          challengeActive = false;
        },
      },
    };

    await expect(
      waitForCloudflareClear(asBrowserPage(page), 2000, asRunLogger({ warn: jest.fn(), success: jest.fn() }), "OAuth"),
    ).resolves.toBe(true);
    expect(promptClicks).toBeGreaterThan(0);
  });

  it("swallows screenshot target crashes and returns null", async () => {
    const page = {
      screenshot: jest.fn(async () => {
        throw new Error("page.screenshot: Target crashed");
      }),
    };

    await expect(saveScreenshot(asBrowserPage(page), "/tmp", "error")).resolves.toBeNull();
  });

  it("forces invisible browser launches onto X11 and clears Wayland env", () => {
    const env = buildInvisibleBrowserEnv({
      DISPLAY: ":107",
      WAYLAND_DISPLAY: "wayland-0",
      XDG_SESSION_TYPE: "wayland",
      GDK_BACKEND: "wayland",
      QT_QPA_PLATFORM: "wayland",
      MOZ_ENABLE_WAYLAND: "1",
    } as NodeJS.ProcessEnv);

    expect(env.DISPLAY).toBe(":107");
    expect(env.WAYLAND_DISPLAY).toBe("");
    expect(env.XDG_SESSION_TYPE).toBe("x11");
    expect(env.GDK_BACKEND).toBe("x11");
    expect(env.QT_QPA_PLATFORM).toBe("xcb");
    expect(env.MOZ_ENABLE_WAYLAND).toBe("0");
  });

  it("uses the real display only when a debug-visible browser launch requests it", () => {
    const baseEnv = {
      DISPLAY: ":107",
      DEBUG_BROWSER_DISPLAY: ":0",
    } as NodeJS.ProcessEnv;

    expect(buildInvisibleBrowserEnv(baseEnv).DISPLAY).toBe(":107");
    expect(buildInvisibleBrowserEnv(baseEnv, "", { browserVisible: true }).DISPLAY).toBe(":0");
  });

  it("ignores boolean-looking DEBUG_BROWSER_DISPLAY values", () => {
    const baseEnv = {
      DISPLAY: ":107",
      DEBUG_BROWSER_DISPLAY: "true",
    } as NodeJS.ProcessEnv;

    expect(buildInvisibleBrowserEnv(baseEnv, "", { browserVisible: true }).DISPLAY).toBe(":107");
  });

  it("keeps browser windows inside the active display for trusted pointer coordinates", () => {
    const previousLeft = process.env.BROWSER_HIDDEN_WINDOW_LEFT;
    const previousTop = process.env.BROWSER_HIDDEN_WINDOW_TOP;
    process.env.BROWSER_HIDDEN_WINDOW_LEFT = "32000";
    process.env.BROWSER_HIDDEN_WINDOW_TOP = "32000";

    const regularArgs = buildLaunchArgs(buildBrowserArgsConfig(false), 9222);
    const debugArgs = buildLaunchArgs(buildBrowserArgsConfig(true), 9222);

    if (previousLeft === undefined) {
      delete process.env.BROWSER_HIDDEN_WINDOW_LEFT;
    } else {
      process.env.BROWSER_HIDDEN_WINDOW_LEFT = previousLeft;
    }
    if (previousTop === undefined) {
      delete process.env.BROWSER_HIDDEN_WINDOW_TOP;
    } else {
      process.env.BROWSER_HIDDEN_WINDOW_TOP = previousTop;
    }

    expect(regularArgs).toContain("--window-position=0,0");
    expect(debugArgs).toContain("--window-position=0,0");
  });

  it("enables AppImage extract-and-run for external AppImage browser paths", () => {
    const env = buildInvisibleBrowserEnv(
      {
        DISPLAY: ":107",
      } as NodeJS.ProcessEnv,
      "/app/runtime/browser/ungoogled-chromium.AppImage",
    );

    expect(env.APPIMAGE_EXTRACT_AND_RUN).toBe("1");
  });

  it("reclaims a stale reserved debug port when nothing is listening on it", async () => {
    const server = net.createServer();
    const port = await new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") {
          reject(new Error("no port"));
          return;
        }
        resolve(address.port);
      });
    });

    await new Promise<void>((resolve) => server.close(() => resolve()));

    const first = await resolveDebugPort({ package: { debugPort: port } } as Parameters<typeof resolveDebugPort>[0]);
    expect(first).toBe(port);

    const second = await resolveDebugPort({ package: { debugPort: port } } as Parameters<typeof resolveDebugPort>[0]);
    expect(second).toBe(port);

    releaseDebugPort(port);
  });

  it("keeps managed page properties when replacing the underlying page", async () => {
    const originalPage = {
      url: () => "https://chatgpt.com/",
      marker: "",
    };
    const managedPage = createManagedPage(asBrowserPage(originalPage)) as unknown as typeof originalPage & {
      __replaceTargetPage: (nextPage: typeof originalPage) => Promise<void>;
    };
    managedPage.marker = "signup";

    const nextPage = {
      url: () => "https://chatgpt.com/welcome",
      marker: "",
    };

    await managedPage.__replaceTargetPage(nextPage);

    expect(managedPage.url()).toBe("https://chatgpt.com/welcome");
    expect(nextPage.marker).toBe("signup");
  });

  it("switches to a fresh page after a connection-closed navigation error", async () => {
    const closedPage = {
      url: () => "chrome-error://chromewebdata/",
      close: jest.fn().mockResolvedValue(undefined),
      context: () => ({
        newPage: jest.fn().mockResolvedValue({
          url: () => "about:blank",
          bringToFront: jest.fn().mockResolvedValue(undefined),
        }),
      }),
    };
    const managedPage = createManagedPage(asBrowserPage(closedPage));
    const testManagedPage = managedPage as unknown as typeof closedPage & {
      __replaceTargetPage: (nextPage: { url: () => string; bringToFront: jest.Mock }) => Promise<void>;
    };

    await expect(
      recoverNavigationWithFreshPage(managedPage, new Error("page.goto: net::ERR_CONNECTION_CLOSED"), asRunLogger({
        warn: jest.fn(),
      }), "Signup"),
    ).resolves.toBe(true);

    expect(closedPage.close).toHaveBeenCalledTimes(1);
    expect(testManagedPage.url()).toBe("about:blank");
  });
});

describe("isOpenAiErrorPage", () => {
  it("recognizes gateway timeout pages even when the document title is empty", async () => {
    const page = {
      title: async () => "",
      evaluate: async () => "Gateway time-out The web server reported a gateway time-out error.",
    };

    await expect(isOpenAiErrorPage(asBrowserPage(page))).resolves.toBe(true);
  });
});

describe("createRunId", () => {
  it("uses app timezone naming without the UTC Z suffix", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-17T00:18:52.000Z"));

    const runId = createRunId();

    expect(runId).toMatch(/^2026-04-17_08-18-52-[a-z0-9]{6}$/);
    expect(runId.includes("Z")).toBe(false);

    jest.useRealTimers();
  });
});

describe("isRetryableBrowserLaunchError", () => {
  it("treats transient browser launch crashes as retryable", () => {
    expect(isRetryableBrowserLaunchError(new Error("browserType.launchPersistentContext: Failed to launch browser process"))).toBe(true);
    expect(isRetryableBrowserLaunchError(new Error("Browser closed unexpectedly during startup"))).toBe(true);
  });

  it("does not retry missing-runtime launch errors", () => {
    expect(isRetryableBrowserLaunchError(new Error("CloakBrowser 启动失败，当前机器缺少 Chromium 运行库。原始错误: libnspr4"))).toBe(false);
    expect(isRetryableBrowserLaunchError(new Error("Executable doesn't exist at /tmp/chrome"))).toBe(false);
  });
});
