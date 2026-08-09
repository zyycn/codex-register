export interface AutomationErrorInfo {
  code: string;
  category: "manual" | "mailbox" | "provider" | "risk" | "phone" | "runtime" | "ui" | "persistence" | "unknown";
  retryable: boolean;
  detail: string;
}

const MAILBOX_TERMINAL_CODES: Record<string, Omit<AutomationErrorInfo, "detail">> = {
  provider_policy_block: {
    code: "provider_policy_block",
    category: "provider",
    retryable: false,
  },
  provider_account_disable_warning: {
    code: "provider_account_disable_warning",
    category: "provider",
    retryable: false,
  },
  provider_multiple_registrations: {
    code: "provider_multiple_registrations",
    category: "provider",
    retryable: false,
  },
  signup_risk_control: {
    code: "signup_risk_control",
    category: "risk",
    retryable: false,
  },
  signup_abuse_warning: {
    code: "signup_abuse_warning",
    category: "risk",
    retryable: false,
  },
};

export function classifyAutomationError(error: unknown): AutomationErrorInfo | null {
  const detail = normalizeErrorText(error);
  if (!detail) {
    return null;
  }

  const mailboxReason = detail.match(/邮箱出现终态邮件\(([^)]+)\)/)?.[1]?.trim();
  if (mailboxReason && MAILBOX_TERMINAL_CODES[mailboxReason]) {
    return {
      ...MAILBOX_TERMINAL_CODES[mailboxReason],
      detail,
    };
  }

  if (detail.includes("任务已停止")) {
    return {
      code: "manual_stop",
      category: "manual",
      retryable: false,
      detail,
    };
  }

  if (detail.includes("任务运行超过最大时长")) {
    return {
      code: "run_watchdog_timeout",
      category: "runtime",
      retryable: true,
      detail,
    };
  }

  if (detail.includes("任务结果持久化失败")) {
    return {
      code: "persistence_failed",
      category: "persistence",
      retryable: true,
      detail,
    };
  }

  if (
    detail.includes("NO_BALANCE")
    || detail.includes("Payment Required")
    || detail.includes("余额不足")
    || detail.includes("Insufficient balance")
    || detail.includes("insufficient balance")
    || detail.includes("not enough balance")
  ) {
    return {
      code: "sms_provider_no_balance",
      category: "provider",
      retryable: false,
      detail,
    };
  }

  if ((detail.includes("HeroSMS") || detail.includes("SMSPool")) && detail.includes("网络请求失败")) {
    return {
      code: "sms_provider_transport_error",
      category: "provider",
      retryable: true,
      detail,
    };
  }

  if (
    detail.includes("phone_account_already_exists")
    || detail.includes("与此电话号码相关联的账户已存在")
    || detail.includes("与此手机号相关联的账户已存在")
    || detail.includes("与该电话号码相关联的账户已存在")
    || detail.includes("与该手机号相关联的账户已存在")
    || detail.toLowerCase().includes("an account associated with this phone number already exists")
    || detail.toLowerCase().includes("an account linked to this phone number already exists")
    || detail.toLowerCase().includes("an account already exists for this phone number")
  ) {
    return {
      code: "phone_account_already_exists",
      category: "phone",
      retryable: false,
      detail,
    };
  }

  if (detail.includes("add-phone") || detail.includes("手机号验证") || detail.includes("电话号码必填")) {
    return {
      code: "phone_required",
      category: "phone",
      retryable: false,
      detail,
    };
  }

  if (detail.includes("unsupported_country_region_territory") || detail.includes("地区不支持") || detail.includes("country, region, or territory not supported")) {
    return {
      code: "country_unsupported",
      category: "risk",
      retryable: false,
      detail,
    };
  }

  if (detail.includes("等待邮箱验证码超时")) {
    return {
      code: "mailbox_code_timeout",
      category: "mailbox",
      retryable: true,
      detail,
    };
  }

  if (detail.includes("OAuth authorize 请求被拒绝")) {
    return {
      code: "oauth_authorize_blocked",
      category: "runtime",
      retryable: true,
      detail,
    };
  }

  if (
    detail.includes("account_deactivated")
    || detail.includes("账号已被停用")
    || detail.includes("账户已被删除或停用")
  ) {
    return {
      code: "openai_account_deactivated",
      category: "provider",
      retryable: false,
      detail,
    };
  }

  if (
    detail.includes("OAuth 验证码登录入口未稳定出现")
    || detail.includes("OAuth 无法切到一次性验证码登录")
  ) {
    return {
      code: "oauth_email_otp_entry_unavailable",
      category: "ui",
      retryable: false,
      detail,
    };
  }

  if (
    detail.includes("OAuth 切换一次性验证码登录后页面未进入验证码页")
    || detail.includes("OAuth 邮箱验证码提交未推进")
  ) {
    return {
      code: "oauth_email_otp_transition_timeout",
      category: "ui",
      retryable: true,
      detail,
    };
  }

  if (detail.includes("OAuth 手机验证码提交未通过")) {
    return {
      code: "oauth_phone_otp_submission_failed",
      category: "phone",
      retryable: true,
      detail,
    };
  }

  if (detail.includes("signup_register_429")) {
    return {
      code: "signup_register_rate_limited",
      category: "risk",
      retryable: false,
      detail,
    };
  }

  if (detail.includes("email_already_in_use")) {
    return {
      code: "openai_email_already_in_use",
      category: "mailbox",
      retryable: true,
      detail,
    };
  }

  if (
    detail.includes("user_already_exists")
    || detail.toLowerCase().includes("an account already exists for this email address")
  ) {
    return {
      code: "openai_user_already_exists",
      category: "mailbox",
      retryable: true,
      detail,
    };
  }

  if (detail.includes("otp_page_unrecoverable")) {
    return {
      code: "otp_page_unrecoverable",
      category: "ui",
      retryable: true,
      detail,
    };
  }

  if (detail.includes("MailPool 邮箱池已耗尽") || detail.includes("邮箱池已空")) {
    return {
      code: "mailbox_pool_exhausted",
      category: "mailbox",
      retryable: false,
      detail,
    };
  }

  if (
    detail.includes("MailPool 配置不完整")
    || detail.includes("CFWorker 配置不完整")
  ) {
    return {
      code: "mail_provider_config_invalid",
      category: "provider",
      retryable: false,
      detail,
    };
  }

  if (detail.includes("浏览器未成功启动")) {
    return {
      code: "browser_start_failed",
      category: "runtime",
      retryable: true,
      detail,
    };
  }

  if (detail.includes("浏览器进程已退出")) {
    return {
      code: "browser_disconnected",
      category: "runtime",
      retryable: true,
      detail,
    };
  }

  if (
    detail.includes("未找到目标元素")
    || detail.includes("未找到可输入元素")
    || detail.includes("未找到可点击元素")
    || detail.includes("未找到可提交按钮")
  ) {
    return {
      code: "ui_selector_missing",
      category: "ui",
      retryable: true,
      detail,
    };
  }

  return {
    code: "unknown_error",
    category: "unknown",
    retryable: false,
    detail,
  };
}

