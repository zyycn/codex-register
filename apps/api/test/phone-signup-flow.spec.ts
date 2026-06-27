import { __test__ as phoneSignupTestExports } from "../src/automation/phone-signup-flow";
import type { RunLogger } from "../src/automation/automation.types";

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
    expect(phoneSignupTestExports.classifyPhoneSignupText("invalid phone number")).toBe("phone_number_invalid");
    expect(phoneSignupTestExports.classifyPhoneSignupText("cannot send a code to this phone number")).toBe("phone_code_send_unavailable");
    expect(phoneSignupTestExports.classifyPhoneSignupText("验证码错误，请重试")).toBe("phone_code_invalid");
  });

  it("recognizes ChatGPT completion and OAuth continuation URLs", () => {
    expect(phoneSignupTestExports.isPhoneSignupCompletionUrl("https://chatgpt.com/")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupCompletionUrl("https://chatgpt.com/auth/login")).toBe(false);
    expect(phoneSignupTestExports.isPhoneSignupOAuthContinuationUrl("https://auth.openai.com/oauth/authorize?client_id=1")).toBe(true);
    expect(phoneSignupTestExports.isPhoneSignupOAuthContinuationUrl("https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=1")).toBe(false);
  });
});
