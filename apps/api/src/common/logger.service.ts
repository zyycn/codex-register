import { Injectable } from "@nestjs/common";

import { nowIso } from "./datetime";
import type { LoggerEntry, LoggerObserverPayload, RunLogger } from "../automation/automation.types";

type LogPresentation = {
  displayEmoji: string;
  displayMessage: string;
  displayLevel: string;
  displayDetail?: string;
};

type DirectLogPresentation = {
  displayEmoji: string;
  displayMessage: string;
  displayLevel?: string;
  displayDetail?: string;
};

const STEP_LABELS: Record<string, string> = {
  "open-signup-modal": "打开注册入口",
  "fill-email": "填写邮箱",
  "submit-email": "提交邮箱",
  "fill-password": "填写密码",
  "submit-password-step": "提交密码",
  "fill-verification-code": "填写验证码",
  "submit-verification-code": "提交验证码",
  AboutYou: "完善资料",
};

const OAUTH_STATE_LABELS: Record<string, string> = {
  email: "OAuth 邮箱页",
  password: "OAuth 密码页",
  email_otp: "OAuth 邮箱验证码页",
  consent: "OAuth 授权确认页",
  callback: "OAuth 回调页",
  about_you: "OAuth 资料页",
  add_phone: "OAuth 手机号页",
  error: "OAuth 错误页",
};

const SIGNUP_STATE_LABELS: Record<string, string> = {
  entry: "注册入口页",
  email: "注册邮箱页",
  password: "注册密码页",
  otp: "注册验证码页",
  about_you: "注册资料页",
  oauth_handoff: "OAuth 接力页",
  unknown: "注册未知页",
};

const FRONTEND_HIDDEN_LOG_MESSAGES = new Set([
  "网络请求失败",
  "网络响应异常",
  "轮询邮箱收件箱",
  "邮箱收件箱已拉取",
  "SMSPool 验证码状态对账",
  "SMSPool 冷却号码平台 active 校验完成",
]);

const FRONTEND_HIDDEN_STEP_NAMES = new Set([
  "switch-to-otp-login",
]);

