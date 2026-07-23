import type { RunEvent } from "@/api/runs/type";

export type ProviderStageId = "resource" | "account" | "credential" | "delivery";

export interface ProviderStageDefinition {
  id: ProviderStageId;
  label: string;
  detail: string;
  icon: string;
}

export function providerStageDefinitions(
  providerId: "openai" | "grok",
  providerFlow: string,
): ProviderStageDefinition[] {
  if (providerId === "openai") {
    return [
      { id: "resource", label: "资源准备", detail: "邮箱、短信与运行身份", icon: "icon-[mdi--database-cog-outline]" },
      { id: "account", label: providerFlow === "oauth-only" ? "账号登录" : "账号注册", detail: "浏览器账号流程", icon: "icon-[mdi--account-check-outline]" },
      { id: "credential", label: "凭据交换", detail: "OAuth 或 Agent Identity", icon: "icon-[mdi--key-chain-variant]" },
      { id: "delivery", label: "入库交付", detail: "保存结果与外部交付", icon: "icon-[mdi--tray-arrow-up]" },
    ];
  }
  return [
    { id: "resource", label: providerFlow === "oauth-only" ? "账号领取" : "资源准备", detail: "账号或邮箱资源", icon: "icon-[mdi--database-cog-outline]" },
    { id: "account", label: providerFlow === "oauth-only" ? "登录校验" : "账号注册", detail: "浏览器账号流程", icon: "icon-[mdi--account-check-outline]" },
    { id: "credential", label: "PKCE OAuth", detail: "授权码与凭据交换", icon: "icon-[mdi--shield-key-outline]" },
    { id: "delivery", label: "入库交付", detail: "保存与推送凭据", icon: "icon-[mdi--tray-arrow-up]" },
  ];
}

export function classifyProviderRunEvent(
  event: RunEvent,
  providerId: "openai" | "grok",
): ProviderStageId {
  const text = `${event.message} ${readText(event.meta.step)} ${readText(event.meta.phase)}`.toLowerCase();
  if (
    event.eventType === "integration"
    || /流程执行完成|运行完成|已交付|交付完成|上传成功|凭据(?:已)?(?:保存|入库)/i.test(text)
  ) {
    return "delivery";
  }
  if (providerId === "openai") {
    if (/agent[ _-]?identity|chatgpt session|oauth|授权(?:链接|回调|完成)|access[ _-]?token|refresh[ _-]?token|凭据交换/i.test(text)) {
      return "credential";
    }
  }
  else if (/pkce|oauth|授权码|确认.*授权|凭据已获取|token exchange/i.test(text)) {
    return "credential";
  }
  if (
    event.eventType === "status"
    || /邮箱|mailbox|短信|手机号|provider 账号已领取|账号密码已生成|节点|代理|准备启动浏览器/i.test(text)
  ) {
    return "resource";
  }
  return "account";
}

function readText(value: unknown): string {
  return typeof value === "string" ? value : "";
}
