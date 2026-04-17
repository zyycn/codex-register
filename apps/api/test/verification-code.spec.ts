import { clickVerificationResendButton, waitForVerificationCodeWithResend } from "../src/automation/verification-code";
import type { AutomationIdentity, RunLogger } from "../src/automation/automation.types";

const buildLogger = (): RunLogger => {
  const entries: any[] = [];
  const push = (level: string, message: string) => {
    entries.push({ timestamp: new Date().toISOString(), level, emoji: "", message, meta: {} });
  };

  return {
    entries,
    info: (message) => push("info", message),
    step: (message) => push("step", message),
    action: (message) => push("action", message),
    mail: (message) => push("mail", message),
    wait: (message) => push("wait", message),
    success: (message) => push("success", message),
    warn: (message) => push("warn", message),
    error: (message) => push("error", message),
  };
};

const buildContext = (): AutomationIdentity => ({
  email: "test@example.com",
  password: "Passw0rd!",
  firstName: "Test",
  lastName: "User",
  name: "Test User",
  birthdate: "1999-01-01",
  age: "25",
  mailboxAccount: { email: "mailbox@example.com" },
  mailProvider: null,
  mailOtpTimeoutMs: 0,
});

const buildConfirmedResendResult = () => ({
  clicked: true,
  confirmed: true,
  confirmation: "response_ok",
  status: 200,
  url: "https://auth.openai.com/api/accounts/email-otp/resend",
});

const buildMissingResendResult = () => ({
  clicked: false,
  confirmed: false,
  confirmation: "not_found",
  status: 0,
  url: "",
});

