export const grokWorkspaceNavigation = [
  {
    label: "注册与授权",
    to: "/providers/grok/full",
    icon: "icon-[mdi--account-plus-outline]",
    description: "创建新账号并完成 OAuth 授权",
  },
  {
    label: "账号授权",
    to: "/providers/grok/oauth",
    icon: "icon-[mdi--key-chain-variant]",
    description: "为已有账号获取或刷新 OAuth 凭据",
  },
  {
    label: "阶段数据",
    to: "/providers/grok/stages",
    icon: "icon-[mdi--timeline-text-outline]",
    description: "按流程检查运行阶段数据",
  },
  {
    label: "账号管理",
    to: "/providers/grok/accounts",
    icon: "icon-[mdi--account-multiple-outline]",
    description: "导入、检测和维护 Grok 账号",
  },
  {
    label: "凭据交付",
    to: "/providers/grok/delivery",
    icon: "icon-[mdi--tray-arrow-up]",
    description: "导出或上传有效 OAuth 凭据",
  },
  {
    label: "邮箱资源",
    to: "/providers/grok/mailboxes",
    icon: "icon-[mdi--email-multiple-outline]",
    description: "Grok 注册流程专用邮箱池",
  },
  {
    label: "运行配置",
    to: "/providers/grok/settings",
    icon: "icon-[mdi--tune-variant]",
    description: "Grok 独立邮件、短信、交付与代理配置",
  },
] as const;
