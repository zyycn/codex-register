import type {
  GrokAccountAvailability,
  GrokApiAccessStatus,
  GrokCredentialState,
} from "../shared/grok.types";

export function availabilityDisplay(value: GrokAccountAvailability) {
  if (value === "claimed") {
    return { label: "执行占用", tone: "warning" as const };
  }
  if (value === "disabled") {
    return { label: "已停用", tone: "neutral" as const };
  }
  return { label: "可领取", tone: "success" as const };
}

export function apiAccessDisplay(value: GrokApiAccessStatus) {
  if (value === "normal") {
    return { label: "正常", tone: "success" as const };
  }
  if (value === "no-permission") {
    return { label: "无权限", tone: "danger" as const };
  }
  if (value === "test-failed") {
    return { label: "检测失败", tone: "warning" as const };
  }
  return { label: "待检测", tone: "neutral" as const };
}

export function credentialDisplay(value: GrokCredentialState) {
  if (value === "oauth-valid") {
    return { label: "OAuth 有效", tone: "success" as const };
  }
  if (value === "oauth-expiring") {
    return { label: "OAuth 即将过期", tone: "warning" as const };
  }
  if (value === "oauth-expired") {
    return { label: "OAuth 已过期", tone: "danger" as const };
  }
  if (value === "sso-ready") {
    return { label: "SSO 已就绪", tone: "info" as const };
  }
  return { label: "仅登录凭据", tone: "neutral" as const };
}