const FRONTEND_DIRECT_LOG_PRESENTATIONS: Record<string, DirectLogPresentation> = {
  "起始页面已打开": {
    displayEmoji: "🚪",
    displayMessage: "入口页已经打开，准备进入注册流程",
    displayDetail: "门已经推开了，接下来就看页面把我们带去注册还是授权。",
  },
  "开始拉取邮箱验证码": {
    displayEmoji: "📬",
    displayMessage: "去收件箱看看验证码到了没",
    displayLevel: "info",
    displayDetail: "这轮只盯新邮件，旧信不算数，免得把节奏带偏。",
  },
  "验证码已写入运行上下文": {
    displayEmoji: "🎟️",
    displayMessage: "验证码拿到了，继续往下走",
    displayLevel: "success",
    displayDetail: "六码已经塞进流程里了，后面就等页面顺势往前滑。",
  },
  "验证码等待期间页面出现错误页，尝试恢复": {
    displayEmoji: "🧯",
    displayMessage: "页面走岔了，正在拉回正常流程",
    displayLevel: "warn",
    displayDetail: "先把路掰正，再回头继续等这一轮验证码。",
  },
  "验证码错误页恢复失败": {
    displayEmoji: "🫠",
    displayMessage: "页面还没拉回来，下一轮继续试",
    displayLevel: "warn",
    displayDetail: "这次没拽回来，先别慌，下一轮还会继续补救。",
  },
  "验证码错误页刷新失败": {
    displayEmoji: "🫠",
    displayMessage: "页面刷新没成功，先继续撑住",
    displayLevel: "warn",
    displayDetail: "刷新这一招没奏效，先盯着现场，别急着乱点。",
  },
  "验证码重发按钮已点击": {
    displayEmoji: "📨",
    displayMessage: "已经帮你点了重发，再等一会",
    displayLevel: "success",
    displayDetail: "新的请求已经送出去了，接下来就等邮箱回信。",
  },
  "验证码重发已点击，但尚未确认发送": {
    displayEmoji: "📨",
    displayMessage: "已尝试点击重发，但还没确认真的发出去",
    displayLevel: "warn",
    displayDetail: "这一步还不能算成功重发，得等接口响应或页面状态变化来坐实。",
  },
  "验证码重发按钮未找到，继续等待": {
    displayEmoji: "🔎",
    displayMessage: "这页没看到重发入口，先继续等码",
    displayLevel: "warn",
    displayDetail: "按钮暂时躲起来了，先稳住页面，别把流程搅乱。",
  },
  "短信验证码页面重发已触发": {
    displayEmoji: "📨",
    displayMessage: "短信验证码还没到，已触发页面重发",
    displayLevel: "action",
    displayDetail: "这是页面侧的重发动作，和接码平台轮询分开记录，方便判断到底卡在哪一层。",
  },
  "SMSPool 短信验证码轮询中": {
    displayEmoji: "⏳",
    displayMessage: "SMSPool 正在持续检查短信验证码",
    displayLevel: "wait",
    displayDetail: "这里表示已经开始等待验证码，并持续检查接码平台有没有回新码。",
  },
  "SMSPool 验证码状态对账": {
    displayEmoji: "🧾",
    displayMessage: "SMSPool 已对账验证码状态",
    displayLevel: "wait",
    displayDetail: "这里会同时记录 /sms/check 和 /request/active 的状态，用来判断程序等待和平台状态是否一致。",
  },
  "HeroSMS 短信验证码轮询中": {
    displayEmoji: "⏳",
    displayMessage: "HeroSMS 正在持续检查短信验证码",
    displayLevel: "wait",
    displayDetail: "这里表示已经开始等待验证码，并持续检查接码平台有没有回新码。",
  },
  "短信验证码等待已开始": {
    displayEmoji: "⏱️",
    displayMessage: "短信验证码等待已开始",
    displayLevel: "wait",
    displayDetail: "这一刻开始进入等待阶段，后面会继续记录轮询和页面重发。",
  },
  "短信验证码等待超时，未绑定号码已取消，原地更换新号": {
    displayEmoji: "🔁",
    displayMessage: "短信一直没到，已取消这个号码并在当前页面换新号",
    displayLevel: "warn",
    displayDetail: "这个号码没有完成任何绑定，直接丢弃，不重跑前面的注册流程。",
  },
  "60 秒内仍未收到邮箱验证码，任务结束": {
    displayEmoji: "⌛",
    displayMessage: "等了 60 秒还是没收到邮箱验证码，这轮先停下",
    displayLevel: "warn",
    displayDetail: "邮箱池账号会被停用，不再继续重发重试。",
  },
  "邮箱验证码持续未到，已停用邮箱池条目": {
    displayEmoji: "🚫",
    displayMessage: "验证码一直没到，这个邮箱已停用",
    displayLevel: "warn",
    displayDetail: "这次验证码没等到，先把这个邮箱从池子里摘掉，免得继续占着位置。",
  },
  "浏览器已启动": {
    displayEmoji: "🚀",
    displayMessage: "浏览器已经就位，准备开跑",
    displayLevel: "success",
    displayDetail: "环境已经热好身了，接下来就正式进正片。",
  },
  "浏览器已连接": {
    displayEmoji: "🧭",
    displayMessage: "浏览器调试连接已经接通",
    displayLevel: "success",
    displayDetail: "控制权已经接过来了，后面的页面动作都会自动推进。",
  },
  "流程执行完成": {
    displayEmoji: "🎉",
    displayMessage: "这一轮顺利跑完了",
    displayLevel: "success",
    displayDetail: "主流程已经稳稳收尾，关键结果也已经拿到手。",
  },
  "运行开始": {
    displayEmoji: "▶️",
    displayMessage: "这一轮已经开始跑了",
    displayLevel: "info",
    displayDetail: "刚刚起跑，后面的画面和日志会继续往前刷。",
  },
  "运行完成": {
    displayEmoji: "🏁",
    displayMessage: "这一轮已经结束，结果已落库",
    displayLevel: "success",
    displayDetail: "结果已经写进本地记录，这轮可以先翻篇了。",
  },
  "运行失败": {
    displayEmoji: "💥",
    displayMessage: "这一轮没跑通，已经停在出错点",
    displayLevel: "error",
    displayDetail: "现场已经留住了，去运行记录里翻这次停下的位置会最准。",
  },
  "运行已手动停止": {
    displayEmoji: "🛑",
    displayMessage: "已经按你的要求停下",
    displayLevel: "warn",
    displayDetail: "这一轮已经踩住刹车，不会再自己往前窜。",
  },
  "任务已停止，终止当前流程": {
    displayEmoji: "🛑",
    displayMessage: "已经按你的要求停下",
    displayLevel: "warn",
    displayDetail: "流程已经收住手了，后面不会再偷偷往下跑。",
  },
  "Sub2API 上传成功": {
    displayEmoji: "🔗",
    displayMessage: "结果已经同步出去",
    displayLevel: "success",
    displayDetail: "这轮产物已经顺利送到外部接口那边了。",
  },
  "Sub2API 上传失败": {
    displayEmoji: "🪫",
    displayMessage: "结果同步没成功，后面可以单独补",
    displayLevel: "warn",
    displayDetail: "外部那边没接住，但本地结果还在，之后补同步就行。",
  },
  "Sub2API 同步成功": {
    displayEmoji: "🔗",
    displayMessage: "外部同步已经完成",
    displayLevel: "success",
    displayDetail: "外部系统已经记下这轮记录，链路算是闭环了。",
  },
  "Sub2API 同步失败": {
    displayEmoji: "🪫",
    displayMessage: "外部同步没成功，但本地结果还在",
    displayLevel: "warn",
    displayDetail: "本地结果没丢，只是外部漏了一拍，后面单独补就行。",
  },
  "CPR 导入成功": {
    displayEmoji: "🔗",
    displayMessage: "结果已经导入 CPR",
    displayLevel: "success",
    displayDetail: "CPR 已经收下这轮账号导入结果。",
  },
  "CPR 导入失败": {
    displayEmoji: "🪫",
    displayMessage: "CPR 导入没成功，但本地结果还在",
    displayLevel: "warn",
    displayDetail: "本地结果没丢，只是 CPR 没接住，后面可以单独补导入。",
  },
  "CPR 同步成功": {
    displayEmoji: "🔗",
    displayMessage: "CPR 同步已经完成",
    displayLevel: "success",
    displayDetail: "CPR 已经记下这轮账号记录。",
  },
  "CPR 同步失败": {
    displayEmoji: "🪫",
    displayMessage: "CPR 同步没成功，但本地结果还在",
    displayLevel: "warn",
    displayDetail: "本地结果没丢，只是 CPR 漏了一拍，后面单独补就行。",
  },
  "OAuth callback 已捕获": {
    displayEmoji: "🎯",
    displayMessage: "授权回调已经拿到，快收尾了",
    displayLevel: "success",
    displayDetail: "最终回调已经到手，离收工就差最后几步。",
  },
  "OAuth 密码页已进入，直接切换一次性验证码登录": {
    displayEmoji: "🔐",
    displayMessage: "OAuth 密码页出现，准备切到邮箱验证码",
    displayLevel: "info",
    displayDetail: "这里只是切换前的决策记录，真正进入验证码页会有后续状态日志确认。",
  },
  "OAuth 已进入邮箱验证码页": {
    displayEmoji: "🔐",
    displayMessage: "OAuth 邮箱验证码页已就绪",
    displayLevel: "success",
    displayDetail: "页面已经确认在邮箱验证码输入页，下一步才会去收件箱取码。",
  },
  "OAuth 已点击一次性验证码登录": {
    displayEmoji: "👉",
    displayMessage: "已点击 OAuth 一次性验证码登录",
    displayLevel: "action",
    displayDetail: "这是页面上的切换点击动作，后面还要等页面真正进入验证码页。",
  },
  "未检测到 AboutYou 页面，跳过资料填写": {
    displayEmoji: "🧭",
    displayMessage: "未看到资料页，继续 OAuth",
    displayLevel: "info",
    displayDetail: "这里只是页面检查结果，不代表执行了资料填写动作。",
  },
  "开始填写 AboutYou": {
    displayEmoji: "🪪",
    displayMessage: "开始完善资料，先把基本信息填好",
    displayLevel: "info",
    displayDetail: "先把名字这些基础项填稳，后面再看页面会不会临时加题。",
  },
  "AboutYou 出现年龄/生日字段，开始补填": {
    displayEmoji: "🗂️",
    displayMessage: "资料页还要补生日信息，继续补齐",
    displayLevel: "info",
    displayDetail: "页面临时又加了一问，把生日这栏也顺手补完整。",
  },
  "AboutYou 提交后页面仍未跳转": {
    displayEmoji: "⏳",
    displayMessage: "资料提交后仍停在当前页",
    displayLevel: "warn",
    displayDetail: "提交动作已经发出，但没有观察到下一页或 create_account 响应，需要按现场继续判断。",
  },
};

