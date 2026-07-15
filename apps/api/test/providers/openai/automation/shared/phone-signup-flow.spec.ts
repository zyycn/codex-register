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
    expect(phoneSignupTestExports.classifyPhoneSignupText("invalid phone number")).toBe("phone_number_invalid");
    expect(phoneSignupTestExports.classifyPhoneSignupText("cannot send a code to this phone number")).toBe("phone_code_send_unavailable");
    expect(phoneSignupTestExports.classifyPhoneSignupText("验证码错误，请重试")).toBe("phone_code_invalid");
    expect(phoneSignupTestExports.isReplacementReason("phone_account_already_exists" as any)).toBe(false);
  });

  it("stops after one phone attempt and cancels the activation on SMS timeout", async () => {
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

    expect(phoneSignupTestExports.maxPhoneAttempts).toBe(1);
    expect(broker.discardAndCancelCurrentActivation).toHaveBeenCalledWith("phone_signup_sms_timeout");
    expect(broker.discardCurrentActivationIfUnused).not.toHaveBeenCalled();
    expect(broker.discardCurrentActivationForReplacement).not.toHaveBeenCalled();
    expect(broker.markAsFailed).not.toHaveBeenCalled();
    expect(broker.completeCurrentActivation).not.toHaveBeenCalled();
  });

  it("recognizes ChatGPT completion and OAuth continuation URLs", () => {
    expect(phoneSignupTestExports.isPhoneSignupCompletionUrl("https://chatgpt.com/")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupCompletionUrl("https://chatgpt.com/auth/login")).toBe(false);
    expect(phoneSignupTestExports.isPhoneSignupOAuthContinuationUrl("https://auth.openai.com/oauth/authorize?client_id=1")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupOAuthContinuationUrl("https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=1")).toBe(false);
  });
});
