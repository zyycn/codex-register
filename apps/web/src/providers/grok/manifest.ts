import type { ProviderUiManifest } from "@/app/providers/provider-ui-plugin";

export const grokManifest: ProviderUiManifest = {
  id: "grok",
  label: "Grok",
  description: "指纹浏览器登录、注册与 Sub2API xAI PKCE OAuth",
  icon: "icon-[simple-icons--x]",
  order: 10,
  capabilities: {
    flows: ["oauth-only", "full"],
    accountInventory: true,
    deliveries: ["sub2api-data-v1"],
  },
};
