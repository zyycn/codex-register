import type { ProviderUiManifest } from "@/app/providers/provider-ui-plugin";

export const openAiManifest: ProviderUiManifest = {
  id: "openai",
  label: "OpenAI",
  description: "OpenAI 账号注册与 Codex OAuth 凭据获取",
  icon: "icon-[simple-icons--openai]",
  order: 5,
  capabilities: {
    flows: ["codex-oauth"],
    accountInventory: false,
    deliveries: ["sub2api-data-v1"],
  },
};
