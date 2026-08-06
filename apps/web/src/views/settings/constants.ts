import type { ScheduleProviderFlow, ScheduleProviderId } from "@/api/settings/type";

export const signupScenarioOptions = [
  { label: "邮箱优先", value: "chatgpt" },
  { label: "手机号优先", value: "chatgpt-phone-first" },
];

export const mailOptions = [
  { label: "CF 自建邮箱", value: "cfworker" },
  { label: "CatchMail", value: "catchmail" },
  { label: "邮箱池+自建", value: "mailpool" },
  { label: "OAuth 邮箱池+自建", value: "oauth-mailpool" },
];

export const smsOptions = [
  { label: "不启用", value: "none" },
  { label: "SMSCode", value: "smscode" },
  { label: "HeroSMS", value: "herosms" },
  { label: "SMSPool", value: "sms-pool" },
  { label: "SMSBower", value: "smsbower" },
  { label: "GrizzlySMS", value: "grizzlysms" },
];

export const scheduleUnitOptions = [
  { label: "分钟", value: "minutes" },
  { label: "小时", value: "hours" },
];

export const scheduleModeOptions = [
  { label: "随机", value: "random" },
  { label: "顺序", value: "sequential" },
  { label: "连续", value: "continuous" },
];

export const scheduleProviderOptions = [
  { label: "Grok", value: "grok" },
  { label: "OpenAI", value: "openai" },
];

export const scheduleProviderFlowOptions: Record<ScheduleProviderId, Array<{
  label: string;
  value: ScheduleProviderFlow;
}>> = {
  grok: [
    { label: "仅 OAuth", value: "oauth-only" },
    { label: "注册 + OAuth", value: "full" },
  ],
  openai: [
    { label: "仅 OAuth（OAuth 邮箱池）", value: "oauth-only" },
    { label: "Codex OAuth（注册 + 授权）", value: "codex-oauth" },
  ],
};
