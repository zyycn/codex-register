export const signupScenarioOptions = [
  { label: "邮箱优先", value: "chatgpt" },
  { label: "手机号优先", value: "chatgpt-phone-first" },
];

export const mailOptions = [
  { label: "CF 自建邮箱", value: "cfworker" },
  { label: "邮箱池+自建", value: "mailpool" },
  { label: "OAuth 邮箱池+自建", value: "oauth-mailpool" },
  { label: "中转账号恢复+自建", value: "sub2api-error-mailpool" },
];

export const smsOptions = [
  { label: "不启用", value: "none" },
  { label: "HeroSMS", value: "herosms" },
  { label: "SMSPool", value: "sms-pool" },
  { label: "SMSBower", value: "smsbower" },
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