export function mergeErrorInfoIntoResult(result: unknown, error: unknown): Record<string, unknown> | null {
  const source = readObject(result);
  const base = source ? { ...source } : {};
  const errorInfo = classifyAutomationError(error);
  if (!errorInfo) {
    return Object.keys(base).length ? base : null;
  }
  return {
    ...base,
    errorInfo,
  };
}

export function readErrorInfoFromResult(result: unknown, fallbackError?: unknown): AutomationErrorInfo | null {
  const candidate = readObject(readObject(result)?.errorInfo);
  if (candidate) {
    const code = String(candidate.code || "").trim();
    const category = normalizeCategory(candidate.category);
    const detail = String(candidate.detail || normalizeErrorText(fallbackError)).trim();
    if (code && category && detail) {
      return {
        code,
        category,
        retryable: Boolean(candidate.retryable),
        detail,
      };
    }
  }
  return classifyAutomationError(fallbackError);
}

function readObject<T extends Record<string, unknown> = Record<string, unknown>>(value: unknown): T | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as T
    : null;
}

function normalizeCategory(value: unknown): AutomationErrorInfo["category"] | null {
  const category = String(value || "").trim();
  return category === "manual"
    || category === "mailbox"
    || category === "provider"
    || category === "risk"
    || category === "phone"
    || category === "runtime"
    || category === "ui"
    || category === "persistence"
    || category === "unknown"
    ? category
    : null;
}

function normalizeErrorText(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message.trim();
  }
  return String(error || "").trim();
}
