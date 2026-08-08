import fs from "fs";
import path from "path";

import { nowIso } from "../../../platform/time/datetime";
import type {
  AutomationConfig,
  AutomationPage,
  AutomationRequest,
  AutomationResponse,
  BrowserInfo,
} from "../automation.types";
import type { AutomationSourceDriver } from "../sources/types";

export const AUTOMATION_RUN_WATCHDOG_TIMEOUT_MS = 45 * 60 * 1000;
export const AUTOMATION_RUN_WATCHDOG_REASON = "run_watchdog_timeout";
const STARTUP_NAVIGATION_REPLAYABLE_CODE = "startup_navigation_replayable";

type StartupNavigationReplayableError = Error & {
  code?: string;
  startUrl?: string;
  detail?: string;
  currentUrl?: string;
};

export function resolveStartUrl(config: AutomationConfig, sourceDriver: AutomationSourceDriver): string {
  return config.startUrl || sourceDriver.defaultStartUrl;
}

export function createStartupNavigationReplayableError(
  url: string,
  error: unknown,
  page?: AutomationPage,
): Error {
  const detail = errorMessage(error);
  return Object.assign(new Error(`起始页面打开失败，可重启浏览器后重放: ${url}. ${detail}`), {
    code: STARTUP_NAVIGATION_REPLAYABLE_CODE,
    startUrl: url,
    detail,
    currentUrl: String(page?.url?.() || ""),
  });
}

export function isStartupNavigationReplayableError(error: unknown): boolean {
  return Boolean(
    (error as StartupNavigationReplayableError | null | undefined)?.code
      === STARTUP_NAVIGATION_REPLAYABLE_CODE,
  );
}

export function normalizeStartupNavigationReplayError(error: unknown): Error {
  const replayError = error as StartupNavigationReplayableError | null | undefined;
  const startUrl = String(replayError?.startUrl || "");
  const detail = String(replayError?.detail || replayError?.message || error || "");
  const currentUrl = String(replayError?.currentUrl || "");
  const suffix = currentUrl ? `，当前页面: ${currentUrl}` : "";
  return new Error(`起始页面打开失败，浏览器重启后仍未恢复: ${startUrl}. ${detail}${suffix}`);
}

export function buildSmsPreflightLogMeta(config: AutomationConfig): Record<string, unknown> {
  if (config.sms.provider === "sms-pool") {
    return {
      service: config.sms.smsPoolService,
      country: config.sms.smsPoolCountry,
      pool: config.sms.smsPoolPool || null,
      preferredPhoneNumber: config.sms.smsPoolPreferredPhoneNumber || null,
      maxPrice: config.sms.smsPoolMaxPrice,
    };
  }

  if (config.sms.provider === "smsbower") {
    return {
      service: config.sms.smsBowerService,
      country: config.sms.smsBowerCountry,
      preferredPhoneNumber: config.sms.smsBowerPreferredPhoneNumber || null,
      minPrice: config.sms.smsBowerMinPrice,
      maxPrice: config.sms.smsBowerMaxPrice,
    };
  }

  if (config.sms.provider === "grizzlysms") {
    return {
      service: config.sms.grizzlySmsService,
      country: config.sms.grizzlySmsCountry,
      preferredPhoneNumber: config.sms.grizzlySmsPreferredPhoneNumber || null,
      minPrice: config.sms.grizzlySmsMinPrice,
      maxPrice: config.sms.grizzlySmsMaxPrice,
    };
  }

  return {
    service: config.sms.heroSmsService,
    country: config.sms.heroSmsCountry,
    operator: config.sms.heroSmsOperator || null,
    minPrice: config.sms.heroSmsMinPrice,
    maxPrice: config.sms.heroSmsMaxPrice,
  };
}

export function artifactStateForPreflight(params: {
  runId: string;
  startedAt: string;
  startUrl: string;
  email: string;
  signupScenario: string;
  mode: "run" | "oauth-only";
}): Record<string, unknown> {
  return {
    runId: params.runId,
    startUrl: params.startUrl,
    email: params.email,
    browser: null,
    signupScenario: params.signupScenario,
    mode: params.mode,
    status: "started",
    startedAt: params.startedAt,
  };
}

export function buildPreflightBrowserInfo(config: AutomationConfig): BrowserInfo {
  return {
    provider: "cloakbrowser",
    profile: config.browser.profile,
    requestedExecutablePath: config.browser.path,
    actualExecutablePath: config.browser.path,
    browserVersion: "",
    headless: false,
    fingerprintSeedUsed: config.browser.fingerprintSeed,
    lifecycleState: "closed",
  };
}