@Injectable()
export class AppLoggerService {
  createLogger(options: {
    onEntry?: (payload: LoggerObserverPayload) => Promise<void> | void;
  } = {}): RunLogger {
    const entries: LoggerEntry[] = [];

    const emit = (level: string, emoji: string, message: string, meta: Record<string, unknown> = {}): void => {
      const timestamp = nowIso();
      const normalizedMeta = normalizeMeta(meta);
      const presentation = buildLogPresentation(level, emoji, message, normalizedMeta);
      const entry = {
        timestamp,
        level,
        emoji,
        message,
        displayEmoji: presentation.displayEmoji,
        displayMessage: presentation.displayMessage,
        displayLevel: presentation.displayLevel,
        displayDetail: presentation.displayDetail,
        meta: normalizedMeta,
      };

      entries.push(entry);
      const index = entries.length - 1;
      Promise.resolve(options.onEntry?.({ index, entry })).catch(() => {});

      const suffix = formatMeta(normalizedMeta);
      // eslint-disable-next-line no-console
      console.log(`${emoji} [${timestamp}] ${message}${suffix ? ` ${suffix}` : ""}`);
    };

    return {
      entries,
      info(message, meta) {
        emit("info", "ℹ️", message, meta);
      },
      step(message, meta) {
        emit("step", "🪜", message, meta);
      },
      action(message, meta) {
        emit("action", "👉", message, meta);
      },
      mail(message, meta) {
        emit("mail", "📧", message, meta);
      },
      wait(message, meta) {
        emit("wait", "⏳", message, meta);
      },
      success(message, meta) {
        emit("success", "✅", message, meta);
      },
      warn(message, meta) {
        emit("warn", "⚠️", message, meta);
      },
      error(message, meta) {
        emit("error", "❌", message, meta);
      },
    };
  }
}

