import {
  __test__ as signupFlowTestExports,
  ensureSignupEmailForm,
  ensureSignupEmailEntered,
  ensureSignupPasswordEntered,
  ensureSignupPasswordStepReady,
  isSignupEmailStepAlreadyComplete,
  isSignupEntryAlreadyVisible,
  isSignupOAuthContinuationUrl,
  isSignupOtpStepAlreadyComplete,
  isSignupPasswordStepAlreadyComplete,
  shouldRunSignupEmailStep,
  shouldRunSignupOtpStep,
  shouldRunSignupPasswordStep,
  switchToSignupEmailOtpLogin,
  waitForAnySuccess,
} from "../../../../../src/providers/openai/automation/shared/signup-flow";
import type { RunLogger } from "../../../../../src/registration/automation/automation.types";

const asSignupPage = <T extends object>(page: T) => {
  return page as Parameters<typeof ensureSignupEmailForm>[0];
};

const asRunLogger = <T extends object>(logger: T) => {
  return logger as RunLogger;
};

const testGlobals = globalThis as Record<string, unknown>;

describe("signup startup timeout", () => {
  it("uses at least 90 seconds for the homepage navigation and Cloudflare checkpoint", () => {
    expect(signupFlowTestExports.resolveSignupStartupTimeoutMs(30000)).toBe(90000);
    expect(signupFlowTestExports.resolveSignupStartupTimeoutMs(120000)).toBe(120000);
  });
});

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

  it("does not treat a blank email-verification URL as already complete for the submit-email step", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification",
      $: async () => null,
      evaluate: async () => "",
    };

    await expect(isSignupEmailStepAlreadyComplete(asSignupPage(page))).resolves.toBe(false);
  });

  it("treats email-verification with a visible code input as complete for the submit-email step", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification",
      $: async (selector: string) => {
        if (selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      },
    };

    await expect(isSignupEmailStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
  });

  it("runs the email step from the ChatGPT phone login modal when the email switch is visible", async () => {
    const page = {
      url: () => "https://chatgpt.com/",
      $: async (selector: string) => {
        if (
          selector !== "[role='dialog']"
          && selector !== "text=/继续使用电子邮件地址|continue with email/i"
          && selector !== "text=/继续使用电子邮件地址登录|continue with email/i"
        ) {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      },
      evaluate: async (fn: Function) => {
        const originalDocument = testGlobals.document;
        testGlobals.document = {
          body: {
            innerText: "登录或注册\n继续使用 Google\n继续使用电子邮件地址登录",
          },
        };
        try {
          return fn();
        } finally {
          testGlobals.document = originalDocument;
        }
      },
    };

    await expect(shouldRunSignupEmailStep(asSignupPage(page))).resolves.toBe(true);
  });

  it("treats an inline about-you form without a code input as completed for the OTP step", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification/register",
      $: async (selector: string) => {
        if (selector !== "input[name='name']") {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      },
    };

    await expect(isSignupOtpStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
  });

  it("runs the OTP step on the email-verification register page when code and profile fields are visible together", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification/register",
      $: async (selector: string) => {
        if (selector !== "input[name='code']" && selector !== "input[name='name']" && selector !== "input[name='age']") {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      },
    };

    await expect(isSignupOtpStepAlreadyComplete(asSignupPage(page))).resolves.toBe(false);
    await expect(shouldRunSignupOtpStep(asSignupPage(page), true)).resolves.toBe(true);
  });

  it("treats the verified email confirmation page as an OTP handoff instead of an inline failure", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification",
      $: async () => null,
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (source.includes("innerText")) {
          return "电子邮件地址已验证\n你的电子邮件地址 (user@example.com) 已验证\n使用条款隐私政策";
        }
        return "";
      },
    };

    await expect(isSignupOtpStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
    await expect(isSignupEmailStepAlreadyComplete(asSignupPage(page))).resolves.toBe(true);
    await expect(signupFlowTestExports.isSignupEmailVerifiedConfirmationPage(asSignupPage(page))).resolves.toBe(true);
  });

  it("still runs the OTP step when code and about-you fields are visible together", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification/register",
      $: async (selector: string) => {
        if (selector !== "input[name='code']" && selector !== "input[name='name']") {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      },
    };

    await expect(isSignupOtpStepAlreadyComplete(asSignupPage(page))).resolves.toBe(false);
    await expect(shouldRunSignupOtpStep(asSignupPage(page), true)).resolves.toBe(true);
  });

  it("clicks the continue submit button instead of the resend submit button", async () => {
    const clicked: string[] = [];
    const page = {
      waitForLoadState: async () => undefined,
      evaluate: async (fn: Function) => {
        const originalDocument = testGlobals.document;
        const originalWindow = testGlobals.window;
        const buildButton = (text: string, name = "", value = "") => ({
          disabled: false,
          innerText: text,
          textContent: text,
          getAttribute: (key: string) => {
            if (key === "name") {
              return name;
            }
            if (key === "value") {
              return value;
            }
            return "";
          },
          matches: () => false,
          getBoundingClientRect: () => ({ width: 100, height: 20 }),
          click: () => clicked.push(text),
        });
        testGlobals.document = {
          querySelectorAll: (selector: string) => selector.includes("button")
            ? [
                buildButton("重新发送电子邮件", "intent", "resend"),
                buildButton("继续"),
              ]
            : [],
        };
        testGlobals.window = {
          getComputedStyle: () => ({ display: "block", visibility: "visible" }),
        };
        try {
          return fn();
        } finally {
          testGlobals.document = originalDocument;
          testGlobals.window = originalWindow;
        }
      },
    };

    await expect(signupFlowTestExports.clickSignupContinueSubmit(asSignupPage(page), 1000)).resolves.toBeUndefined();
    expect(clicked).toEqual(["继续"]);
  });

  it("submits the email form without clicking a social login provider", async () => {
    const clicked: string[] = [];
    const buildControl = (text: string, attributes: Record<string, string> = {}) => ({
      disabled: false,
      textContent: text,
      getAttribute: (key: string) => attributes[key] || "",
      matches: () => false,
      getBoundingClientRect: () => ({ width: 280, height: 48 }),
      click: () => clicked.push(text),
    });
    const controls = [
      buildControl("使用 Google 账户继续", { type: "submit", "data-provider": "google" }),
      buildControl("使用 Apple 账户继续", { type: "submit", "data-provider": "apple" }),
      buildControl("继续", { type: "submit" }),
    ];
    const form = {
      querySelectorAll: () => controls,
    };
    const input = {
      form,
      parentElement: form,
      closest: () => form,
      getBoundingClientRect: () => ({ width: 280, height: 48 }),
    };
    const page = {
      __flowDelayMs: 1,
      url: () => "https://chatgpt.com/",
      waitForLoadState: async () => undefined,
      evaluate: async (fn: Function, argument?: unknown) => {
        const source = String(fn);
        if (!source.includes("selectors.flatMap")) {
          return undefined;
        }
        const originalDocument = testGlobals.document;
        const originalWindow = testGlobals.window;
        testGlobals.document = {
          querySelectorAll: (selector: string) => selector.startsWith("input") ? [input] : [],
        };
        testGlobals.window = {
          getComputedStyle: () => ({ display: "block", visibility: "visible" }),
        };
        try {
          return fn(argument);
        } finally {
          testGlobals.document = originalDocument;
          testGlobals.window = originalWindow;
        }
      },
    };

    await expect(
      signupFlowTestExports.clickSignupFormSubmit(
        asSignupPage(page),
        ["input[name='email']"],
        1000,
      ),
    ).resolves.toBeUndefined();
    expect(clicked).toEqual(["继续"]);
  });

  it("returns from Google auth before looking for the OpenAI email form", async () => {
    let currentUrl = "https://accounts.google.com/v3/signin/identifier";
    const goBack = jest.fn(async () => {
      currentUrl = "https://chatgpt.com/";
      return null;
    });
    const page = {
      __flowDelayMs: 1,
      url: () => currentUrl,
      goBack,
      goto: jest.fn(async (url: string) => {
        currentUrl = url;
        return null;
      }),
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      $: async (selector: string) => {
        if (currentUrl.includes("chatgpt.com") && selector === "input[name='email']") {
          return {
            boundingBox: async () => ({ width: 280, height: 48 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      },
    };

    await expect(ensureSignupEmailForm(asSignupPage(page), 1000)).resolves.toBeUndefined();
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(page.goto).not.toHaveBeenCalled();
  });

  it("rewrites the OTP input from context after a retry reload clears it", async () => {
    let codeValue = "";
    const type = jest.fn(async (_selector: string, text: string) => {
      codeValue += text;
    });
    const page = {
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
      waitForSelector: async () => undefined,
      keyboard: {
        press: async (key: string) => {
          if (key === "Backspace") {
            codeValue = "";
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
        return codeValue;
      },
      $: async (selector: string) => {
        if (selector === "input[name='code']") {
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
      signupFlowTestExports.ensureSignupOtpCodeEnteredFromContext(
        asSignupPage(page),
        { verificationCode: "123456" } as any,
        1000,
      ),
    ).resolves.toBeUndefined();
    expect(type).toHaveBeenCalledWith("input[name='code']", "123456", expect.anything());
    expect(codeValue).toBe("123456");
  });

  it("fetches and fills the OTP during submit when the fill step skipped before the code input appeared", async () => {
    let codeValue = "";
    const type = jest.fn(async (_selector: string, text: string) => {
      codeValue += text;
    });
    const context = {
      email: "user@example.com",
      mailboxAccount: { id: "mailbox-1" },
      mailProvider: {
        getVerificationCode: jest.fn(async () => "654321"),
      },
    } as any;
    const page = {
      url: () => "https://auth.openai.com/email-verification",
      waitForLoadState: async () => undefined,
      waitForSelector: async () => undefined,
      keyboard: {
        press: async (key: string) => {
          if (key === "Backspace") {
            codeValue = "";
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
        return codeValue;
      },
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (source.includes("document.body?.innerText")) {
          return "";
        }
        return false;
      },
      $: async (selector: string) => {
        if (selector === "input[name='code']") {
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
      signupFlowTestExports.ensureSignupOtpCodeEntered(
        asSignupPage(page),
        context,
        1000,
        asRunLogger({ mail: jest.fn() }),
      ),
    ).resolves.toBeUndefined();
    expect(context.mailProvider.getVerificationCode).toHaveBeenCalled();
    expect(context.verificationCode).toBe("654321");
    expect(type).toHaveBeenCalledWith("input[name='code']", "654321", expect.anything());
    expect(codeValue).toBe("654321");
  });

  it("waits until inline signup required fields are ready before submit", async () => {
    const page = {
      waitForFunction: jest.fn(async () => ({
        jsonValue: async () => true,
      })),
    };

    await expect(
      signupFlowTestExports.ensureInlineSignupRequiredFieldsReady(
        asSignupPage(page),
        { birthdate: "1991-07-17" } as any,
        1000,
      ),
    ).resolves.toBeUndefined();
    expect(page.waitForFunction).toHaveBeenCalled();
  });

  it("requires the inline signup birthdate field to match the generated identity", async () => {
    const page = {
      waitForFunction: jest.fn(async (fn: Function, birthdate: string) => {
        const originalDocument = testGlobals.document;
        const originalWindow = testGlobals.window;
        const fields: Record<string, { value: string }> = {
          "input[name='code']": { value: "693363" },
          "input[name='name']": { value: "Lydia Rutherford" },
          "input[aria-label*='生日日期']": { value: "2026/05/06" },
        };
        testGlobals.document = {
          querySelector: (selector: string) => fields[selector] ?? null,
          querySelectorAll: (selector: string) => selector.includes("button")
            ? [{
                disabled: false,
                matches: () => false,
                textContent: "继续",
                getAttribute: () => "",
                getBoundingClientRect: () => ({ width: 100, height: 20 }),
              }]
            : [],
        };
        testGlobals.window = {
          getComputedStyle: () => ({ display: "block", visibility: "visible" }),
        };
        try {
          return fn(birthdate) ? { jsonValue: async () => true } : null;
        } finally {
          testGlobals.document = originalDocument;
          testGlobals.window = originalWindow;
        }
      }),
    };

    await expect(
      signupFlowTestExports.ensureInlineSignupRequiredFieldsReady(
        asSignupPage(page),
        { birthdate: "1991-07-17" } as any,
        1000,
      ),
    ).rejects.toThrow("signup_inline_required_fields_not_ready");
  });

  it("fails when inline signup required fields never become ready", async () => {
    const page = {
      waitForFunction: jest.fn(async () => null),
    };

    await expect(
      signupFlowTestExports.ensureInlineSignupRequiredFieldsReady(
        asSignupPage(page),
        { birthdate: "1991-07-17" } as any,
        1000,
      ),
    ).rejects.toThrow("signup_inline_required_fields_not_ready");
  });

  it("does not treat the authorize page as a completed signup handoff before it stays stable", async () => {
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      $: async () => null,
    };

    await expect(isSignupEmailStepAlreadyComplete(asSignupPage(page))).resolves.toBe(false);
    expect(isSignupOAuthContinuationUrl(page.url())).toBe(true);
  });

  it("keeps authorize URLs with Cloudflare tokens out of completed signup handoff states", async () => {
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=token",
      $: async () => null,
      evaluate: async () => "",
    };

    await expect(isSignupEmailStepAlreadyComplete(asSignupPage(page))).resolves.toBe(false);
    expect(isSignupOAuthContinuationUrl(page.url())).toBe(false);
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

  it("treats the email modal as already visible even when the signup button is still visible", async () => {
    const page = {
      url: () => "https://chatgpt.com",
      $: async (selector: string) => {
        if (["[data-testid='signup-button']", "input[type='email']"].includes(selector)) {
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

  it("treats the opened login/signup modal as visible before the email input settles", async () => {
    const page = {
      url: () => "https://chatgpt.com",
      $: async (selector: string) => {
        if (selector === "#modal-no-auth-login") {
          return {
            boundingBox: async () => ({ width: 388, height: 560 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }
        return null;
      },
      evaluate: async (fn: () => boolean) => {
        const originalDocument = testGlobals.document;
        testGlobals.document = {
          body: {
            innerText: "登录或注册 继续使用 Google 登录 继续使用 Apple 登录 继续使用手机登录 或 继续",
          },
        };
        try {
          return fn();
        } finally {
          testGlobals.document = originalDocument;
        }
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

  it("does not treat the authorize page as already visible before the step entry stabilizes it", async () => {
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize",
      $: async () => null,
    };

    await expect(isSignupEntryAlreadyVisible(asSignupPage(page))).resolves.toBe(false);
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

  it("reopens and refills email after an auth error falls back to ChatGPT home", async () => {
    const stepResults: unknown[] = [];
    const logger = {
      info: jest.fn(),
      success: jest.fn(),
      step: jest.fn(),
      warn: jest.fn(),
    };
    let state: "email" | "auth-error" | "home" | "password" | "otp" = "email";
    let typedEmails = 0;
    let signupClicks = 0;
    const page = {
      __flowDelayMs: 1,
      url: () => {
        if (state === "auth-error") {
          return "https://chatgpt.com/api/auth/error?error=OAuthCallback";
        }
        if (state === "password") {
          return "https://auth.openai.com/create-account/password";
        }
        if (state === "otp") {
          return "https://auth.openai.com/email-verification";
        }
        return "https://chatgpt.com/";
      },
      title: async () => state === "auth-error" ? "糟糕，出错了！" : "ChatGPT",
      waitForLoadState: async () => undefined,
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (source.includes("selectors.flatMap")) {
          if (state === "email") {
            state = "otp";
          }
          return true;
        }
        if (source.includes("document.body?.innerText")) {
          if (state === "auth-error") {
            return "糟糕，出错了！ 验证过程中出错";
          }
          if (state === "home") {
            return "登录 ChatGPT 免费注册";
          }
          return "";
        }
        return undefined;
      },
      $: async (selector: string) => {
        if (state === "email" && selector === "input[name='email']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }
        if (state === "home" && selector === "[data-testid='signup-button']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }
        if (state === "password" && selector === "input[name='new-password']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }
        if (state === "otp" && selector === "input[name='code']") {
          return {
            boundingBox: async () => ({ width: 100, height: 20 }),
            isVisible: async () => true,
            dispose: async () => {},
          };
        }
        return null;
      },
      $eval: async () => "",
      click: async (selector: string) => {
        if (selector === "[data-testid='signup-button']" && state === "home") {
          signupClicks += 1;
          state = "email";
          return;
        }
        if (selector.includes("button[type='submit']") && state === "email") {
          state = "password";
        }
      },
      keyboard: {
        press: async () => undefined,
      },
      waitForSelector: async () => undefined,
      focus: async () => undefined,
      type: async () => {
        typedEmails += 1;
        if (typedEmails === 1) {
          state = "auth-error";
        }
      },
      reload: async () => {
        if (state === "auth-error") {
          state = "home";
        }
      },
    };

    await signupFlowTestExports.runChatgptSignup({
      page: asSignupPage(page),
      context: {
        email: "user@example.com",
        password: "",
      } as any,
      artifactsDir: "/tmp",
      timeoutMs: 1000,
      logger: asRunLogger(logger),
      stepResults: stepResults as any,
    }).catch(() => undefined);

    expect(typedEmails).toBeGreaterThanOrEqual(2);
    expect(signupClicks).toBeGreaterThanOrEqual(1);
    expect(stepResults).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: "fill-email",
        skipped: false,
      }),
    ]));
    expect(logger.warn).toHaveBeenCalledWith(
      "步骤执行失败，准备重试",
      expect.objectContaining({
        step: "fill-email",
        message: expect.stringContaining("signup_email_entry_error_page"),
      }),
    );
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

  it("opens the signup entry by visible button text when selectors no longer match", async () => {
    let opened = false;
    const page = {
      __flowDelayMs: 1,
      url: () => "https://chatgpt.com/",
      $: async (selector: string) => {
        if (opened && selector === "input[name='email']") {
          return {
            boundingBox: async () => ({ width: 240, height: 40 }),
            isVisible: async () => true,
            dispose: async () => undefined,
          };
        }
        return null;
      },
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (!source.includes("querySelectorAll")) {
          return false;
        }
        if (source.includes("scrollIntoView")) {
          opened = true;
          return true;
        }
        return !opened;
      },
    };

    await expect(signupFlowTestExports.ensureSignupEntryOpened(asSignupPage(page), 3000)).resolves.toBeUndefined();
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

  it("treats a delayed email input after the signup click as entry success", async () => {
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

    await expect(signupFlowTestExports.ensureSignupEntryOpened(asSignupPage(page), 2000)).resolves.toBeUndefined();
    expect(clickCount).toBe(1);
  });

  it("skips the entry step when the signup email input is already present", async () => {
    const stepResults: unknown[] = [];
      const logger = {
        info: jest.fn(),
        success: jest.fn(),
        step: jest.fn(),
        warn: jest.fn(),
    };
    const page = {
      url: () => "https://chatgpt.com",
      waitForLoadState: async () => undefined,
      evaluate: async () => undefined,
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
      click: jest.fn(),
      fill: jest.fn(),
    };

    await signupFlowTestExports.runChatgptSignup({
      page: asSignupPage(page),
      context: {
        email: "user@example.com",
        password: "",
      } as any,
      artifactsDir: "/tmp",
      timeoutMs: 1000,
      logger: asRunLogger(logger),
      stepResults: stepResults as any,
    }).catch(() => undefined);

      expect(logger.info).toHaveBeenCalledWith(
        "步骤跳过: open-signup-modal",
        expect.objectContaining({
          reason: "run-condition-not-met",
      }),
    );
    expect(page.click).not.toHaveBeenCalledWith("[data-testid='signup-button']", expect.anything());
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

  it("does not finish success waits on a blank email-verification URL", async () => {
    const page = {
      url: () => "https://auth.openai.com/email-verification",
      title: async () => "OpenAI",
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (source.includes("document.body?.innerText")) {
          return "";
        }
        return undefined;
      },
      isVisible: async () => false,
      waitForLoadState: async () => undefined,
      $: async () => null,
    };

    await expect(
      waitForAnySuccess({
        page: asSignupPage(page),
        timeoutMs: 100,
        selectors: ["input[name='code']"],
        urls: ["/email-verification"],
        logger: asRunLogger({ warn: jest.fn() }),
      }),
    ).rejects.toThrow("未找到目标元素");
  });

  it("recovers a stalled email submission instead of waiting for the full transition timeout", async () => {
    jest.useFakeTimers();
    const recoverEmailSubmission = jest.fn().mockResolvedValue(undefined);
    const page = {
      __flowDelayMs: 100,
      url: () => "https://chatgpt.com/auth/login?email=user%40example.com",
      evaluate: async () => "",
      waitForLoadState: async () => undefined,
      $: async (selector: string) => {
        if (selector !== "input[name='email']") {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => undefined,
        };
      },
    };

    try {
      const waiting = waitForAnySuccess({
        page: asSignupPage(page),
        timeoutMs: 6000,
        selectors: ["input[name='code']"],
        logger: asRunLogger({ warn: jest.fn(), step: jest.fn() }),
        recoverEmailSubmission,
      });
      const rejection = expect(waiting).rejects.toThrow("未找到目标元素");
      await jest.advanceTimersByTimeAsync(6000);

      await rejection;
      expect(recoverEmailSubmission).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not finish email submission after auth error falls back to ChatGPT home", async () => {
    let checks = 0;
    const urls = [
      "https://chatgpt.com/api/auth/error?error=OAuthCallback",
      "https://chatgpt.com/",
    ];
    const page = {
      __flowDelayMs: 1,
      url: () => urls[Math.min(checks++, urls.length - 1)],
      title: async () => "ChatGPT",
      evaluate: async (fn: Function) => {
        const source = String(fn);
        if (source.includes("document.body?.innerText")) {
          return checks <= 1 ? "糟糕，出错了！ 验证过程中出错" : "登录 ChatGPT 免费注册";
        }
        return "";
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
        timeoutMs: 100,
        urls: ["/api/accounts/authorize"],
        logger: asRunLogger({ warn: jest.fn(), step: jest.fn() }),
      }),
    ).rejects.toThrow("页面未进入目标 URL");
  });

  it("does not finish success waits on an authorize URL while Cloudflare is still redirecting", async () => {
    const page = {
      __flowDelayMs: 1,
      url: () => "https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=token",
      evaluate: async () => "",
      waitForLoadState: async () => undefined,
      $: async () => null,
    };

    await expect(
      waitForAnySuccess({
        page: asSignupPage(page),
        timeoutMs: 100,
        urls: ["/api/accounts/authorize"],
        logger: asRunLogger({ warn: jest.fn(), step: jest.fn() }),
      }),
    ).rejects.toThrow("页面未进入目标 URL");
  });

  it("keeps waiting on authorize until the email verification page is actually ready", async () => {
    let checks = 0;
    const page = {
      __flowDelayMs: 1,
      url: () => checks >= 4
        ? "https://auth.openai.com/email-verification"
        : "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup",
      evaluate: async () => "",
      waitForLoadState: async () => undefined,
      $: async (selector: string) => {
        checks += 1;
        if (checks < 4 || selector !== "input[name='code']") {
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
      waitForAnySuccess({
        page: asSignupPage(page),
        timeoutMs: 1000,
        selectors: ["input[name='code']"],
        urls: ["/email-verification"],
        logger: asRunLogger({ warn: jest.fn(), step: jest.fn() }),
      }),
    ).resolves.toBeUndefined();
  });

  it("allows a stable authorize page to finish as an existing-account handoff", async () => {
    const nowSpy = jest.spyOn(Date, "now");
    let nowCalls = 0;
    nowSpy.mockImplementation(() => {
      nowCalls += 1;
      return nowCalls <= 3 ? 1000 : 32000;
    });

    const page = {
      __flowDelayMs: 1,
      url: () => "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup",
      evaluate: async () => "",
      waitForLoadState: async () => undefined,
      $: async () => null,
    };

    try {
      await expect(
        waitForAnySuccess({
          page: asSignupPage(page),
          timeoutMs: 60000,
          urls: ["/api/accounts/authorize"],
          logger: asRunLogger({ warn: jest.fn(), step: jest.fn() }),
        }),
      ).resolves.toBeUndefined();
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("waits for the next step entry instead of skipping while authorize is still redirecting", async () => {
    let urlChecks = 0;
    const info = jest.fn();
    const logger = {
      info,
      success: jest.fn(),
      step: jest.fn(),
      warn: jest.fn(),
    };
    const page = {
      __flowDelayMs: 1,
      url: () => {
        urlChecks += 1;
        return urlChecks >= 5
          ? "https://auth.openai.com/email-verification"
          : "https://auth.openai.com/api/accounts/authorize?screen_hint=login_or_signup";
      },
      waitForLoadState: async () => undefined,
      evaluate: async () => "",
      $: async (selector: string) => {
        if (urlChecks < 5 || selector !== "input[name='code']") {
          return null;
        }
        return {
          boundingBox: async () => ({ width: 100, height: 20 }),
          isVisible: async () => true,
          dispose: async () => {},
        };
      },
    };

    await signupFlowTestExports.runChatgptSignup({
      page: asSignupPage(page),
      context: {
        email: "user@example.com",
        password: "",
        mailProvider: {
          getVerificationCode: async () => "123456",
        },
        mailboxAccount: { email: "user@example.com" },
      } as any,
      artifactsDir: "/tmp",
      timeoutMs: 1000,
      logger: asRunLogger(logger),
      stepResults: [] as any,
    }).catch(() => undefined);

    expect(info).not.toHaveBeenCalledWith(
      "步骤跳过: fill-verification-code",
      expect.objectContaining({ reason: "run-condition-not-met" }),
    );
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
