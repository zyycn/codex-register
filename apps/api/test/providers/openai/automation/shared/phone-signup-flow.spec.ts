import { __test__ as phoneSignupTestExports } from "../../../../../src/providers/openai/automation/shared/phone-signup-flow";
import type { RunLogger } from "../../../../../src/registration/automation/automation.types";

const logger = {
  entries: [],
  info: jest.fn(),
  step: jest.fn(),
  action: jest.fn(),
  mail: jest.fn(),
  wait: jest.fn(),
  success: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
} as unknown as RunLogger;

describe("phone signup flow", () => {
  it("requires an SMS broker before touching the page", async () => {
    await expect(phoneSignupTestExports.runChatgptPhoneSignupFlow({
      page: {} as any,
      context: {
        password: "GxPassword!2",
        smsActivationBroker: null,
      } as any,
      artifactsDir: "/tmp",
      timeoutMs: 1000,
      logger,
      stepResults: [],
    })).rejects.toThrow("手机号优先注册需要启用 SMS provider");
  });

  it("classifies rejected phone numbers", () => {
    expect(phoneSignupTestExports.classifyPhoneSignupText(
      "Oops, an error occurred! Route Error (400 Invalid content type: text/html; charset=UTF-8)",
    )).toBe("phone_signup_route_error");
    expect(phoneSignupTestExports.classifyPhoneSignupText("phone_max_usage_exceeded")).toBe("phone_max_usage_exceeded");
    expect(phoneSignupTestExports.classifyPhoneSignupText("与此电话号码相关联的账户已存在")).toBe("phone_account_already_exists");
    expect(phoneSignupTestExports.classifyPhoneSignupText("Incorrect phone number or password")).toBe("phone_account_already_exists");
    expect(phoneSignupTestExports.classifyPhoneSignupText("We've found a passkey or security key for your account")).toBe("phone_account_already_exists");
    expect(phoneSignupTestExports.classifyPhoneSignupText(
      "You can't log in or sign up with this phone number. Use your email address or another method.",
    )).toBe("phone_account_already_exists");
    expect(phoneSignupTestExports.isPhoneSignupExistingAccountChallengeUrl(
      "https://auth.openai.com/auth_challenge/passkey",
    )).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupExistingAccountChallengeUrl(
      "https://auth.openai.com/log-in?error=phone_account_conflict",
    )).toBe(true);
    expect(phoneSignupTestExports.classifyPhoneSignupText("invalid phone number")).toBe("phone_number_invalid");
    expect(phoneSignupTestExports.classifyPhoneSignupText("无法向此电话号码发送文本消息")).toBe("phone_code_send_unavailable");
    expect(phoneSignupTestExports.classifyPhoneSignupText("cannot send a code to this phone number")).toBe("phone_code_send_unavailable");
    expect(phoneSignupTestExports.classifyPhoneSignupText("验证码错误，请重试")).toBe("phone_code_invalid");
    expect(phoneSignupTestExports.isReplacementReason("phone_account_already_exists" as any)).toBe(false);
  });

  it("does not reject a transient login-password route before it stabilizes", async () => {
    jest.useFakeTimers();
    const startedAt = Date.now();
    const localLogger = {
      ...logger,
      wait: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => Date.now() - startedAt < 2500
        ? "https://auth.openai.com/log-in/password"
        : "https://auth.openai.com/create-account/password"),
      evaluate: jest.fn(async (_callback: unknown, payload?: string | number) => {
        if (typeof payload === "string") {
          return payload.includes("current-password") || payload.includes("new-password");
        }
        return "Enter your password Phone number";
      }),
    };

    try {
      const transition = phoneSignupTestExports.waitForPhonePasswordStep(
        page as any,
        15000,
        localLogger,
      );
      await jest.advanceTimersByTimeAsync(5000);
      await expect(transition).resolves.toBeUndefined();

      expect(localLogger.wait).toHaveBeenCalledWith(
        "Cloudflare 放行后进入手机号登录密码页，等待稳定确认",
        expect.objectContaining({
          requiredStablePasses: 3,
          requiredStableMs: 10000,
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("rejects a passkey challenge immediately so the next browser can use a new phone", async () => {
    const page = {
      url: jest.fn().mockReturnValue("https://auth.openai.com/auth_challenge/passkey"),
      evaluate: jest.fn().mockResolvedValue(""),
    };

    await expect(phoneSignupTestExports.waitForPhonePasswordStep(
      page as any,
      15000,
      logger,
    )).rejects.toThrow("phone_account_already_exists");

    expect(page.evaluate).toHaveBeenCalledTimes(1);
  });

  it("rejects a phone-account-conflict route immediately so the current number is not replayed", async () => {
    const page = {
      url: jest.fn().mockReturnValue("https://auth.openai.com/log-in?error=phone_account_conflict"),
      evaluate: jest.fn().mockResolvedValue(
        "You can't log in or sign up with this phone number. Use your email address or another method.",
      ),
    };

    await expect(phoneSignupTestExports.waitForPhonePasswordStep(
      page as any,
      15000,
      logger,
    )).rejects.toThrow("phone_account_already_exists");

    expect(page.evaluate).toHaveBeenCalledTimes(1);
  });

  it("classifies a stable login-password page as an existing phone account", async () => {
    jest.useFakeTimers();
    const localLogger = {
      ...logger,
      wait: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://auth.openai.com/log-in/password"),
      evaluate: jest.fn(async (_callback: unknown, payload?: string | number) => {
        if (typeof payload === "string") {
          return payload.includes("current-password");
        }
        return "Enter your password Phone number";
      }),
    };

    try {
      let settled = false;
      const transition = phoneSignupTestExports.waitForPhonePasswordStep(
        page as any,
        15000,
        localLogger,
      );
      void transition.then(
        () => { settled = true; },
        () => { settled = true; },
      );

      await jest.advanceTimersByTimeAsync(9500);
      expect(settled).toBe(false);

      await jest.advanceTimersByTimeAsync(1000);
      await expect(transition).rejects.toThrow("phone_account_already_exists");
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not classify a late login-password transition before the stable window", async () => {
    let urlChecks = 0;
    const localLogger = {
      ...logger,
      wait: jest.fn(),
      success: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => {
        urlChecks += 1;
        return urlChecks <= 3
          ? "https://auth.openai.com/create-account/password"
          : "https://auth.openai.com/log-in/password";
      }),
      evaluate: jest.fn(async (_callback: unknown, payload?: string | number) => {
        if (typeof payload === "string") {
          return payload.includes("password");
        }
        return "Enter your password Phone number";
      }),
    };

    await expect(phoneSignupTestExports.waitForPhonePasswordStep(
      page as any,
      1000,
      localLogger,
    )).rejects.toThrow("登录密码页未稳定确认");

    expect(localLogger.success).not.toHaveBeenCalledWith(
      "手机号优先注册创建密码页已稳定",
      expect.anything(),
    );
  });

  it("captures the critical password submission response without matching telemetry", async () => {
    const telemetryResponse = {
      url: () => "https://auth.openai.com/awe/api/v2/rum",
    };
    const registerResponse = {
      url: () => "https://auth.openai.com/api/accounts/user/register",
      status: () => 403,
      headers: () => ({ "content-type": "text/html; charset=UTF-8" }),
    };
    const page = {
      waitForResponse: jest.fn(async (predicate: (response: any) => boolean) => {
        expect(predicate(telemetryResponse)).toBe(false);
        expect(predicate(registerResponse)).toBe(true);
        return registerResponse;
      }),
    };

    await expect(phoneSignupTestExports.waitForPhonePasswordSubmissionResponse(
      page as any,
      1000,
    )).resolves.toEqual({
      status: 403,
      path: "/api/accounts/user/register",
      contentType: "text/html; charset=UTF-8",
    });
  });

  it("recognizes localized phone submit labels after the number is filled", () => {
    expect(phoneSignupTestExports.isPhoneSignupSubmitText("使用电话号码继续")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupSubmitText("使用电话号码继续 使用电话号码继续")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupSubmitText("Continue with phone number")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupSubmitText("Continue with email")).toBe(false);
  });

  it("checks Cloudflare before accepting a visible homepage phone input", async () => {
    jest.useFakeTimers();
    let challengeChecks = 0;
    let selectorChecks = 0;
    const localLogger = {
      ...logger,
      warn: jest.fn(),
      success: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      url: () => "https://chatgpt.com/",
      frames: () => [],
      waitForLoadState: jest.fn(async () => undefined),
      evaluate: jest.fn(async (callback: unknown) => {
        const source = String(callback);
        if (source.includes("hasTurnstileResponse")) {
          challengeChecks += 1;
          return challengeChecks === 1 ? "challenge" : "interactive";
        }
        if (source.includes("pendingStylesheetCount")) {
          return {
            url: "https://chatgpt.com/",
            readyState: "complete",
            fontsLoaded: true,
            pendingStylesheetCount: 0,
            pendingImageCount: 0,
            resourcesReady: true,
            control: "phone-input",
            controlText: "",
            signature: "https://chatgpt.com/|phone-input|796|500|340|52",
          };
        }
        if (source.includes("targetSelector")) {
          selectorChecks += 1;
          return true;
        }
        return undefined;
      }),
    };

    try {
      const entryPromise = phoneSignupTestExports.ensurePhoneSignupEntry(page as any, 10000, localLogger);
      await jest.advanceTimersByTimeAsync(7000);
      await expect(entryPromise).resolves.toBeUndefined();

      expect(challengeChecks).toBeGreaterThan(0);
      expect(selectorChecks).toBeGreaterThan(0);
      expect(localLogger.warn).toHaveBeenCalledWith(
        "PhoneSignup 首页资源 触发 Cloudflare 验证",
        expect.any(Object),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("waits for critical homepage resources and a stable action control", async () => {
    jest.useFakeTimers();
    let readinessChecks = 0;
    const localLogger = {
      ...logger,
      wait: jest.fn(),
      success: jest.fn(),
      warn: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://chatgpt.com/"),
      frames: jest.fn(() => []),
      waitForLoadState: jest.fn(async () => undefined),
      evaluate: jest.fn(async (callback: unknown) => {
        const source = String(callback);
        if (source.includes("hasTurnstileResponse")) {
          return "interactive";
        }
        if (!source.includes("pendingStylesheetCount")) {
          return undefined;
        }
        readinessChecks += 1;
        if (readinessChecks === 1) {
          return {
            url: "https://chatgpt.com/",
            readyState: "interactive",
            fontsLoaded: false,
            pendingStylesheetCount: 1,
            pendingImageCount: 1,
            resourcesReady: false,
            control: "signup-entry",
            controlText: "sign up for free",
            signature: "loading",
          };
        }
        const signature = readinessChecks === 2
          ? "signup-moving"
          : "signup-stable";
        return {
          url: "https://chatgpt.com/",
          readyState: "complete",
          fontsLoaded: true,
          pendingStylesheetCount: 0,
          pendingImageCount: 0,
          resourcesReady: true,
          control: "signup-entry",
          controlText: "sign up for free",
          signature,
        };
      }),
    };

    try {
      const readinessPromise = phoneSignupTestExports.waitForPhoneSignupHomepageReady(
        page as any,
        Date.now() + 10000,
        localLogger,
      );
      await jest.advanceTimersByTimeAsync(7000);
      await expect(readinessPromise).resolves.toEqual(expect.objectContaining({
        resourcesReady: true,
        control: "signup-entry",
        signature: "signup-stable",
      }));

      expect(readinessChecks).toBeGreaterThanOrEqual(5);
      expect(page.waitForLoadState).toHaveBeenCalledWith("load", expect.any(Object));
      expect(localLogger.wait).toHaveBeenCalledWith(
        "手机号优先注册：首页表单已稳定，继续观察迟到的 Cloudflare 验证",
        expect.objectContaining({ remainingMs: expect.any(Number) }),
      );
      expect(localLogger.success).toHaveBeenCalledWith(
        "手机号优先注册：首页资源与表单入口已稳定",
        expect.objectContaining({
          stablePasses: expect.any(Number),
          stableForMs: expect.any(Number),
          cloudflareObservationMs: 5000,
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not click the homepage signup action until readiness is stable", async () => {
    jest.useFakeTimers();
    let readinessChecks = 0;
    let phoneInputVisible = false;
    const mouseClick = jest.fn(async () => {
      expect(readinessChecks).toBeGreaterThanOrEqual(5);
      phoneInputVisible = true;
    });
    const localLogger = {
      entries: [],
      info: jest.fn(),
      step: jest.fn(),
      action: jest.fn(),
      mail: jest.fn(),
      wait: jest.fn(),
      success: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://chatgpt.com/"),
      frames: jest.fn(() => []),
      mouse: { click: mouseClick },
      waitForLoadState: jest.fn(async () => undefined),
      evaluate: jest.fn(async (callback: unknown, payload?: string | string[]) => {
        const source = String(callback);
        if (source.includes("hasTurnstileResponse")) {
          return "interactive";
        }
        if (source.includes("pendingStylesheetCount")) {
          readinessChecks += 1;
          if (readinessChecks === 1) {
            return {
              url: "https://chatgpt.com/",
              readyState: "interactive",
              fontsLoaded: false,
              pendingStylesheetCount: 1,
              pendingImageCount: 0,
              resourcesReady: false,
              control: "signup-entry",
              controlText: "sign up for free",
              signature: "loading",
            };
          }
          const signature = readinessChecks === 2
            ? "signup-moving"
            : "signup-stable";
          return {
            url: "https://chatgpt.com/",
            readyState: "complete",
            fontsLoaded: true,
            pendingStylesheetCount: 0,
            pendingImageCount: 0,
            resourcesReady: true,
            control: "signup-entry",
            controlText: "sign up for free",
            signature,
          };
        }
        if (source.includes("targetSelector")) {
          return phoneInputVisible;
        }
        if (source.includes("normalizedPatterns")) {
          const patterns = Array.isArray(payload) ? payload : [];
          if (!patterns.some(pattern => pattern === "sign up")) {
            return null;
          }
          return {
            x: 1508,
            y: 26,
            width: 122,
            height: 36,
            text: "sign up for free",
            action: "",
            tagName: "button",
          };
        }
        return undefined;
      }),
    };

    try {
      const entryPromise = phoneSignupTestExports.ensurePhoneSignupEntry(
        page as any,
        10000,
        localLogger,
      );
      await jest.advanceTimersByTimeAsync(10000);
      await expect(entryPromise).resolves.toBeUndefined();

      expect(readinessChecks).toBeGreaterThanOrEqual(5);
      expect(mouseClick).toHaveBeenCalledTimes(1);
      expect(localLogger.info).toHaveBeenCalledWith(
        "手机号优先注册：点击页面入口",
        expect.objectContaining({
          target: expect.objectContaining({ text: "sign up for free" }),
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("clicks the localized phone action even when it is not a standard submit control", async () => {
    const mouseClick = jest.fn().mockResolvedValue(undefined);
    const page = {
      __flowDelayMs: 1,
      frames: jest.fn().mockReturnValue([]),
      mouse: { click: mouseClick },
      url: jest.fn().mockReturnValue("https://chatgpt.com/"),
      waitForLoadState: jest.fn().mockResolvedValue(undefined),
      evaluate: jest.fn(async (callback: unknown, payload?: {
        fieldSelectors?: string[];
      }) => {
        const source = String(callback);
        if (source.includes("hasTurnstileResponse")) {
          return "interactive";
        }
        if (source.includes("fieldScopes")) {
          expect(payload?.fieldSelectors).toEqual([]);
          return {
            candidates: [{
              x: 796,
              y: 629,
              width: 364,
              height: 48,
              text: "使用电话号码继续",
              value: "",
              name: "",
              type: "button",
              tagName: "button",
              isExplicitSubmit: false,
              matchesFieldScope: false,
              reason: "",
            }],
            hasFieldScope: false,
          };
        }
        return undefined;
      }),
    };

    await expect(phoneSignupTestExports.clickSubmitExact(
      page as any,
      ["phone_number"],
      1000,
      logger,
      "Signup 手机号提交",
    )).resolves.toBeUndefined();

    expect(mouseClick).toHaveBeenCalledWith(796, 629, expect.objectContaining({ delay: expect.any(Number) }));
    expect(logger.info).toHaveBeenCalledWith("Signup 手机号提交 已点击提交按钮", expect.objectContaining({
      reason: "primary-text",
      text: "使用电话号码继续",
    }));
  });

  it("submits within the active phone dialog instead of the homepage signup button", async () => {
    const mouseClick = jest.fn().mockResolvedValue(undefined);
    const localLogger = {
      ...logger,
      info: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      frames: jest.fn().mockReturnValue([]),
      mouse: { click: mouseClick },
      url: jest.fn().mockReturnValue("https://chatgpt.com/"),
      waitForLoadState: jest.fn().mockResolvedValue(undefined),
      evaluate: jest.fn(async (callback: unknown, payload?: {
        fieldSelectors?: string[];
      }) => {
        const source = String(callback);
        if (source.includes("hasTurnstileResponse")) {
          return "interactive";
        }
        if (source.includes("fieldScopes")) {
          expect(payload?.fieldSelectors).toEqual(["input[type='tel']"]);
          return {
            candidates: [
              {
                x: 1508,
                y: 26,
                width: 122,
                height: 36,
                text: "sign up for free",
                value: "",
                name: "",
                type: "submit",
                tagName: "button",
                isExplicitSubmit: false,
                matchesFieldScope: false,
                reason: "",
              },
              {
                x: 796,
                y: 686,
                width: 338,
                height: 50,
                text: "continue",
                value: "",
                name: "",
                type: "submit",
                tagName: "button",
                isExplicitSubmit: false,
                matchesFieldScope: true,
                reason: "",
              },
            ],
            hasFieldScope: true,
          };
        }
        return undefined;
      }),
    };

    await expect(phoneSignupTestExports.clickSubmitExact(
      page as any,
      ["phone_number"],
      1000,
      localLogger,
      "Signup 手机号提交",
      ["input[type='tel']"],
    )).resolves.toBeUndefined();

    expect(mouseClick).toHaveBeenCalledWith(796, 686, expect.objectContaining({ delay: expect.any(Number) }));
    expect(mouseClick).not.toHaveBeenCalledWith(1508, 26, expect.anything());
    expect(localLogger.info).toHaveBeenCalledWith("Signup 手机号提交 已点击提交按钮", expect.objectContaining({
      reason: "primary-text",
      text: "continue",
    }));
  });

  it("closes a stable blank ChatGPT auth dialog with a real mouse click", async () => {
    const mouseClick = jest.fn().mockResolvedValue(undefined);
    const localLogger = {
      ...logger,
      warn: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      __flowDelayMs: 1,
      mouse: { click: mouseClick },
      url: jest.fn().mockReturnValue("https://chatgpt.com/"),
      waitForLoadState: jest.fn().mockResolvedValue(undefined),
      evaluate: jest.fn(async (callback: unknown) => {
        if (String(callback).includes("const dialogs")) {
          return {
            x: 962,
            y: 385,
            width: 40,
            height: 40,
            ariaLabel: "关闭",
            dialogWidth: 390,
            dialogHeight: 52,
          };
        }
        return undefined;
      }),
    };

    await expect(phoneSignupTestExports.closeBlankPhoneSignupDialog(
      page as any,
      localLogger,
    )).resolves.toBe(true);

    expect(mouseClick).toHaveBeenCalledWith(962, 385, expect.objectContaining({ delay: expect.any(Number) }));
    expect(localLogger.warn).toHaveBeenCalledWith(
      "手机号优先注册：空白登录弹窗已关闭，准备重新打开注册入口",
      expect.objectContaining({
        closeLabel: "关闭",
        dialogWidth: 390,
        dialogHeight: 52,
      }),
    );
  });

  it("remembers the successful signup phone for OAuth session recovery", () => {
    const context = {} as any;

    phoneSignupTestExports.rememberPhoneSignupCredential(context, {
      activationId: "act-recovery",
      phoneNumber: "14303075895",
      countryIso: "US",
      countryDialCode: "1",
      isNewActivation: true,
      requestedAnotherSms: false,
      round: 1,
      waitForVerificationCode: jest.fn(),
    });

    expect(context.phoneSignupCredential).toEqual({
      phoneNumber: "+14303075895",
      countryIso: "US",
      countryDialCode: "1",
    });
    expect(context.oauthRestartReplayEligible).toBe(true);
  });

  it("cancels the activation on SMS timeout when no phone retry remains", async () => {
    const broker = {
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      releaseAttempt: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationForReplacement: jest.fn().mockResolvedValue(undefined),
      discardCurrentActivationIfUnused: jest.fn().mockResolvedValue(true),
      markAsFailed: jest.fn().mockResolvedValue(undefined),
      completeCurrentActivation: jest.fn().mockResolvedValue("done"),
    };
    const page = {
      evaluate: jest.fn().mockResolvedValue(""),
      url: jest.fn().mockReturnValue("https://auth.openai.com/contact-verification"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context: { smsActivationBroker: broker } as any,
      lease: {
        activationId: "act-1",
        phoneNumber: "46739228226",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
      error: new Error("waiting for sms timeout"),
      smsCodeReceived: false,
      logger,
    })).resolves.toBeNull();

    expect(phoneSignupTestExports.maxPhoneAttempts).toBe(3);
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_signup_sms_timeout");
    expect(broker.discardCurrentActivationIfUnused).not.toHaveBeenCalled();
    expect(broker.discardCurrentActivationForReplacement).not.toHaveBeenCalled();
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(broker.completeCurrentActivation).not.toHaveBeenCalled();
  });

  it("reuses the current activation after a non-SMS-timeout page error", async () => {
    const broker = {
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      releaseUnusedAttempt: jest.fn().mockResolvedValue(undefined),
    };
    const context = { smsActivationBroker: broker } as any;
    const page = {
      evaluate: jest.fn().mockResolvedValue(""),
      url: jest.fn().mockReturnValue("https://chatgpt.com/"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context,
      lease: {
        activationId: "act-4",
        phoneNumber: "14172605845",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
      error: new Error("手机号提交后未进入创建密码页: https://chatgpt.com/"),
      smsCodeReceived: false,
      allowPhoneReplacementRetry: true,
      logger,
    })).resolves.toBe("restart-reuse-current-phone");

    expect(context.reservedSmsActivation).toEqual(expect.objectContaining({
      activationId: "act-4",
      phoneNumber: "14172605845",
      isNewActivation: false,
      reusedExisting: true,
    }));
    expect(broker.releaseUnusedAttempt).not.toHaveBeenCalled();
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
  });

  it("does not replace the phone number after an SMS code has been received", async () => {
    const broker = {
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
      releaseAttempt: jest.fn().mockResolvedValue(undefined),
    };
    const page = {
      evaluate: jest.fn().mockResolvedValue(""),
      url: jest.fn().mockReturnValue("https://auth.openai.com/contact-verification"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context: { smsActivationBroker: broker } as any,
      lease: {
        activationId: "act-5",
        phoneNumber: "14172605845",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
      error: new Error("验证码提交后页面停滞"),
      smsCodeReceived: true,
      allowPhoneReplacementRetry: true,
      logger,
    })).resolves.toBeNull();

    expect(broker.releaseAttempt).toHaveBeenCalledTimes(1);
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
  });

  it("cancels the phone attempt when the page says SMS cannot be sent", async () => {
    const broker = {
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
    };
    const page = {
      evaluate: jest.fn().mockResolvedValue("无法向此电话号码发送文本消息"),
      url: jest.fn().mockReturnValue("https://auth.openai.com/contact-verification"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context: { smsActivationBroker: broker } as any,
      lease: {
        activationId: "act-2",
        phoneNumber: "12284464996",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
      error: new Error("手机号优先注册短信等待期间页面失败"),
      smsCodeReceived: false,
      logger,
    })).resolves.toBeNull();

    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_code_send_unavailable");
  });

  it("replaces a phone immediately when OpenAI routes to a passkey challenge", async () => {
    const broker = {
      blockCurrentActivation: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
    };
    const localLogger = {
      ...logger,
      warn: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      evaluate: jest.fn().mockResolvedValue(""),
      url: jest.fn().mockReturnValue("https://auth.openai.com/auth_challenge/passkey"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context: { smsActivationBroker: broker } as any,
      lease: {
        activationId: "act-passkey",
        phoneNumber: "14172605845",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
      error: new Error("手机号提交后进入账号安全验证"),
      smsCodeReceived: false,
      allowPhoneReplacementRetry: true,
      logger: localLogger,
    })).resolves.toBe("retry-with-new-phone");

    expect(broker.blockCurrentActivation).toHaveBeenCalledWith("phone_account_already_exists");
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
    expect(localLogger.warn).toHaveBeenCalledWith(
      "手机号优先注册验证码获取前失败，准备在当前浏览器换号重试",
      expect.objectContaining({
        activationId: "act-passkey",
        reason: "phone_account_already_exists",
      }),
    );
  });

  it("uses browser restart only when the current-session entry recovery fails", async () => {
    const localLogger = {
      ...logger,
      info: jest.fn(),
      warn: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      url: jest.fn().mockReturnValue("https://auth.openai.com/log-in/password"),
      goto: jest.fn().mockRejectedValue(new Error("navigation failed")),
    };

    await expect(phoneSignupTestExports.recoverPhoneSignupEntryForReplacement(
      page as any,
      1000,
      localLogger,
    )).resolves.toBe(false);

    expect(page.goto).toHaveBeenCalledWith("https://chatgpt.com/", expect.objectContaining({
      waitUntil: "domcontentloaded",
    }));
    expect(localLogger.warn).toHaveBeenCalledWith(
      "手机号优先注册：当前浏览器入口恢复失败，改为重启浏览器换号",
      expect.objectContaining({ message: "navigation failed" }),
    );
  });

  it("stops after the third existing-account phone without claiming another replacement", async () => {
    const broker = {
      blockCurrentActivation: jest.fn().mockResolvedValue(undefined),
    };
    const warn = jest.fn();
    const localLogger = {
      ...logger,
      warn,
    } as unknown as RunLogger;
    const page = {
      evaluate: jest.fn().mockResolvedValue("Enter your password Phone number"),
      url: jest.fn().mockReturnValue("https://auth.openai.com/log-in/password"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context: { smsActivationBroker: broker } as any,
      lease: {
        activationId: "act-third",
        phoneNumber: "14172605846",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
      error: new Error("phone_account_already_exists"),
      smsCodeReceived: false,
      allowPhoneReplacementRetry: false,
      logger: localLogger,
    })).resolves.toBeNull();

    expect(broker.blockCurrentActivation).toHaveBeenCalledWith("phone_account_already_exists");
    expect(localLogger.warn).toHaveBeenCalledWith(
      "手机号优先注册判定该手机号已有账号，已达到 3 个号码尝试上限，终止任务",
      expect.objectContaining({ activationId: "act-third" }),
    );
    expect(warn.mock.calls.map(call => call[0])).not.toContain(
      "手机号优先注册验证码获取前失败，准备重启浏览器并换号重试",
    );
  });

  it("preserves the activation silently when the run is stopped", async () => {
    const broker = {
      releaseAttempt: jest.fn().mockResolvedValue(undefined),
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
    };
    const context = { smsActivationBroker: broker } as any;
    const localLogger = {
      ...logger,
      warn: jest.fn(),
    } as unknown as RunLogger;
    const page = {
      evaluate: jest.fn().mockResolvedValue(""),
      url: jest.fn().mockReturnValue("https://auth.openai.com/contact-verification"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context,
      lease: {
        activationId: "act-stopped",
        phoneNumber: "14172605847",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode: jest.fn(),
      },
      error: new Error("任务已停止"),
      smsCodeReceived: false,
      allowPhoneReplacementRetry: true,
      logger: localLogger,
    })).resolves.toBeNull();

    expect(context.reservedSmsActivation).toEqual(expect.objectContaining({
      activationId: "act-stopped",
      isNewActivation: false,
      reusedExisting: true,
    }));
    expect(page.evaluate).not.toHaveBeenCalled();
    expect(broker.releaseAttempt).not.toHaveBeenCalled();
    expect(broker.discardAndCancelCurrentActivation).not.toHaveBeenCalled();
    expect(localLogger.warn).not.toHaveBeenCalled();
  });

  it("resends once after 60s during the first phone signup SMS wait", async () => {
    const waitForVerificationCode = jest.fn(async () => ({
      code: "123456",
      source: "test",
    }));
    const page = {
      evaluate: jest.fn().mockResolvedValue(""),
      url: jest.fn().mockReturnValue("https://auth.openai.com/contact-verification"),
    };

    await expect(phoneSignupTestExports.waitForPhoneSignupSmsCode({
      page: page as any,
      context: {
        assertNotStopped: jest.fn(),
      } as any,
      lease: {
        activationId: "act-3",
        phoneNumber: "12284464996",
        isNewActivation: true,
        requestedAnotherSms: false,
        round: 1,
        waitForVerificationCode,
      },
      timeoutMs: 90000,
      logger,
    })).resolves.toEqual({
      code: "123456",
      source: "test",
    });

    expect(waitForVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      keepAttemptOpenOnFailure: true,
      waitTimeoutMs: 180000,
      resendIntervalMs: 60000,
      maxResendAttempts: 1,
      assertNotStopped: expect.any(Function),
      resendAction: expect.any(Function),
    }));
  });

  it("aborts the SMS wait when the page says SMS cannot be sent", async () => {
    const page = {
      evaluate: jest.fn().mockResolvedValue("无法向此电话号码发送文本消息"),
      url: jest.fn().mockReturnValue("https://auth.openai.com/contact-verification"),
    };

    await expect(
      phoneSignupTestExports.assertPhoneSignupSmsWaitActive(
        page as any,
        { assertNotStopped: jest.fn() } as any,
      ),
    ).rejects.toThrow("phone_code_send_unavailable");
  });

  it("recognizes ChatGPT completion and OAuth continuation URLs", () => {
    expect(phoneSignupTestExports.isPhoneSignupCompletionUrl("https://chatgpt.com/")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupCompletionUrl("https://chatgpt.com/auth/login")).toBe(false);
    expect(phoneSignupTestExports.isPhoneSignupOAuthContinuationUrl("https://auth.openai.com/oauth/authorize?client_id=1")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupOAuthContinuationUrl("https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=1")).toBe(false);
  });

  it("uses the existing Cloudflare checkbox click checkpoint on phone signup pages", async () => {
    let cleared = false;
    const checkboxClick = jest.fn(async () => {
      cleared = true;
    });
    const checkboxHandle = {
      isVisible: jest.fn(async () => true),
      isChecked: jest.fn(async () => false),
      scrollIntoViewIfNeeded: jest.fn(async () => undefined),
      click: checkboxClick,
      dispose: jest.fn(async () => undefined),
    };
    const page = {
      __flowDelayMs: 1,
      url: jest.fn(() => "https://chatgpt.com/"),
      evaluate: jest.fn(async () => !cleared),
      $: jest.fn(async (selector: string) => selector === "input[type='checkbox']" ? checkboxHandle : null),
    };
    const localLogger = {
      warn: jest.fn(),
      success: jest.fn(),
    };

    await expect(
      phoneSignupTestExports.ensurePhoneSignupCloudflareCheckpoint(
        page as any,
        Date.now() + 1000,
        localLogger as any,
        "PhoneSignup 入口页",
      ),
    ).resolves.toBe(true);

    expect(checkboxClick).toHaveBeenCalled();
    expect(localLogger.warn).toHaveBeenCalledWith("PhoneSignup 入口页 触发 Cloudflare 验证", expect.any(Object));
    expect(localLogger.warn).toHaveBeenCalledWith("PhoneSignup 入口页 Cloudflare 识别到确认框，已尝试点击 checkbox", expect.any(Object));
    expect(localLogger.success).toHaveBeenCalledWith("PhoneSignup 入口页 Cloudflare 已放行", expect.any(Object));
  });
});
