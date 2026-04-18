import {
  errorCategoryLabel,
  summarizeRuntimeError,
} from "@/lib/runtime-errors";
import { errorPillTone } from "@/lib/runtime-errors";
import type { RuntimeRun } from "./types";

export function runtimeStatusPillClass(status: unknown): string {
  const normalized = String(status || "").trim();
  if (normalized === "completed")
    return "runtime-error-pill runtime-error-pill--manual";
  if (normalized === "failed")
    return "runtime-error-pill runtime-error-pill--danger";
  if (normalized === "running" || normalized === "starting")
    return "runtime-error-pill runtime-error-pill--warning";
  return "runtime-error-pill runtime-error-pill--neutral";
}

export function runtimeStatusLabel(status: unknown): string {
  const normalized = String(status || "").trim();
  if (normalized === "completed")
    return "已完成";
  if (normalized === "failed")
    return "已失败";
  if (normalized === "running")
    return "运行中";
  if (normalized === "starting")
    return "启动中";
  return "未知";
}

export function runtimeResultLabel(run: RuntimeRun): string {
  if (String(run?.status || "") === "failed")
    return errorCategoryLabel(run?.errorCategory);
  if (String(run?.status || "") === "completed")
    return "顺利到站";
  if (String(run?.status || "") === "running")
    return "正在推进";
  if (String(run?.status || "") === "starting")
    return "热身中";
  return "待确认";
}

export function runtimeResultIcon(run: RuntimeRun): string {
  if (String(run?.status || "") === "failed")
    return "icon-[mdi--alert-circle-outline]";
  if (String(run?.status || "") === "completed")
    return "icon-[mdi--check-decagram-outline]";
  if (String(run?.status || "") === "running")
    return "icon-[mdi--progress-clock]";
  if (String(run?.status || "") === "starting")
    return "icon-[mdi--rocket-launch-outline]";
  return "icon-[mdi--help-circle-outline]";
}

export function runtimeRecommendationLabel(run: RuntimeRun): string {
  if (String(run?.status || "") === "failed")
    return run?.retryable === true ? "可重试" : run?.retryable === false ? "不建议重试" : "需人工判断";
  if (String(run?.status || "") === "completed")
    return "可以收工";
  return "继续观察";
}

export function runtimeRecommendationIcon(run: RuntimeRun): string {
  if (String(run?.status || "") === "failed")
    return run?.retryable === true ? "icon-[mdi--refresh]" : run?.retryable === false ? "icon-[mdi--pause-circle-outline]" : "icon-[mdi--account-search-outline]";
  if (String(run?.status || "") === "completed")
    return "icon-[mdi--coffee-outline]";
  return "icon-[mdi--eye-outline]";
}

export function summarizeLatestRun(run: RuntimeRun): string {
  if (String(run?.status || "") === "failed")
    return summarizeRuntimeError({
      ...run,
      errorCategory: run.errorCategory ?? undefined,
      errorText: run.errorText ?? undefined,
      finalUrl: run.finalUrl ?? undefined,
      retryable: run.retryable ?? undefined,
    });
  if (String(run?.status || "") === "completed")
    return run?.finalUrl ? "这轮跑通了，回调地址也拿到了。" : "这轮顺利收尾。";
  if (String(run?.status || "") === "running")
    return "还在往前推，画面和日志会继续刷新。";
  if (String(run?.status || "") === "starting")
    return "浏览器和运行上下文正在拉起。";
  return "最近一条运行记录已生成。";
}

export function summarizeLatestRunIcon(run: RuntimeRun): string {
  if (String(run?.status || "") === "failed")
    return "icon-[mdi--alert-outline]";
  if (String(run?.status || "") === "completed")
    return "icon-[mdi--sparkles]";
  if (String(run?.status || "") === "running")
    return "icon-[mdi--waveform]";
  if (String(run?.status || "") === "starting")
    return "icon-[mdi--timer-sand]";
  return "icon-[mdi--history]";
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
