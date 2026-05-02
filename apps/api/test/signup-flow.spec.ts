import {
  ensureSignupEmailForm,
  ensureSignupEmailEntered,
  ensureSignupPasswordEntered,
  ensureSignupPasswordStepReady,
  isSignupEmailStepAlreadyComplete,
  isSignupEntryAlreadyVisible,
  isSignupPasswordStepAlreadyComplete,
  shouldRunSignupPasswordStep,
  switchToSignupEmailOtpLogin,
  waitForAnySuccess,
} from "../src/automation/signup-flow";
import type { RunLogger } from "../src/automation/automation.types";

const asSignupPage = <T extends object>(page: T) => {
  return page as Parameters<typeof ensureSignupEmailForm>[0];
};

const asRunLogger = <T extends object>(logger: T) => {
  return logger as RunLogger;
};

const testGlobals = globalThis as Record<string, unknown>;

describe("signup flow password step gating", () => {
  it("runs on the create-account password page even before selectors settle", async () => {
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
    };

    await expect(shouldRunSignupPasswordStep(asSignupPage(page))).resolves.toBe(true);
  });

  it("runs on the log-in password page even before selectors settle", async () => {
    const page = {
      url: () => "https://auth.openai.com/log-in/password",
    };

    await expect(shouldRunSignupPasswordStep(asSignupPage(page))).resolves.toBe(false);
  });

  it("treats the log-in password page as already complete for the signup password step", async () => {
    const page = {
      url: () => "https://auth.openai.com/log-in/password",
    };

    await expect(isSignupPasswordStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
  });

  it("treats the email-verification page as already complete for the submit-email step", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification",
    };

    await expect(isSignupEmailStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
  });

  it("treats the authorize page as a completed signup handoff for the submit-email step", async () => {
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      $: async () => null,
    };

    await expect(isSignupEmailStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
  });

  it("treats logged-in ChatGPT onboarding as completed for the OTP step", async () => {
    const page = {
      url: () => "https://chatgpt.com/",
      $: async () => null,
      evaluate: async (fn: () => boolean) => {
        const originalDocument = testGlobals.document;
        testGlobals.document = {
          body: {
            innerText: "是什么促使你使用 ChatGPT？ 学校 工作 个人任务 下一步 历史聊天记录 新聊天",
          },
        };
        try {
          return fn();
        } finally {
          testGlobals.document = originalDocument;
        }
      },
    };

    await expect(isSignupPasswordStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
  });

  it("does not treat the logged-out ChatGPT landing page as completed signup", async () => {
    const page = {
      url: () => "https://chatgpt.com/",
      $: async () => null,
      evaluate: async (fn: () => boolean) => {
        const originalDocument = testGlobals.document;
        testGlobals.document = {
          body: {
            innerText: "历史聊天记录 新聊天 登录 ChatGPT 免费注册 准备好了，随时开始",
          },
        };
        try {
          return fn();
        } finally {
          testGlobals.document = originalDocument;
        }
      },
    };

    await expect(isSignupPasswordStepAlreadyComplete(asSignupPage(page))).resolves.toBe(false);
  });

  it("treats the email form as already visible when the email input exists", async () => {
    const page = {
      url: () => "https://chatgpt.com",
      $: async (selector: string) => {
        if (selector === "input[name='email']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }
        return null;
      },
    };

    await expect(isSignupEntryAlreadyVisible(asSignupPage(page))).resolves.toBe(true);
  });

  it("treats the password page as already visible for the modal open step", async () => {
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
    };

    await expect(isSignupEntryAlreadyVisible(asSignupPage(page))).resolves.toBe(true);
  });

  it("treats the authorize page as already visible for the modal open step", async () => {
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      $: async () => null,
    };

    await expect(isSignupEntryAlreadyVisible(asSignupPage(page))).resolves.toBe(true);
  });

  it("stops waiting for the signup modal when the page already advanced to password", async () => {
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).resolves.toBeUndefined();
  });

  it("does not fail filling email after the page was manually advanced", async () => {
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
    };

    await expect(ensureSignupEmailEntered(asSignupPage(page), "user@example.com", 1000)).resolves.toBeUndefined();
  });

  it("reopens the signup form when the email input is missing", async () => {
    let opened = false;
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      $: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        if (selector === "input[name='email']" && opened) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        return null;
      },
      click: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          opened = true;
        }
      },
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).resolves.toBeUndefined();
    expect(opened).toBe(true);
  });

  it("dismisses the cookie banner before clicking the signup button", async () => {
    let cookieVisible = true;
    let opened = false;
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async (fn: (labels: string[]) => boolean, labels: string[]) => {
        cookieVisible = false;
        return fn(labels);
      },
      $: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        if (selector === "input[name='email']" && opened) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        return null;
      },
      click: async (selector: string) => {
        if (selector === "[data-testid='signup-button']" && !cookieVisible) {
          opened = true;
        }
      },
    };

    const originalDocument = testGlobals.document;
    const originalWindow = testGlobals.window;
    testGlobals.document = {
      querySelectorAll: (selector: string) => selector === "button"
        ? [{ innerText: "拒绝非必需", textContent: "拒绝非必需", disabled: false, getBoundingClientRect: () => ({ width: 120, height: 32 }), click: () => { cookieVisible = false; } }]
        : [],
    };
    testGlobals.window = {
      getComputedStyle: () => ({ visibility: "visible", display: "block" }),
    };

    try {
      await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).resolves.toBeUndefined();
      expect(cookieVisible).toBe(false);
      expect(opened).toBe(true);
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.window = originalWindow;
    }
  });

  it("switches from the phone modal to the email form when the email button is visible", async () => {
    let emailSelected = false;
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      $: async (selector: string) => {
        if (selector === "text=/继续使用电子邮件地址登录/i" && !emailSelected) {
          return {
            boundingBox: async () => ({ width: 180, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        if (selector === "input[name='email']" && emailSelected) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        return null;
      },
      click: async (selector: string) => {
        if (selector === "text=/继续使用电子邮件地址登录/i") {
          emailSelected = true;
        }
      },
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).resolves.toBeUndefined();
    expect(emailSelected).toBe(true);
  });

  it("keeps waiting when the email button appears after the signup modal opens", async () => {
    let openedSignup = false;
    let emailSelected = false;
    let emailButtonChecks = 0;
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      $: async (selector: string) => {
        if (selector === "input[name='email']" && emailSelected) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        if (selector === "text=/继续使用电子邮件地址登录/i") {
          emailButtonChecks += 1;
          if (openedSignup && emailButtonChecks >= 2 && !emailSelected) {
            return {
              boundingBox: async () => ({ width: 180, height: 20 }),
              isVisible: async () => true,
              dispose: async () => {},
            };
          }
        }

        if (selector === "[data-testid='signup-button']" && !openedSignup) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        return null;
      },
      click: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          openedSignup = true;
        }
        if (selector === "text=/继续使用电子邮件地址登录/i") {
          emailSelected = true;
        }
      },
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).resolves.toBeUndefined();
    expect(openedSignup).toBe(true);
    expect(emailSelected).toBe(true);
  });

  it("aborts the email form wait immediately after manual stop", async () => {
    const page = {
      __assertNotStopped: jest.fn(async () => {
        throw new Error("任务已停止");
      }),
      url: () => "https://chatgpt.com",
      $: async () => null,
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).rejects.toThrow("任务已停止");
    expect(page.__assertNotStopped).toHaveBeenCalled();
  });

  it("waits for the signup entry to appear instead of treating the page as blocked", async () => {
    let signupVisible = false;
    let checks = 0;
    let opened = false;
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      $: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          checks += 1;
          if (checks >= 3 && !opened) {
            signupVisible = true;
          }
          if (signupVisible) {
            return {
              boundingBox: async () => ({ width: 100, height: 20 }),
              isVisible: async () => true,
              dispose: async () => {},
            };
          }
        }
        if (selector === "input[name='email']" && opened) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }
        return null;
      },
      click: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          opened = true;
        }
      },
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).resolves.toBeUndefined();
    expect(checks).toBeGreaterThanOrEqual(3);
    expect(opened).toBe(true);
  });

  it("retries the signup button when the first click does not reveal the email form", async () => {
    let clickCount = 0;
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      $: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        if (selector === "input[name='email']" && clickCount >= 2) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        return null;
      },
      click: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          clickCount += 1;
        }
      },
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 12000)).resolves.toBeUndefined();
    expect(clickCount).toBeGreaterThanOrEqual(2);
  }, 15000);

  it("waits for the signup modal content to load before re-clicking the signup button", async () => {
    let clickCount = 0;
    let firstClickAt = 0;
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      $: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        if (
          selector === "input[name='email']"
          && firstClickAt > 0
          && Date.now() - firstClickAt >= 700
        ) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }

        return null;
      },
      click: async (selector: string) => {
        if (selector === "[data-testid='signup-button']") {
          clickCount += 1;
          if (!firstClickAt) {
            firstClickAt = Date.now();
          }
        }
      },
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 2000)).resolves.toBeUndefined();
    expect(clickCount).toBe(1);
  });

  it("waits for Cloudflare to clear before continuing the password step", async () => {
    let challengeActive = true;
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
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
      $: async (selector: string) => {
        if (selector !== "input[name='new-password']" || challengeActive) {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      },
    };

    await expect(
      ensureSignupPasswordStepReady(asSignupPage(page), 2000, asRunLogger({ warn: jest.fn(), success: jest.fn() })),
    ).resolves.toBeUndefined();
  });

  it("re-enters the password after a retry reload clears the field", async () => {
    let passwordValue = "";
    const type = jest.fn(async (_selector: string, text: string) => {
      passwordValue += text;
    });

    const page = {
      url: () => "https://auth.openai.com/create-account/password",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      waitForSelector: async () => undefined,
      keyboard: {
        press: async (key: string) => {
          if (key === "Backspace") {
            passwordValue = "";
          }
        },
      },
      type,
      focus: async () => undefined,
      click: async () => undefined,
      $eval: async (_selector: string, fn: (element: HTMLInputElement) => unknown) => {
        const source = String(fn);
        if (source.includes("document.activeElement")) {
          return true;
        }
        return passwordValue;
      },
      $: async (selector: string) => {
        if (selector === "input[name='new-password']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      },
    };

    await expect(ensureSignupPasswordEntered(asSignupPage(page), "Passw0rd!", 1000)).resolves.toBeUndefined();
    expect(type).toHaveBeenCalledWith("input[name='new-password']", "Passw0rd!", expect.anything());
    expect(passwordValue).toBe("Passw0rd!");
  });

  it("does not retype the signup email when the same value is already present", async () => {
    const type = jest.fn(async () => undefined);

    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      waitForSelector: async () => undefined,
      keyboard: {
        press: async () => undefined,
      },
      type,
      focus: async () => undefined,
      click: async () => undefined,
      $eval: async (_selector: string, fn: (element: HTMLInputElement) => unknown) => {
        const source = String(fn);
        if (source.includes("document.activeElement")) {
          return true;
        }
        return "user@example.com";
      },
      $: async (selector: string) => {
        if (selector === "input[name='email']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      },
    };

    await expect(ensureSignupEmailEntered(asSignupPage(page), "user@example.com", 1000)).resolves.toBeUndefined();
    expect(type).not.toHaveBeenCalled();
  });

  it("switches to email otp login when no password is provided", async () => {
    let switched = false;
    const page = {
      url: () => switched ? "https://auth.openai.com/email-verification" : "https://auth.openai.com/log-in/password",
      evaluate: async (fn: () => boolean) => {
        const source = String(fn);
        if (source.includes("document.querySelectorAll")) {
          switched = true;
          return true;
        }
        return false;
      },
      $: async (selector: string) => {
        if (selector === "input[name='code']" && switched) {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      },
      waitForLoadState: async () => undefined,
    };

    await expect(switchToSignupEmailOtpLogin(asSignupPage(page), 1000)).resolves.toBeUndefined();
    expect(switched).toBe(true);
  });

  it("fails clearly when no password is provided and otp login is unavailable", async () => {
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
      evaluate: async () => false,
      $: async () => null,
      waitForLoadState: async () => undefined,
    };

    await expect(switchToSignupEmailOtpLogin(asSignupPage(page), 1000)).rejects.toThrow(
      "未提供密码，且当前页面无法切到一次性验证码登录",
    );
  });

  it("recovers route-error pages during success waits by clicking retry", async () => {
    let state: "error" | "otp" = "error";
    const page = {
      url: () => state === "error"
        ? "https://auth.openai.com/create-account/password"
        : "https://auth.openai.com/email-verification",
      title: async () => state === "error" ? "糟糕，出错了！" : "Verify email",
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (source.includes("document.body?.innerText")) {
          return state === "error" ? "Route Error (400 Invalid content type: text/html; charset=UTF-8)" : "";
        }
        return undefined;
      },
      isVisible: async (selector: string) => selector === "text=/重试/i" && state === "error",
      click: async (selector: string) => {
        if (selector === "text=/重试/i") {
          state = "otp";
        }
      },
      waitForLoadState: async () => undefined,
      $: async (selector: string) => {
        if (selector === "input[name='code']" && state === "otp") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      },
    };

    await expect(
      waitForAnySuccess({
        page: asSignupPage(page),
        timeoutMs: 1000,
        selectors: ["input[name='code']"],
        logger: asRunLogger({ warn: jest.fn() }),
      }),
    ).resolves.toBeUndefined();
    expect(state).toBe("otp");
  });

  it("fails with a dedicated error after repeated unrecoverable route-error pages", async () => {
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
      title: async () => "糟糕，出错了！",
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (source.includes("document.body?.innerText")) {
          return "Route Error (400 Invalid content type: text/html; charset=UTF-8)";
        }
        return undefined;
      },
      isVisible: async () => false,
      click: async () => undefined,
      reload: async () => undefined,
      waitForLoadState: async () => undefined,
      $: async () => null,
    };

    await expect(
      waitForAnySuccess({
        page: asSignupPage(page),
        timeoutMs: 1000,
        selectors: ["input[name='code']"],
        logger: asRunLogger({ warn: jest.fn() }),
      }),
    ).rejects.toThrow("signup_transition_error_page_unrecoverable");
  });

  it("aborts success waits when signup register returns 429", async () => {
    const page = {
      url: () => "https://auth.openai.com/create-account/password",
      title: async () => "创建密码 - OpenAI",
      evaluate: async () => "",
      isVisible: async () => false,
      click: async () => undefined,
      waitForLoadState: async () => undefined,
      $: async () => null,
    };

    await expect(
      waitForAnySuccess({
        page: asSignupPage(page),
        timeoutMs: 1000,
        selectors: ["input[name='code']"],
        logger: asRunLogger({ warn: jest.fn() }),
        abortWhen: () => new Error("signup_register_429: https://auth.openai.com/api/accounts/user/register"),
      }),
    ).rejects.toThrow("signup_register_429");
  });
});
