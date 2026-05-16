import type { RuntimeErrorLike } from "@/api/runs/type";

const ERROR_LABELS: Record<string, string> = {
  manual_stop: "手动停止",
  phone_required: "手机号必填",
  country_unsupported: "国家/地区不支持",
  provider_policy_block: "邮箱策略拦截",
  provider_account_disable_warning: "邮箱禁用警告",
  provider_multiple_registrations: "邮箱多注册警告",
  signup_risk_control: "注册风控",
  signup_abuse_warning: "注册滥用警告",
  mailbox_code_timeout: "验证码超时",
  run_watchdog_timeout: "运行超时",
  browser_start_failed: "浏览器启动失败",
  browser_disconnected: "浏览器退出",
  oauth_authorize_blocked: "OAuth 授权被拦截",
  oauth_email_otp_transition_timeout: "OAuth 验证码页等待超时",
  ui_selector_missing: "页面元素缺失",
  persistence_failed: "持久化失败",
  mailbox_pool_exhausted: "邮箱池已空",
  unknown_error: "未知错误",
};

const CATEGORY_LABELS: Record<string, string> = {
  manual: "手动",
  mailbox: "邮箱",
  provider: "供应商",
  risk: "风控",
  phone: "手机号",
  runtime: "运行时",
  ui: "页面",
  persistence: "持久化",
  unknown: "未知",
};

export function errorCodeLabel(code: unknown): string {
  const normalized = String(code || "").trim();
  return ERROR_LABELS[normalized] || normalized || "未分类";
}

export function errorCategoryLabel(category: unknown): string {
  const normalized = String(category || "").trim();
  return CATEGORY_LABELS[normalized] || normalized || "未知";
}

export function errorPillTone(category: unknown): "manual" | "warning" | "danger" | "neutral" {
  const normalized = String(category || "").trim();
  if (normalized === "manual") {
    return "manual";
  }
  if (normalized === "mailbox" || normalized === "phone" || normalized === "provider" || normalized === "risk") {
    return "warning";
  }
  if (normalized === "runtime" || normalized === "ui" || normalized === "persistence") {
    return "danger";
  }
  return "neutral";
}

export function summarizeRuntimeError(item: RuntimeErrorLike): string {
  const detail = String(item?.errorText || item?.errorDetail || "").trim();
  if (!detail) {
    return "";
  }
  return detail.length > 120 ? `${detail.slice(0, 119)}…` : detail;
}