export function buildFrontendLogEntries(logs: LoggerEntry[] | null | undefined, limit?: number): LoggerEntry[] {
  if (!Array.isArray(logs) || logs.length === 0) {
    return [];
  }

  const filtered = logs
    .filter((entry) => !shouldHideLogFromFrontend(entry))
    .map((entry) => applyFrontendPresentation(entry));
  if (!Number.isFinite(limit) || !limit || limit <= 0) {
    return filtered;
  }
  return filtered.slice(-Math.trunc(limit));
}

function applyFrontendPresentation(entry: LoggerEntry): LoggerEntry {
  const presentation = buildLogPresentation(entry.level, entry.emoji, entry.message, normalizeMeta(entry.meta));

  return {
    ...entry,
    displayEmoji: entry.displayEmoji || presentation.displayEmoji,
    displayMessage: entry.displayMessage || presentation.displayMessage,
    displayLevel: entry.displayLevel || presentation.displayLevel,
    displayDetail: entry.displayDetail || presentation.displayDetail,
  };
}

function buildLogPresentation(
  level: string,
  emoji: string,
  message: string,
  meta: Record<string, unknown>,
): LogPresentation {
  const rawMessage = String(message || "").trim();
  const displayLevel = level;

  const lifecyclePresentation = buildLifecyclePresentation(rawMessage, displayLevel, meta);
  if (lifecyclePresentation) {
    return lifecyclePresentation;
  }

  if (rawMessage === "步骤执行失败，准备重试") {
    const stepName = humanizeStepName(String(meta.step || ""));
    return {
      displayEmoji: "🔁",
      displayMessage: stepName
        ? `${stepName}没站稳，马上再试一次`
        : "这一步没站稳，马上再试一次",
      displayLevel,
      displayDetail: stepName
        ? `先把${stepName}重新扶稳，再继续把流程往前推。`
        : "先把当前这一步扶稳，再继续往前赶进度。",
    };
  }

  const oauthState = extractOauthState(rawMessage);
  if (oauthState) {
    const stateLabel = humanizeOAuthState(oauthState);
    return {
      displayEmoji: "🧭",
      displayMessage: `观察到${stateLabel}`,
      displayLevel: "info",
      displayDetail: `这是页面状态观察，不是点击或提交动作。当前 URL 会决定下一步处理器。`,
    };
  }

  const signupState = extractSignupState(rawMessage);
  if (signupState) {
    const stateLabel = humanizeSignupState(signupState);
    return {
      displayEmoji: "🧭",
      displayMessage: `观察到${stateLabel}`,
      displayLevel: "info",
      displayDetail: `这是注册页状态观察，不代表刚刚执行了该页面动作。`,
    };
  }

  const resendWaitMatch = rawMessage.match(/^(\d+)\s*秒未收到验证码，尝试重发$/);
  if (resendWaitMatch) {
    const waitedSeconds = Number(resendWaitMatch[1] || 0) || 0;
    const attempt = Number(meta.attempt || 1) || 1;
    return {
      displayEmoji: "📮",
      displayMessage: `验证码还没到，已发起第 ${attempt} 次重发`,
      displayLevel: "warn",
      displayDetail: `${waitedSeconds} 秒已经等满了，这会儿是第 ${attempt} 次去敲邮箱的门。`,
    };
  }

  const mapped = FRONTEND_DIRECT_LOG_PRESENTATIONS[rawMessage];
  if (mapped) {
    return {
      displayEmoji: mapped.displayEmoji,
      displayMessage: mapped.displayMessage,
      displayLevel: mapped.displayLevel ?? displayLevel,
      displayDetail: mapped.displayDetail,
    };
  }

  return {
    displayEmoji: emoji,
    displayMessage: rawMessage,
    displayLevel,
    displayDetail: buildFallbackDisplayDetail(rawMessage, meta),
  };
}