describe("verification code wait helper", () => {
  it("clicks resend safely and ignores document-level email verification posts", async () => {
    const originalDocument = (global as any).document;
    const originalWindow = (global as any).window;
    const originalMouseEvent = (global as any).MouseEvent;
    const originalHtmlButtonElement = (global as any).HTMLButtonElement;

    class FakeButton {
      textContent = "重新发送";
      private attrs = new Map<string, string>();
      dispatchTypeHistory: string[] = [];

      getAttribute(name: string) {
        return this.attrs.has(name) ? this.attrs.get(name)! : null;
      }

      setAttribute(name: string, value: string) {
        this.attrs.set(name, value);
      }

      removeAttribute(name: string) {
        this.attrs.delete(name);
      }

      hasAttribute(name: string) {
        return this.attrs.has(name);
      }

      dispatchEvent() {
        this.dispatchTypeHistory.push(this.getAttribute("type") || "");
        return true;
      }
    }

    const resendButton = new FakeButton();
    (global as any).document = {
      body: { innerText: "" },
      querySelectorAll: () => [resendButton],
    };
    (global as any).window = {};
    (global as any).MouseEvent = class FakeMouseEvent {
      constructor(public type: string, public init: any) {}
    };
    (global as any).HTMLButtonElement = FakeButton;

    const buildResponse = (url: string, resourceType: string, status: number) => ({
      url: () => url,
      status: () => status,
      request: () => ({
        method: () => "POST",
        resourceType: () => resourceType,
      }),
    });

    const page = {
      evaluate: jest.fn(async (fn: (...args: any[]) => any, ...args: any[]) => fn(...args)),
      waitForResponse: jest.fn(async (predicate: (response: any) => boolean) => {
        const documentPost = buildResponse("https://auth.openai.com/email-verification", "document", 405);
        if (predicate(documentPost)) {
          return documentPost;
        }
        const resendApi = buildResponse("https://auth.openai.com/api/accounts/email-otp/resend", "fetch", 200);
        if (predicate(resendApi)) {
          return resendApi;
        }
        return null;
      }),
      waitForFunction: jest.fn(),
    };

    try {
      const result = await clickVerificationResendButton(page, 5000);

      expect(result).toEqual({
        clicked: true,
        confirmed: true,
        confirmation: "response_ok",
        status: 200,
        url: "https://auth.openai.com/api/accounts/email-otp/resend",
      });
      expect(resendButton.dispatchTypeHistory).toEqual(["button"]);
      expect(resendButton.getAttribute("type")).toBeNull();
      expect(page.waitForFunction).not.toHaveBeenCalled();
    } finally {
      (global as any).document = originalDocument;
      (global as any).window = originalWindow;
      (global as any).MouseEvent = originalMouseEvent;
      (global as any).HTMLButtonElement = originalHtmlButtonElement;
    }
  });

  it("starts resending after 30 seconds and resolves when code arrives", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    let codeResolved = false;

    const codePromise = new Promise<string>((resolve) => {
      resolveCode = resolve;
    });
    const mailProvider = {
      getVerificationCode: jest.fn().mockReturnValue(codePromise),
    };
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
      if (!codeResolved && currentTime >= 90000) {
        codeResolved = true;
        resolveCode?.("123456");
      }
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 300000,
      resendAfterMs: 30000,
      now: () => currentTime,
      sleep,
      resendAction,
    });

    expect(code).toBe("123456");
    expect(resendAction).toHaveBeenCalledTimes(2);
    expect(context.verificationCode).toBe("123456");
    expect(sleep).toHaveBeenCalled();
  });

  it("moves the mailbox time window forward after resend", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    let mailOptions: any = null;
    const mailProvider = {
      getVerificationCode: jest.fn().mockImplementation((options: any) => {
        mailOptions = options;
        return new Promise<string>((resolve) => {
          resolveCode = resolve;
        });
      }),
    };
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
      if (mailOptions?.notBeforeMs?.() >= 30000) {
        resolveCode?.("123457");
      }
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 120000,
      resendAfterMs: 30000,
      now: () => currentTime,
      sleep,
      resendAction,
    });

    expect(code).toBe("123457");
    expect(mailProvider.getVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      subjectAllowPatterns: expect.any(Array),
      subjectIgnorePatterns: expect.any(Array),
      notBeforeMs: expect.any(Function),
    }));
    expect(resendAction).toHaveBeenCalled();
  });

  it("does not move the mailbox time window forward until resend is confirmed", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    let mailOptions: any = null;
    let resendCalls = 0;
    const mailProvider = {
      getVerificationCode: jest.fn().mockImplementation((options: any) => {
        mailOptions = options;
        return new Promise<string>((resolve) => {
          resolveCode = resolve;
        });
      }),
    };
    const resendAction = jest.fn().mockImplementation(async () => {
      resendCalls += 1;
      if (resendCalls === 1) {
        return { clicked: true, confirmed: false, confirmation: "click_only" };
      }
      return { clicked: true, confirmed: true, confirmation: "response_ok", status: 200, url: "https://auth.openai.com/email-verification" };
    });
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
      if (mailOptions?.notBeforeMs?.() >= 60000) {
        resolveCode?.("123458");
      }
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 120000,
      resendAfterMs: 30000,
      now: () => currentTime,
      sleep,
      resendAction,
    });

    expect(code).toBe("123458");
    expect(resendAction).toHaveBeenCalledTimes(2);
    expect(mailOptions.notBeforeMs()).toBeGreaterThanOrEqual(60000);
  });

  it("does not rapidly re-click resend when the send is not yet confirmed", async () => {
    let currentTime = 0;
    let resendCalls = 0;
    const mailProvider = {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    };
    const resendAction = jest.fn().mockImplementation(async () => {
      resendCalls += 1;
      return { clicked: true, confirmed: false, confirmation: "click_only" };
    });
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 95000,
        resendAfterMs: 30000,
        now: () => currentTime,
        sleep,
        resendAction,
      }),
    ).rejects.toThrow("等待邮箱验证码超时");

    expect(resendCalls).toBe(3);
  });

  it("fails after five minutes when no mail arrives", async () => {
    let currentTime = 0;
    const mailProvider = {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    };
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 300000,
        resendAfterMs: 30000,
        now: () => currentTime,
        sleep,
        resendAction,
      }),
    ).rejects.toThrow("等待邮箱验证码超时");

    expect(resendAction).toHaveBeenCalledTimes(9);
  });

  it("recovers from an OpenAI error page while waiting for verification mail", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    const codePromise = new Promise<string>((resolve) => {
      resolveCode = resolve;
    });
    const mailProvider = {
      getVerificationCode: jest.fn().mockReturnValue(codePromise),
    };
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const recoverPage = jest.fn().mockImplementation(async () => {
      resolveCode?.("654321");
    });
    const page = {
      title: jest.fn().mockResolvedValue("糟糕，出错了！ - OpenAI"),
      evaluate: jest.fn(),
      reload: jest.fn(),
      url: jest.fn().mockReturnValue("https://auth.openai.com/email-verification"),
    };
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 300000,
      resendAfterMs: 30000,
      page,
      recoverPage,
      resendAction,
      now: () => currentTime,
      sleep,
    });

    expect(code).toBe("654321");
    expect(recoverPage).toHaveBeenCalledTimes(1);
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(resendAction).toHaveBeenCalledTimes(1);
  });

  it("can recover from an OpenAI error page more than once while waiting", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    let recoverCount = 0;
    const codePromise = new Promise<string>((resolve) => {
      resolveCode = resolve;
    });
    const mailProvider = {
      getVerificationCode: jest.fn().mockReturnValue(codePromise),
    };
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const page = {
      title: jest.fn().mockResolvedValue("糟糕，出错了！ - OpenAI"),
      evaluate: jest.fn(),
      reload: jest.fn(),
      url: jest.fn().mockReturnValue("https://auth.openai.com/email-verification"),
    };
    const recoverPage = jest.fn().mockImplementation(async () => {
      recoverCount += 1;
      if (recoverCount >= 2) {
        resolveCode?.("654322");
      }
    });
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 300000,
      resendAfterMs: 30000,
      page,
      recoverPage,
      resendAction,
      now: () => currentTime,
      sleep,
    });

    expect(code).toBe("654322");
    expect(page.reload).toHaveBeenCalledTimes(2);
    expect(recoverPage).toHaveBeenCalledTimes(2);
    expect(resendAction).toHaveBeenCalledTimes(2);
  });

  it("stops after the third consecutive error page recovery", async () => {
    let currentTime = 0;
    const mailProvider = {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    };
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const page = {
      title: jest.fn().mockResolvedValue("糟糕，出错了！ - OpenAI"),
      evaluate: jest.fn(),
      reload: jest.fn(),
      url: jest.fn().mockReturnValue("https://auth.openai.com/email-verification"),
    };
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 300000,
        resendAfterMs: 30000,
        page,
        resendAction,
        now: () => currentTime,
        sleep,
      }),
    ).rejects.toThrow("验证码页连续 3 次进入错误页");

    expect(page.reload).toHaveBeenCalledTimes(3);
    expect(resendAction).toHaveBeenCalledTimes(3);
  });

  it("fails fast when recovery cannot find otp input or resend button repeatedly", async () => {
    let currentTime = 0;
    const mailProvider = {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    };
    const resendAction = jest.fn().mockResolvedValue(buildMissingResendResult());
    const page = {
      title: jest.fn().mockResolvedValue("糟糕，出错了！ - OpenAI"),
      evaluate: jest.fn().mockResolvedValue(""),
      reload: jest.fn().mockResolvedValue(undefined),
      url: jest.fn().mockReturnValue("https://auth.openai.com/email-verification"),
      $: jest.fn().mockResolvedValue(null),
    };
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += Math.max(timeoutMs, 5000);
    });

    const context = buildContext();
    context.mailProvider = mailProvider as any;

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 300000,
        resendAfterMs: 30000,
        page,
        resendAction,
        now: () => currentTime,
        sleep,
      }),
    ).rejects.toThrow("otp_page_unrecoverable");

    expect(page.reload).toHaveBeenCalledTimes(3);
    expect(resendAction).toHaveBeenCalledTimes(3);
  });
});
