export const openAiWorkspaceNavigation = [
  {
    label: "注册与授权",
    to: "/providers/openai/codex-oauth",
    icon: "icon-[mdi--play-circle-outline]",
    description: "注册账号并获取 OpenAI 凭据",
  },
  {
    label: "阶段数据",
    to: "/providers/openai/stages",
    icon: "icon-[mdi--timeline-text-outline]",
    description: "按运行阶段检查输入、状态与产出",
  },
  {
    label: "邮箱资源",
    to: "/providers/openai/mailboxes",
    icon: "icon-[mdi--email-multiple-outline]",
    description: "OpenAI 注册与 OAuth 邮箱池",
  },
  {
    label: "运行配置",
    to: "/providers/openai/settings",
    icon: "icon-[mdi--tune-variant]",
    description: "OpenAI 独立邮件、短信、交付与代理配置",
  },
  {
    label: "交付数据",
    to: "/providers/openai/delivery",
    icon: "icon-[mdi--tray-arrow-up]",
    description: "查看和导出 OpenAI 最终凭据",
  },
] as const;