function buildLifecyclePresentation(
  rawMessage: string,
  displayLevel: string,
  meta: Record<string, unknown>,
): LogPresentation | null {
  const lifecycleStep = extractLifecycleStep(rawMessage);
  if (!lifecycleStep) {
    return null;
  }

  const stepName = humanizeStepName(lifecycleStep.stepName);
  if (lifecycleStep.type === "start") {
    return {
      displayEmoji: "🧩",
      displayMessage: `开始处理${stepName}，先把这一步走稳`,
      displayLevel,
      displayDetail: `${stepName}已经开工，先稳稳做完，再接下一棒。`,
    };
  }

  if (lifecycleStep.type === "complete") {
    return {
      displayEmoji: "✅",
      displayMessage: `${stepName}动作已完成`,
      displayLevel: "success",
      displayDetail: buildStepCompletionDetail(stepName, meta),
    };
  }

  return {
    displayEmoji: "⏭️",
    displayMessage: `${stepName}未执行`,
    displayLevel: "info",
    displayDetail: buildStepSkipDetail(stepName, meta),
  };
}

function buildStepCompletionDetail(stepName: string, meta: Record<string, unknown>): string {
  const url = typeof meta.url === "string" ? meta.url.trim() : "";
  if (url) {
    return `${stepName}对应的动作已经执行完成，结束页面：${summarizeUrl(url)}。`;
  }
  return `${stepName}对应的动作已经执行完成，后续流程会根据页面状态继续。`;
}

function buildStepSkipDetail(stepName: string, meta: Record<string, unknown>): string {
  const reason = typeof meta.reason === "string" ? meta.reason.trim() : "";
  if (reason === "run-condition-not-met") {
    return `${stepName}的运行条件不满足，所以没有执行这个动作。`;
  }
  if (reason === "page-state-already-advanced") {
    return `页面已经越过${stepName}需要处理的状态，所以没有重复执行。`;
  }
  if (reason) {
    return `${stepName}未执行，原因：${reason}。`;
  }
  return `${stepName}未执行，只记录跳过事实。`;
}

function shouldHideLogFromFrontend(entry: LoggerEntry | null | undefined): boolean {
  const rawMessage = String(entry?.message || "").trim();
  if (!rawMessage) {
    return true;
  }
  const stepName = extractStepNameFromLifecycleLog(rawMessage);
  return FRONTEND_HIDDEN_LOG_MESSAGES.has(rawMessage)
    || Boolean(stepName && FRONTEND_HIDDEN_STEP_NAMES.has(stepName));
}

