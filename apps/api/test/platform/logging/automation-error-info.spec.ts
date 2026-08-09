import {
  classifyAutomationError,
  mergeErrorInfoIntoResult,
  readErrorInfoFromResult,
} from "../../../src/platform/logging/automation-error-info";

describe("automation error info", () => {
  it("classifies phone-required failures", () => {
    expect(classifyAutomationError("OAuth 流程进入 add-phone（电话号码必填），当前实现未接入手机号验证")).toEqual(
      expect.objectContaining({
        code: "phone_required",
        category: "phone",
        retryable: false,
      }),
    );
  });

  it("classifies phone-account-existing failures as terminal phone errors", () => {
    expect(classifyAutomationError("手机号优先注册密码提交失败: phone_account_already_exists: 与此电话号码相关联的账户已存在")).toEqual(
      expect.objectContaining({
        code: "phone_account_already_exists",
        category: "phone",
        retryable: false,
      }),
    );
  });

  it("classifies HeroSMS no-balance failures as provider errors", () => {
    expect(classifyAutomationError("HeroSMS getNumberV2 请求失败: NO_BALANCE: Payment Required")).toEqual(
      expect.objectContaining({
        code: "sms_provider_no_balance",
        category: "provider",
        retryable: false,
      }),
    );
  });

  it("classifies SMSPool insufficient balance failures as provider errors", () => {
    expect(classifyAutomationError("SMSPool /purchase/sms 请求失败: <p>Pool <b>Foxtrot</b>: Insufficient balance, the price is: 0.07 while you only have: 0.02</p>")).toEqual(
      expect.objectContaining({
        code: "sms_provider_no_balance",
        category: "provider",
        retryable: false,
      }),
    );
  });

  it("classifies HeroSMS network failures as retryable provider errors", () => {
    expect(classifyAutomationError("HeroSMS getNumberV2 网络请求失败: fetch failed; url=https://hero-sms.com/stubs/handler_api.php?action=getNumberV2")).toEqual(
      expect.objectContaining({
        code: "sms_provider_transport_error",
        category: "provider",
        retryable: true,
      }),
    );
  });

  it("classifies mailbox terminal policy warnings", () => {
    expect(classifyAutomationError("邮箱出现终态邮件(provider_policy_block): Several accounts created")).toEqual(
      expect.objectContaining({
        code: "provider_policy_block",
        category: "provider",
        retryable: false,
      }),
    );
  });

  it("classifies unsupported-country failures", () => {
    expect(classifyAutomationError("OAuth 国家/地区不支持（unsupported_country_region_territory）")).toEqual(
      expect.objectContaining({
        code: "country_unsupported",
        category: "risk",
        retryable: false,
      }),
    );
  });

  it("classifies mailbox pool exhaustion as a terminal mailbox error", () => {
    expect(classifyAutomationError("MailPool 邮箱池已耗尽")).toEqual(
      expect.objectContaining({
        code: "mailbox_pool_exhausted",
        category: "mailbox",
        retryable: false,
      }),
    );
    expect(classifyAutomationError("邮箱池已空，请补充账号")).toEqual(
      expect.objectContaining({
        code: "mailbox_pool_exhausted",
        category: "mailbox",
        retryable: false,
      }),
    );
  });

  it("classifies mail provider config errors as terminal provider errors", () => {
    expect(classifyAutomationError("MailPool 配置不完整，需要 mailPoolEmail")).toEqual(
      expect.objectContaining({
        code: "mail_provider_config_invalid",
        category: "provider",
        retryable: false,
      }),
    );
    expect(classifyAutomationError("CFWorker 配置不完整，需要 apiBase、adminPassword/adminToken、domain")).toEqual(
      expect.objectContaining({
        code: "mail_provider_config_invalid",
        category: "provider",
        retryable: false,
      }),
    );
  });

  it("classifies mailbox verification timeouts as mailbox errors", () => {
    expect(classifyAutomationError("等待邮箱验证码超时: pool@example.com")).toEqual(
      expect.objectContaining({
        code: "mailbox_code_timeout",
        category: "mailbox",
        retryable: true,
      }),
    );
  });

  it("classifies automation watchdog timeouts as retryable runtime errors", () => {
    expect(classifyAutomationError("任务运行超过最大时长: 45 分钟")).toEqual(
      expect.objectContaining({
        code: "run_watchdog_timeout",
        category: "runtime",
        retryable: true,
      }),
    );
  });

  it("classifies blocked OAuth authorize failures", () => {
    expect(classifyAutomationError("OAuth authorize 请求被拒绝: https://auth.openai.com/api/accounts/authorize?foo=bar")).toEqual(
      expect.objectContaining({
        code: "oauth_authorize_blocked",
        category: "runtime",
        retryable: true,
      }),
    );
  });

  it("classifies OAuth operation timeout pages as blocked authorize failures", () => {
    expect(classifyAutomationError("OAuth authorize 请求被拒绝: https://auth.openai.com/api/accounts/authorize?error=Operation%20timed%20out")).toEqual(
      expect.objectContaining({
        code: "oauth_authorize_blocked",
        category: "runtime",
        retryable: true,
      }),
    );
  });

  it("classifies delayed OAuth email OTP transitions as retryable UI failures", () => {
    expect(classifyAutomationError("OAuth 切换一次性验证码登录后页面未进入验证码页")).toEqual(
      expect.objectContaining({
        code: "oauth_email_otp_transition_timeout",
        category: "ui",
        retryable: true,
      }),
    );
    expect(classifyAutomationError("OAuth 邮箱验证码提交未推进: https://auth.openai.com/email-verification")).toEqual(
      expect.objectContaining({
        code: "oauth_email_otp_transition_timeout",
        category: "ui",
        retryable: true,
      }),
    );
  });

  it("classifies an unavailable OAuth one-time-code entry as a mailbox-retirement failure", () => {
    expect(classifyAutomationError("OAuth 验证码登录入口未稳定出现")).toEqual(
      expect.objectContaining({
        code: "oauth_email_otp_entry_unavailable",
        category: "ui",
        retryable: false,
      }),
    );
  });

  it("classifies account-deactivated OAuth pages as terminal provider failures", () => {
    expect(classifyAutomationError("OpenAI 账号已被停用（account_deactivated）")).toEqual(
      expect.objectContaining({
        code: "openai_account_deactivated",
        category: "provider",
        retryable: false,
      }),
    );
  });

  it("classifies OAuth phone OTP submission failures as retryable phone errors", () => {
    expect(classifyAutomationError("OAuth 手机验证码提交未通过: stalled")).toEqual(
      expect.objectContaining({
        code: "oauth_phone_otp_submission_failed",
        category: "phone",
        retryable: true,
      }),
    );
  });

  it("classifies unrecoverable otp pages", () => {
    expect(classifyAutomationError("otp_page_unrecoverable: resend_button_missing_after_recovery: test@example.com")).toEqual(
      expect.objectContaining({
        code: "otp_page_unrecoverable",
        category: "ui",
        retryable: true,
      }),
    );
  });

  it("classifies signup register 429 failures as non-retryable risk errors", () => {
    expect(classifyAutomationError("signup_register_429: https://auth.openai.com/api/accounts/user/register {\"error\":\"rate_limited\"}")).toEqual(
      expect.objectContaining({
        code: "signup_register_rate_limited",
        category: "risk",
        retryable: false,
      }),
    );
  });

  it("classifies existing OpenAI accounts as mailbox-continuation failures", () => {
    expect(classifyAutomationError(JSON.stringify({
      error: {
        message: "An account already exists for this email address.",
        code: "user_already_exists",
      },
    }))).toEqual(expect.objectContaining({
      code: "openai_user_already_exists",
      category: "mailbox",
      retryable: true,
    }));
  });

  it("classifies an email_already_in_use page as a retryable mailbox failure", () => {
    expect(classifyAutomationError("OpenAI 邮箱已被使用（email_already_in_use）")).toEqual(
      expect.objectContaining({
        code: "openai_email_already_in_use",
        category: "mailbox",
        retryable: true,
      }),
    );
  });

  it("merges error info into a result payload", () => {
    expect(mergeErrorInfoIntoResult({ finalUrl: "https://chatgpt.com" }, "任务已停止")).toEqual({
      finalUrl: "https://chatgpt.com",
      errorInfo: {
        code: "manual_stop",
        category: "manual",
        retryable: false,
        detail: "任务已停止",
      },
    });
  });

  it("prefers embedded error info over re-deriving from text", () => {
    const errorInfo = readErrorInfoFromResult({
      errorInfo: {
        code: "signup_risk_control",
        category: "risk",
        retryable: false,
        detail: "邮箱出现终态邮件(signup_risk_control): blocked",
      },
    }, "unknown error");

    expect(errorInfo).toEqual({
      code: "signup_risk_control",
      category: "risk",
      retryable: false,
      detail: "邮箱出现终态邮件(signup_risk_control): blocked",
    });
  });
});
