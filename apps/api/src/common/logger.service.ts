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

const FRONTEND_HIDDEN_LOG_MESSAGES = new Set([
  "网络请求失败",
  "网络响应异常",
  "轮询邮箱收件箱",
  "邮箱收件箱已拉取",
]);

const FRONTEND_HIDDEN_STEP_NAMES = new Set([
  "switch-to-otp-login",
]);

const FRONTEND_DIRECT_LOG_PRESENTATIONS: Record<string, DirectLogPresentation> = {
  "起始页面已打开": {
    displayEmoji: "🚪",
    displayMessage: "入口页已经打开，准备进入注册流程",
    displayDetail: "接下来会自动进入注册或授权页面",
  },
  "开始拉取邮箱验证码": {
    displayEmoji: "📬",
    displayMessage: "去收件箱看看验证码到了没",
    displayLevel: "info",
    displayDetail: "只会继续识别这一轮的新验证码",
  },
  "验证码已写入运行上下文": {
    displayEmoji: "🎟️",
    displayMessage: "验证码拿到了，继续往下走",
    displayLevel: "success",
    displayDetail: "这轮流程已经拿到可用验证码",
  },
  "验证码等待期间页面出现错误页，尝试恢复": {
    displayEmoji: "🧯",
    displayMessage: "页面走岔了，正在拉回正常流程",
    displayLevel: "warn",
    displayDetail: "先恢复当前页面，再继续等验证码",
  },
  "验证码错误页恢复失败": {
    displayEmoji: "🫠",
    displayMessage: "页面还没拉回来，下一轮继续试",
    displayLevel: "warn",
    displayDetail: "这次恢复没成功，流程还会再试一次",
  },
  "验证码错误页刷新失败": {
    displayEmoji: "🫠",
    displayMessage: "页面刷新没成功，先继续撑住",
    displayLevel: "warn",
    displayDetail: "刷新没拉回页面，暂时继续观察",
  },
  "验证码重发按钮已点击": {
    displayEmoji: "📨",
    displayMessage: "已经帮你点了重发，再等一会",
    displayLevel: "success",
    displayDetail: "系统已发起下一轮验证码请求",
  },
  "验证码重发已点击，但尚未确认发送": {
    displayEmoji: "📨",
    displayMessage: "重发已经点下去了，先等系统确认发送",
    displayLevel: "warn",
    displayDetail: "这轮先不继续连点，等下一轮正常窗口再判断",
  },
  "验证码重发按钮未找到，继续等待": {
    displayEmoji: "🔎",
    displayMessage: "这页没看到重发入口，先继续等码",
    displayLevel: "warn",
    displayDetail: "暂时找不到重发按钮，先不乱点页面",
  },
  "5 分钟内仍未收到验证码，任务结束": {
    displayEmoji: "⌛",
    displayMessage: "等了 5 分钟还是没收到验证码，这轮先停下",
    displayLevel: "warn",
    displayDetail: "这轮等待已经超时，后面需要重新发起",
  },
  "浏览器已启动": {
    displayEmoji: "🚀",
    displayMessage: "浏览器已经就位，准备开跑",
    displayLevel: "success",
    displayDetail: "运行环境已经拉起成功",
  },
  "浏览器已连接": {
    displayEmoji: "🧭",
    displayMessage: "浏览器调试连接已经接通",
    displayLevel: "success",
    displayDetail: "当前流程已经能接管浏览器页面",
  },
  "流程执行完成": {
    displayEmoji: "🎉",
    displayMessage: "这一轮顺利跑完了",
    displayLevel: "success",
    displayDetail: "主流程已经执行结束",
  },
  "运行开始": {
    displayEmoji: "▶️",
    displayMessage: "这一轮已经开始跑了",
    displayLevel: "info",
    displayDetail: "任务已进入执行状态",
  },
  "运行完成": {
    displayEmoji: "🏁",
    displayMessage: "这一轮已经结束，结果已落库",
    displayLevel: "success",
    displayDetail: "运行结果已经保存到本地记录",
  },
  "运行失败": {
    displayEmoji: "💥",
    displayMessage: "这一轮没跑通，已经停在出错点",
    displayLevel: "error",
    displayDetail: "可以直接在运行记录里看这次停下的位置",
  },
  "运行已手动停止": {
    displayEmoji: "🛑",
    displayMessage: "已经按你的要求停下",
    displayLevel: "warn",
    displayDetail: "当前运行已被手动终止",
  },
  "任务已停止，终止当前流程": {
    displayEmoji: "🛑",
    displayMessage: "已经按你的要求停下",
    displayLevel: "warn",
    displayDetail: "当前流程已停止，不会再继续推进",
  },
  "Sub2API 上传成功": {
    displayEmoji: "🔗",
    displayMessage: "结果已经同步出去",
    displayLevel: "success",
    displayDetail: "本轮结果已推送到外部接口",
  },
  "Sub2API 上传失败": {
    displayEmoji: "🪫",
    displayMessage: "结果同步没成功，后面可以单独补",
    displayLevel: "warn",
    displayDetail: "外部同步失败，但本地结果仍然保留",
  },
  "Sub2API 同步成功": {
    displayEmoji: "🔗",
    displayMessage: "外部同步已经完成",
    displayLevel: "success",
    displayDetail: "本轮记录已经写到外部系统",
  },
  "Sub2API 同步失败": {
    displayEmoji: "🪫",
    displayMessage: "外部同步没成功，但本地结果还在",
    displayLevel: "warn",
    displayDetail: "不影响本地结果，后面可以单独补同步",
  },
  "OAuth callback 已捕获": {
    displayEmoji: "🎯",
    displayMessage: "授权回调已经拿到，快收尾了",
    displayLevel: "success",
    displayDetail: "当前已经拿到最终授权返回",
  },
  "OAuth 密码页已进入，直接切换一次性验证码登录": {
    displayEmoji: "🔐",
    displayMessage: "OAuth 直接走邮箱验证码登录",
    displayLevel: "info",
    displayDetail: "这轮不再尝试密码，直接切到验证码这条主路径",
  },
  "未检测到 about-you 页面，跳过资料填写": {
    displayEmoji: "🌿",
    displayMessage: "这轮没有资料页，直接往下走",
    displayLevel: "success",
    displayDetail: "当前流程不需要补资料，直接继续下一步",
  },
  "开始填写 about-you": {
    displayEmoji: "🪪",
    displayMessage: "开始完善资料，先把基本信息填好",
    displayLevel: "info",
    displayDetail: "当前正在填写姓名等基础资料",
  },
  "about-you 出现年龄/生日字段，开始补填": {
    displayEmoji: "🗂️",
    displayMessage: "资料页还要补生日信息，继续补齐",
    displayLevel: "info",
    displayDetail: "页面追加了年龄或生日字段，继续完成资料",
  },
  "about-you 提交后页面仍未跳转": {
    displayEmoji: "⏳",
    displayMessage: "资料已经提交，正在等页面进入下一步",
    displayLevel: "warn",
    displayDetail: "当前还在等待资料页跳转结果",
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
      const entry: LoggerEntry = {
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
  const displayLevel = rawMessage.startsWith("步骤跳过:") ? "success" : level;

  const lifecyclePresentation = buildLifecyclePresentation(rawMessage, displayLevel);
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
        ? `系统会马上重试${stepName}`
        : "系统会马上重试当前这一步",
    };
  }

  const oauthState = extractOauthState(rawMessage);
  if (oauthState) {
    return {
      displayEmoji: "🧭",
      displayMessage: `已进入${humanizeOAuthState(oauthState)}`,
      displayLevel: "info",
      displayDetail: `当前页面状态是${humanizeOAuthState(oauthState)}`,
    };
  }

  if (rawMessage === "30 秒未收到验证码，尝试重发") {
    const attempt = Number(meta.attempt || 1) || 1;
    return {
      displayEmoji: "📮",
      displayMessage: `验证码还没到，已发起第 ${attempt} 次重发`,
      displayLevel: "warn",
      displayDetail: `已经等满 30 秒，这次是第 ${attempt} 次重发`,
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

function buildLifecyclePresentation(rawMessage: string, displayLevel: string): LogPresentation | null {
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
      displayDetail: `${stepName}正在执行，完成后会自动继续下一步`,
    };
  }

  if (lifecycleStep.type === "complete") {
    return {
      displayEmoji: "✅",
      displayMessage: `${stepName}已完成，继续往下走`,
      displayLevel: "success",
      displayDetail: `${stepName}已经满足继续执行条件`,
    };
  }

  return {
    displayEmoji: "🌿",
    displayMessage: `${stepName}这一步不用做，直接略过`,
    displayLevel: "success",
    displayDetail: `${stepName}当前不需要执行，流程直接往下推进`,
  };
}

function shouldHideLogFromFrontend(entry: LoggerEntry | null | undefined): boolean {
  const rawMessage = String(entry?.message || "").trim();
  if (!rawMessage) {
    return true;
  }
  const stepName = extractStepNameFromLifecycleLog(rawMessage);
  if (stepName && FRONTEND_HIDDEN_STEP_NAMES.has(stepName)) {
    return true;
  }
  return FRONTEND_HIDDEN_LOG_MESSAGES.has(rawMessage);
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

  return undefined;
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
  const stepMap: Record<string, string> = {
    "open-signup-modal": "打开注册入口",
    "fill-email": "填写邮箱",
    "submit-email": "提交邮箱",
    "fill-password": "填写密码",
    "submit-password-step": "提交密码",
    "fill-verification-code": "填写验证码",
    "submit-verification-code": "提交验证码",
    "about-you": "完善资料",
  };
  return stepMap[key] ? `「${stepMap[key]}」` : key ? `「${key}」` : "";
}

function humanizeOAuthState(raw: string): string {
  const key = String(raw || "").trim();
  const stateMap: Record<string, string> = {
    email: "OAuth 邮箱页",
    password: "OAuth 密码页",
    email_otp: "OAuth 邮箱验证码页",
    consent: "OAuth 授权确认页",
    callback: "OAuth 回调页",
    about_you: "OAuth 资料页",
    add_phone: "OAuth 手机号页",
    error: "OAuth 错误页",
  };
  return stateMap[key] || `OAuth ${key}`;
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
