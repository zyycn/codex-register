import { clickVerificationResendButton, waitForVerificationCodeWithResend } from "../../../src/registration/automation/verification-code";
import type { AutomationIdentity, RunLogger } from "../../../src/registration/automation/automation.types";

const buildLogger = (): RunLogger => {
  const entries: RunLogger["entries"] = [];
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

const testGlobals = global as Record<string, unknown>;

const asVerificationPage = <T extends object>(page: T) => {
  return page as Parameters<typeof clickVerificationResendButton>[0];
};

const attachMailProvider = (
  context: AutomationIdentity,
  overrides: Pick<NonNullable<AutomationIdentity["mailProvider"]>, "getVerificationCode">,
) => {
  const mailProvider = {
    createInbox: jest.fn(),
    releaseInbox: jest.fn(async () => undefined),
    ...overrides,
  };
  context.mailProvider = mailProvider;
  return mailProvider;
};

describe("verification code wait helper", () => {
  it("prefers a real Playwright click for resend and ignores document-level email verification posts", async () => {
    const buildResponse = (url: string, resourceType: string, status: number) => ({
      url: () => url,
      status: () => status,
      request: () => ({
        method: () => "POST",
        resourceType: () => resourceType,
      }),
    });

    const page = {
      click: jest.fn(async () => undefined),
      waitForResponse: jest.fn(async (predicate: (response: ReturnType<typeof buildResponse>) => boolean) => {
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
      evaluate: jest.fn(async () => ""),
    };

    const result = await clickVerificationResendButton(asVerificationPage(page), 5000);

    expect(result).toEqual({
      clicked: true,
      confirmed: true,
      confirmation: "response_ok",
      status: 200,
      url: "https://auth.openai.com/api/accounts/email-otp/resend",
    });
    expect(page.click).toHaveBeenCalled();
    expect(page.waitForFunction).not.toHaveBeenCalled();
  });

  it("falls back to native element.click without mutating submit semantics", async () => {
    const originalDocument = testGlobals.document;
    const originalWindow = testGlobals.window;
    const originalHtmlButtonElement = testGlobals.HTMLButtonElement;
    const originalGetComputedStyle = testGlobals.getComputedStyle;

    class FakeButton {
      textContent = "重新发送";
      private attrs = new Map<string, string>();
      clickTypeHistory: string[] = [];
      disabled = false;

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

      getBoundingClientRect() {
        return { width: 120, height: 32 };
      }

      click() {
        this.clickTypeHistory.push(this.getAttribute("type") || "");
        return true;
      }
    }

    const resendButton = new FakeButton();
    testGlobals.document = {
      body: { innerText: "" },
      querySelectorAll: () => [resendButton],
    };
    testGlobals.window = {
      getComputedStyle: () => ({ visibility: "visible", display: "block" }),
    };
    testGlobals.HTMLButtonElement = FakeButton;
    testGlobals.getComputedStyle = () => ({ visibility: "visible", display: "block" });

    const buildResponse = (url: string, resourceType: string, status: number) => ({
      url: () => url,
      status: () => status,
      request: () => ({
        method: () => "POST",
        resourceType: () => resourceType,
      }),
    });

    const page = {
      evaluate: jest.fn(async <T, TArgs extends unknown[]>(fn: (...args: TArgs) => T, ...args: TArgs) => fn(...args)),
      waitForResponse: jest.fn(async (predicate: (response: ReturnType<typeof buildResponse>) => boolean) => {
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
      const result = await clickVerificationResendButton(asVerificationPage(page), 5000);

      expect(result).toEqual({
        clicked: true,
        confirmed: true,
        confirmation: "response_ok",
        status: 200,
        url: "https://auth.openai.com/api/accounts/email-otp/resend",
      });
      expect(resendButton.clickTypeHistory).toEqual([""]);
      expect(resendButton.getAttribute("type")).toBeNull();
      expect(page.waitForFunction).not.toHaveBeenCalled();
    } finally {
      testGlobals.document = originalDocument;
      testGlobals.window = originalWindow;
      testGlobals.HTMLButtonElement = originalHtmlButtonElement;
      testGlobals.getComputedStyle = originalGetComputedStyle;
    }
  });

  it("starts resending after 60 seconds and resolves when code arrives", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    let codeResolved = false;

    const codePromise = new Promise<string>((resolve) => {
      resolveCode = resolve;
    });
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(codePromise),
    });
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
      if (!codeResolved && currentTime >= 180000) {
        codeResolved = true;
        resolveCode?.("123456");
      }
    });

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 300000,
      resendAfterMs: 60000,
      now: () => currentTime,
      sleep,
      resendAction,
    });

    expect(code).toBe("123456");
    expect(resendAction).toHaveBeenCalledTimes(2);
    expect(context.verificationCode).toBe("123456");
    expect(sleep).toHaveBeenCalled();
  });

  it("times out after the configured mailbox wait without resend when no resend action is provided", async () => {
    let currentTime = 0;
    const context = buildContext();
    const mailProvider = attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    });
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        now: () => currentTime,
        sleep,
      }),
    ).rejects.toThrow("等待邮箱验证码超时");

    expect(currentTime).toBe(60000);
    expect(mailProvider.getVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      timeoutMs: 60000,
    }));
  });

  it("moves the mailbox time window forward after resend", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    let mailOptions: { notBeforeMs?: number | (() => number) } | null = null;
    const context = buildContext();
    const mailProvider = attachMailProvider(context, {
      getVerificationCode: jest.fn().mockImplementation((options) => {
        mailOptions = options;
        return new Promise<string>((resolve) => {
          resolveCode = resolve;
        });
      }),
    });
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
      if (typeof mailOptions?.notBeforeMs === "function" && mailOptions.notBeforeMs() >= 60000) {
        resolveCode?.("123457");
      }
    });

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 180000,
      resendAfterMs: 60000,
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

  it("uses the mail request timestamp for the first mailbox window", async () => {
    let currentTime = 10000;
    let mailOptions: { notBeforeMs?: number | (() => number) } | null = null;
    const context = buildContext();
    context.mailVerificationRequestedAtMs = 6000;
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockImplementation((options) => {
        mailOptions = options;
        return Promise.resolve("123459");
      }),
    });

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 300000,
      resendAfterMs: 60000,
      now: () => currentTime,
      sleep: jest.fn(async (timeoutMs: number) => {
        currentTime += timeoutMs;
      }),
    });

    const notBefore = Reflect.get(mailOptions ?? {}, "notBeforeMs");
    const notBeforeMs = typeof notBefore === "function" ? Number(notBefore()) : -1;
    expect(code).toBe("123459");
    expect(notBeforeMs).toBe(6000);
  });

  it("does not move the mailbox time window forward until resend is confirmed", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    let mailOptions: { notBeforeMs?: number | (() => number) } | null = null;
    let resendCalls = 0;
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockImplementation((options) => {
        mailOptions = options;
        return new Promise<string>((resolve) => {
          resolveCode = resolve;
        });
      }),
    });
    const resendAction = jest.fn().mockImplementation(async () => {
      resendCalls += 1;
      if (resendCalls === 1) {
        return { clicked: true, confirmed: false, confirmation: "click_only" };
      }
      return { clicked: true, confirmed: true, confirmation: "response_ok", status: 200, url: "https://auth.openai.com/email-verification" };
    });
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
      if (typeof mailOptions?.notBeforeMs === "function" && mailOptions.notBeforeMs() >= 120000) {
        resolveCode?.("123458");
      }
    });

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 180000,
      resendAfterMs: 60000,
      now: () => currentTime,
      sleep,
      resendAction,
    });

    expect(code).toBe("123458");
    expect(resendAction).toHaveBeenCalledTimes(2);
    const currentMailOptions = mailOptions ?? {};
    const notBefore = Reflect.get(currentMailOptions, "notBeforeMs");
    const notBeforeMs = typeof notBefore === "function" ? Number(notBefore()) : -1;
    expect(notBeforeMs).toBeGreaterThanOrEqual(120000);
  });

  it("does not rapidly re-click resend when the send is not yet confirmed", async () => {
    let currentTime = 0;
    let resendCalls = 0;
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    });
    const resendAction = jest.fn().mockImplementation(async () => {
      resendCalls += 1;
      return { clicked: true, confirmed: false, confirmation: "click_only" };
    });
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 195000,
        resendAfterMs: 60000,
        now: () => currentTime,
        sleep,
        resendAction,
      }),
    ).rejects.toThrow("等待邮箱验证码超时");

    expect(resendCalls).toBe(3);
  });

  it("fails after five minutes when no mail arrives", async () => {
    let currentTime = 0;
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    });
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 300000,
        resendAfterMs: 60000,
        now: () => currentTime,
        sleep,
        resendAction,
      }),
    ).rejects.toThrow("等待邮箱验证码超时");

    expect(resendAction).toHaveBeenCalledTimes(4);
  });

  it("recovers from an OpenAI error page while waiting for verification mail", async () => {
    let currentTime = 0;
    let resolveCode: ((value: string) => void) | null = null;
    const codePromise = new Promise<string>((resolve) => {
      resolveCode = resolve;
    });
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(codePromise),
    });
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const recoverPage = jest.fn().mockImplementation(async () => {
      resolveCode?.("654321");
    });
    const page = {
      title: jest.fn().mockResolvedValue("糟糕，出错了！ - OpenAI"),
      evaluate: jest.fn().mockResolvedValue(""),
      reload: jest.fn(),
      url: jest.fn().mockReturnValue("https://auth.openai.com/email-verification"),
    };
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 300000,
      resendAfterMs: 60000,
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
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(codePromise),
    });
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const page = {
      title: jest.fn().mockResolvedValue("糟糕，出错了！ - OpenAI"),
      evaluate: jest.fn().mockResolvedValue(""),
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

    const code = await waitForVerificationCodeWithResend({
      context,
      logger: buildLogger(),
      timeoutMs: 300000,
      resendAfterMs: 60000,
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
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    });
    const resendAction = jest.fn().mockResolvedValue(buildConfirmedResendResult());
    const page = {
      title: jest.fn().mockResolvedValue("糟糕，出错了！ - OpenAI"),
      evaluate: jest.fn().mockResolvedValue(""),
      reload: jest.fn(),
      url: jest.fn().mockReturnValue("https://auth.openai.com/email-verification"),
    };
    const sleep = jest.fn(async (timeoutMs: number) => {
      currentTime += timeoutMs;
    });

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 300000,
        resendAfterMs: 60000,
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
    const context = buildContext();
    attachMailProvider(context, {
      getVerificationCode: jest.fn().mockReturnValue(new Promise(() => {})),
    });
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

    await expect(
      waitForVerificationCodeWithResend({
        context,
        logger: buildLogger(),
        timeoutMs: 300000,
        resendAfterMs: 60000,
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
