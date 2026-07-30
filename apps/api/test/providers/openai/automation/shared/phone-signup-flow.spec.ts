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
    expect(phoneSignupTestExports.classifyPhoneSignupText("phone_max_usage_exceeded")).toBe("phone_max_usage_exceeded");
    expect(phoneSignupTestExports.classifyPhoneSignupText("与此电话号码相关联的账户已存在")).toBe("phone_account_already_exists");
    expect(phoneSignupTestExports.classifyPhoneSignupText("Incorrect phone number or password")).toBe("phone_account_already_exists");
    expect(phoneSignupTestExports.classifyPhoneSignupText("invalid phone number")).toBe("phone_number_invalid");
    expect(phoneSignupTestExports.classifyPhoneSignupText("无法向此电话号码发送文本消息")).toBe("phone_code_send_unavailable");
    expect(phoneSignupTestExports.classifyPhoneSignupText("cannot send a code to this phone number")).toBe("phone_code_send_unavailable");
    expect(phoneSignupTestExports.classifyPhoneSignupText("验证码错误，请重试")).toBe("phone_code_invalid");
    expect(phoneSignupTestExports.isReplacementReason("phone_account_already_exists" as any)).toBe(false);
  });

  it("cancels the activation on SMS timeout when no phone retry remains", async () => {
    const broker = {
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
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
    })).resolves.toBe(false);

    expect(phoneSignupTestExports.maxPhoneAttempts).toBe(3);
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_signup_sms_timeout");
    expect(broker.discardCurrentActivationIfUnused).not.toHaveBeenCalled();
    expect(broker.discardCurrentActivationForReplacement).not.toHaveBeenCalled();
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(broker.completeCurrentActivation).not.toHaveBeenCalled();
  });

  it("allows a fresh phone attempt before an SMS code has been received", async () => {
    const broker = {
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
    };
    const page = {
      evaluate: jest.fn().mockResolvedValue(""),
      url: jest.fn().mockReturnValue("https://chatgpt.com/"),
    };

    await expect(phoneSignupTestExports.handleRetryablePhoneSignupError({
      page: page as any,
      context: { smsActivationBroker: broker } as any,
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
    })).resolves.toBe(true);

    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_signup_failed");
  });

  it("does not replace the phone number after an SMS code has been received", async () => {
    const broker = {
      discardAndCancelCurrentActivation: jest.fn().mockResolvedValue(undefined),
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
    })).resolves.toBe(false);

    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_signup_failed");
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
    })).resolves.toBe(false);

    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_code_send_unavailable");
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