export function resolveRunWatchdogTimeoutMs(config: AutomationConfig): number {
  const navigationTimeoutMs = Number(config.package.navigationTimeoutMs);
  const derivedTimeoutMs = Number.isFinite(navigationTimeoutMs) && navigationTimeoutMs > 0
    ? navigationTimeoutMs * 90
    : 0;
  return Math.max(AUTOMATION_RUN_WATCHDOG_TIMEOUT_MS, derivedTimeoutMs);
}

export function createAutomationStopError(
  stopState: { reason: string },
  watchdogTimeoutMs: number,
): Error {
  if (stopState.reason === AUTOMATION_RUN_WATCHDOG_REASON) {
    const timeoutMinutes = Math.round(watchdogTimeoutMs / 60000);
    return new Error(`任务运行超过最大时长: ${timeoutMinutes} 分钟`);
  }
  return new Error("任务已停止");
}

export function writeRunRecord(artifactsDir: string, record: Record<string, unknown>): void {
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.writeFileSync(path.join(artifactsDir, "run.json"), `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

export function safeCurrentUrl(page: AutomationPage): string {
  try {
    return String(page.url() || "");
  } catch (error) {
    return "";
  }
}

export function attachNetworkObservers(page: AutomationPage, state: { observedPages: WeakSet<object> }): void {
  if (!page || typeof page !== "object" || typeof page.on !== "function" || state.observedPages.has(page)) {
    return;
  }
  state.observedPages.add(page);

  page.on("requestfailed", (request: AutomationRequest) => {
    const url = asString(request?.url?.());
    const method = asString(request?.method?.());
    const resourceType = asString(request?.resourceType?.());
    const errorText = asString(request?.failure?.()?.errorText);
    if (shouldIgnoreNetworkFailure({
      url,
      resourceType,
      errorText,
    })) {
      return;
    }
    void Promise.resolve(page?.__recordRunEvent?.({
      eventType: "network",
      timestamp: nowIso(),
      level: "warn",
      emoji: "🌐",
      message: "网络请求失败",
      meta: {
        url,
        method,
        resourceType,
        errorText,
      },
    })).catch(() => {});
  });

  page.on("response", (response: AutomationResponse) => {
    const status = Number(response?.status?.() ?? 0);
    if (status < 400) {
      return;
    }
    const request = response?.request?.();
    const resourceType = asString(request?.resourceType?.());
    if (resourceType && !["document", "xhr", "fetch"].includes(resourceType)) {
      return;
    }
    const url = asString(response?.url?.());
    if (shouldIgnoreNetworkResponse({
      url,
      resourceType,
      status,
    })) {
      return;
    }
    void Promise.resolve(page?.__recordRunEvent?.({
      eventType: "network",
      timestamp: nowIso(),
      level: status >= 500 ? "error" : "warn",
      emoji: status >= 500 ? "🚨" : "⚠️",
      message: "网络响应异常",
      meta: {
        url,
        method: asString(request?.method?.()),
        resourceType,
        status,
      },
    })).catch(() => {});
  });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || "")
    : String(error || "");
}

function shouldIgnoreNetworkFailure(params: {
  url: string;
  resourceType: string;
  errorText: string;
}): boolean {
  const { url, resourceType, errorText } = params;
  const normalizedUrl = url.toLowerCase();
  const normalizedError = errorText.toLowerCase();

  if (normalizedError.includes("err_aborted")) {
    return true;
  }

  if (resourceType && !["document", "xhr", "fetch"].includes(resourceType)) {
    return true;
  }

  if (isCloudflareChallengeUrl(normalizedUrl)) {
    return true;
  }

  if (isOpenAiTelemetryNoiseUrl(normalizedUrl)) {
    return true;
  }

  return false;
}

function shouldIgnoreNetworkResponse(params: {
  url: string;
  resourceType: string;
  status: number;
}): boolean {
  const { url, resourceType, status } = params;
  const normalizedUrl = url.toLowerCase();

  if (resourceType && !["document", "xhr", "fetch"].includes(resourceType)) {
    return true;
  }

  if (isCloudflareChallengeUrl(normalizedUrl) && status < 500) {
    return true;
  }

  if (isOpenAiTelemetryNoiseUrl(normalizedUrl)) {
    return true;
  }

  return false;
}

function isCloudflareChallengeUrl(url: string): boolean {
  return url.includes("/cdn-cgi/challenge-platform/");
}

function isOpenAiTelemetryNoiseUrl(url: string): boolean {
  return url.includes("auth.openai.com/awe/api/v2/rum");
}

function asString(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}