function extractStepNameFromLifecycleLog(rawMessage: string): string | null {
  return extractLifecycleStep(rawMessage)?.stepName ?? null;
}

function extractLifecycleStep(rawMessage: string): { type: "start" | "complete" | "skip"; stepName: string } | null {
  const startedMatch = rawMessage.match(/^开始步骤\s+\d+\/\d+:\s+(.+)$/);
  if (startedMatch) {
    return {
      type: "start",
      stepName: startedMatch[1].trim(),
    };
  }

  const completedMatch = rawMessage.match(/^步骤完成:\s+(.+)$/);
  if (completedMatch) {
    return {
      type: "complete",
      stepName: completedMatch[1].trim(),
    };
  }

  const skippedMatch = rawMessage.match(/^步骤跳过:\s+(.+)$/);
  if (skippedMatch) {
    return {
      type: "skip",
      stepName: skippedMatch[1].trim(),
    };
  }

  return null;
}

function extractOauthState(rawMessage: string): string | null {
  const oauthStateMatch = rawMessage.match(/^OAuth 页面状态:\s+(.+)$/);
  return oauthStateMatch?.[1]?.trim() || null;
}

function extractSignupState(rawMessage: string): string | null {
  const signupStateMatch = rawMessage.match(/^Signup 页面状态:\s+(.+)$/);
  return signupStateMatch?.[1]?.trim() || null;
}

function buildFallbackDisplayDetail(rawMessage: string, meta: Record<string, unknown>): string | undefined {
  const attempt = Number(meta.attempt || 0);
  if (attempt > 0) {
    return `当前是第 ${attempt} 次尝试`;
  }

  const url = typeof meta.url === "string" ? meta.url.trim() : "";
  if (url) {
    return `当前页面：${summarizeUrl(url)}`;
  }

  if (rawMessage.startsWith("未找到目标元素")) {
    return "页面没有进入预期状态，当前步骤无法继续";
  }

  if (rawMessage) {
    if (levelLooksLikeSuccess(rawMessage)) {
      return "这一段已经落稳了，后面的流程会继续自己往前推。";
    }
    if (levelLooksLikeWarn(rawMessage)) {
      return "这里冒了点小波动，先盯着下一步反馈，不急着乱动。";
    }
    if (levelLooksLikeError(rawMessage)) {
      return "这一步已经停住了，去看现场记录会比猜更准。";
    }
    return "当前节点还在推进，日志有新动静会继续往下刷。";
  }

  return undefined;
}

function levelLooksLikeSuccess(rawMessage: string): boolean {
  return rawMessage.includes("完成") || rawMessage.includes("成功");
}

function levelLooksLikeWarn(rawMessage: string): boolean {
  return rawMessage.includes("等待") || rawMessage.includes("重发") || rawMessage.includes("未找到");
}

function levelLooksLikeError(rawMessage: string): boolean {
  return rawMessage.includes("失败") || rawMessage.includes("错误");
}

function summarizeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.hostname}${url.pathname}`;
  } catch {
    return raw;
  }
}

function humanizeStepName(raw: string): string {
  const key = String(raw || "").trim();
  return STEP_LABELS[key] ? `「${STEP_LABELS[key]}」` : key ? `「${key}」` : "";
}

function humanizeOAuthState(raw: string): string {
  const key = String(raw || "").trim();
  return OAUTH_STATE_LABELS[key] || `OAuth ${key}`;
}

function humanizeSignupState(raw: string): string {
  const key = String(raw || "").trim();
  return SIGNUP_STATE_LABELS[key] || `注册 ${key}`;
}

function normalizeMeta(meta: Record<string, unknown>): Record<string, unknown> {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(meta).filter(([, value]) => value !== undefined && value !== ""),
  );
}

function formatMeta(meta: Record<string, unknown>): string {
  const pairs = Object.entries(meta);
  if (!pairs.length) {
    return "";
  }

  return pairs
    .map(([key, value]) => `${key}=${formatValue(value)}`)
    .join(" ");
}

function formatValue(value: unknown): string {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return JSON.stringify(value);
}
