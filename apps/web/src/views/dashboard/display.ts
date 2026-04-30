import {
  errorCategoryLabel,
  summarizeRuntimeError,
} from "@/lib/runtime-errors";
import { errorPillTone } from "@/lib/runtime-errors";
import type { RuntimeRun } from "./types";

const MAILBOX_POOL_EMPTY_WARNING = "邮箱池已空，请补充账号";

type RuntimeStatusMeta = {
  pillTone: "manual" | "warning" | "danger" | "neutral";
  statusLabel: string;
  resultLabel: string | ((run: RuntimeRun) => string);
  resultIcon: string;
  recommendationLabel: string | ((run: RuntimeRun) => string);
  recommendationIcon: string | ((run: RuntimeRun) => string);
  summary: string | ((run: RuntimeRun) => string);
  summaryIcon: string;
};

const RUNTIME_STATUS_META: Record<string, RuntimeStatusMeta> = {
  completed: {
    pillTone: "manual",
    statusLabel: "已完成",
    resultLabel: "顺利到站",
    resultIcon: "icon-[mdi--check-decagram-outline]",
    recommendationLabel: "可以收工",
    recommendationIcon: "icon-[mdi--coffee-outline]",
    summary: (run) => run?.finalUrl ? "这轮跑通了，回调地址也拿到了。" : "这轮顺利收尾。",
    summaryIcon: "icon-[mdi--sparkles]",
  },
  failed: {
    pillTone: "danger",
    statusLabel: "已失败",
    resultLabel: (run) => errorCategoryLabel(run?.errorCategory),
    resultIcon: "icon-[mdi--alert-circle-outline]",
    recommendationLabel: (run) => run?.retryable === true ? "可重试" : run?.retryable === false ? "不建议重试" : "需人工判断",
    recommendationIcon: (run) => run?.retryable === true ? "icon-[mdi--refresh]" : run?.retryable === false ? "icon-[mdi--pause-circle-outline]" : "icon-[mdi--account-search-outline]",
    summary: (run) => summarizeRuntimeErrorForRun(run),
    summaryIcon: "icon-[mdi--alert-outline]",
  },
  warning: {
    pillTone: "warning",
    statusLabel: "警告",
    resultLabel: (run) => errorCategoryLabel(run?.errorCategory) || "警告",
    resultIcon: "icon-[mdi--alert-outline]",
    recommendationLabel: "补充邮箱",
    recommendationIcon: "icon-[mdi--email-alert-outline]",
    summary: (run) => summarizeRuntimeErrorForRun(run, MAILBOX_POOL_EMPTY_WARNING) || MAILBOX_POOL_EMPTY_WARNING,
    summaryIcon: "icon-[mdi--email-alert-outline]",
  },
  running: {
    pillTone: "warning",
    statusLabel: "运行中",
    resultLabel: "正在推进",
    resultIcon: "icon-[mdi--progress-clock]",
    recommendationLabel: "继续观察",
    recommendationIcon: "icon-[mdi--eye-outline]",
    summary: "还在往前推，画面和日志会继续刷新。",
    summaryIcon: "icon-[mdi--waveform]",
  },
  starting: {
    pillTone: "warning",
    statusLabel: "启动中",
    resultLabel: "热身中",
    resultIcon: "icon-[mdi--rocket-launch-outline]",
    recommendationLabel: "继续观察",
    recommendationIcon: "icon-[mdi--eye-outline]",
    summary: "浏览器和运行上下文正在拉起。",
    summaryIcon: "icon-[mdi--timer-sand]",
  },
};

const DEFAULT_RUNTIME_STATUS_META: RuntimeStatusMeta = {
  pillTone: "neutral",
  statusLabel: "未知",
  resultLabel: "待确认",
  resultIcon: "icon-[mdi--help-circle-outline]",
  recommendationLabel: "继续观察",
  recommendationIcon: "icon-[mdi--eye-outline]",
  summary: "最近一条运行记录已生成。",
  summaryIcon: "icon-[mdi--history]",
};

export function runtimeStatusPillClass(status: unknown): string {
  return `runtime-error-pill runtime-error-pill--${getRuntimeStatusMeta(status).pillTone}`;
}

export function runtimeStatusLabel(status: unknown): string {
  return getRuntimeStatusMeta(status).statusLabel;
}

export function runtimeResultLabel(run: RuntimeRun): string {
  return resolveMetaValue(getRuntimeStatusMeta(run?.status).resultLabel, run);
}

export function runtimeResultIcon(run: RuntimeRun): string {
  return getRuntimeStatusMeta(run?.status).resultIcon;
}

export function runtimeRecommendationLabel(run: RuntimeRun): string {
  return resolveMetaValue(getRuntimeStatusMeta(run?.status).recommendationLabel, run);
}

export function runtimeRecommendationIcon(run: RuntimeRun): string {
  return resolveMetaValue(getRuntimeStatusMeta(run?.status).recommendationIcon, run);
}

export function summarizeLatestRun(run: RuntimeRun): string {
  return resolveMetaValue(getRuntimeStatusMeta(run?.status).summary, run);
}

export function summarizeLatestRunIcon(run: RuntimeRun): string {
  return getRuntimeStatusMeta(run?.status).summaryIcon;
}

export function logMessageClass(level: string | undefined): string {
  if (level === "success")
    return "text-(--ui-success)";
  if (level === "warn")
    return "text-(--ui-warning)";
  if (level === "error")
    return "text-(--ui-danger)";
  return "text-(--ui-text)";
}

export function errorPillClass(category: unknown): string {
  return `runtime-error-pill runtime-error-pill--${errorPillTone(category)}`;
}

function getRuntimeStatusMeta(status: unknown): RuntimeStatusMeta {
  return RUNTIME_STATUS_META[String(status || "").trim()] ?? DEFAULT_RUNTIME_STATUS_META;
}

function resolveMetaValue(value: string | ((run: RuntimeRun) => string), run: RuntimeRun): string {
  return typeof value === "function" ? value(run) : value;
}

function summarizeRuntimeErrorForRun(run: RuntimeRun, fallbackErrorText?: string): string {
  return summarizeRuntimeError({
    ...run,
    errorCategory: run.errorCategory ?? undefined,
    errorText: run.errorText ?? fallbackErrorText,
    finalUrl: run.finalUrl ?? undefined,
    retryable: run.retryable ?? undefined,
  });
}
