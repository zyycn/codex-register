import { isOpenAiErrorPage, resolveFlowDelayMs } from "./browser.utils";
import type { AutomationIdentity, RunLogger } from "./automation.types";

export const MAIL_VERIFICATION_TIMEOUT_MS = 60000;

const DEFAULT_VERIFICATION_TIMEOUT_MS = MAIL_VERIFICATION_TIMEOUT_MS;
const DEFAULT_RESEND_AFTER_MS = 60000;
const DEFAULT_POLL_MS = 700;
const DEFAULT_RESEND_CONFIRM_RETRY_MS = 5000;
const ERROR_PAGE_RECOVERY_COOLDOWN_MS = 5000;
const DEFAULT_MAX_CONSECUTIVE_ERROR_PAGE_RECOVERIES = 3;
const VERIFICATION_SUBJECT_ALLOW_PATTERNS: Array<string | RegExp> = [
  /(openai|chatgpt).*(code|otp|one[-\s]?time|temporary|verification|verify|代码|验证码|驗證碼)/i,
  /(code|otp|one[-\s]?time|temporary|verification|verify|代码|验证码|驗證碼).*(openai|chatgpt)/i,
];
const VERIFICATION_SUBJECT_IGNORE_PATTERNS = [
  "several accounts created for openai",
];
const RESEND_BUTTON_PATTERNS = [
  "重新发送",
  "重新寄送",
  "重发",
  "再次发送",
  "发送新代码",
  "send again",
  "resend",
  "send new code",
];
const RESEND_SUCCESS_PATTERNS = [
  "已发送",
  "send in",
  "resend in",
  "seconds",
  "秒后",
  "验证码已发送",
  "code sent",
  "new code",
];

type ResendActionResult = void | {
  clicked?: boolean;
  confirmed?: boolean;
  confirmation?: string;
  status?: number;
  url?: string;
};

type NormalizedResendActionResult = {
  clicked: boolean;
  confirmed: boolean;
  confirmation: string;
  status: number;
  url: string;
};

type VerificationElementHandle = {
  boundingBox?: () => Promise<{ width: number; height: number } | null>;
  isVisible?: () => Promise<boolean>;
  dispose?: () => Promise<void>;
};

type VerificationResponse = {
  url?: () => string;
  status?: () => number;
  request?: () => {
    method?: () => string;
    resourceType?: () => string;
  };
};

type VerificationPage = {
  url?: () => string;
  click?: (
    selector: string,
    options?: {
      timeout?: number;
      force?: boolean;
    },
  ) => Promise<unknown>;
  reload?: (options: { waitUntil: "domcontentloaded"; timeout: number }) => Promise<unknown>;
  evaluate?: <T, TArgs extends unknown[]>(
    pageFunction: (...args: TArgs) => T | Promise<T>,
    ...args: TArgs
  ) => Promise<T>;
  waitForResponse?: (
    predicate: (response: VerificationResponse) => boolean,
    options: { timeout: number },
  ) => Promise<VerificationResponse | null>;
  waitForFunction?: <TArg>(
    pageFunction: (arg: TArg) => boolean,
    arg: TArg,
    options: { timeout: number },
  ) => Promise<unknown>;
  $?: (selector: string) => Promise<VerificationElementHandle | null>;
};

export async function waitForVerificationCodeWithResend({
  context,
  logger,
  timeoutMs = DEFAULT_VERIFICATION_TIMEOUT_MS,
  resendAfterMs = DEFAULT_RESEND_AFTER_MS,
  senderHint = "openai",
  codePattern = "",
  resendAction,
  page,
  recoverPage,
  maxConsecutiveErrorPageRecoveries = DEFAULT_MAX_CONSECUTIVE_ERROR_PAGE_RECOVERIES,
  now = () => Date.now(),
  sleep = delay,
}: {
  context: AutomationIdentity;
  logger: RunLogger;
  timeoutMs?: number;
  resendAfterMs?: number;
  senderHint?: string;
  codePattern?: string;
  resendAction?: () => Promise<ResendActionResult>;
  page?: VerificationPage;
  recoverPage?: (page: VerificationPage) => Promise<void>;
  maxConsecutiveErrorPageRecoveries?: number;
  now?: () => number;
  sleep?: (timeoutMs: number) => Promise<void>;
}): Promise<string> {
  if (!context.mailProvider || !context.mailboxAccount) {
    throw new Error("verificationCode 需要配置 mail provider");
  }

  logger?.mail("开始拉取邮箱验证码", {
    email: context.email,
  });

  let settled = false;
  let resolvedCode = "";
  let settledError: unknown = null;

  const startedAt = now();
  const initialWindowStartMs = normalizeTimestampMsValue(context.mailVerificationRequestedAtMs) || startedAt;
  const deadline = startedAt + timeoutMs;
  const resendEnabled = Boolean(resendAction);
  let nextResendAt = resendEnabled ? startedAt + resendAfterMs : Number.POSITIVE_INFINITY;
  let resendAttempt = 0;
  let lastErrorRecoveryAt = -Infinity;
  let consecutiveErrorPageRecoveries = 0;
  let consecutiveUnrecoverableRecoveries = 0;
  let activeWindowStartMs = initialWindowStartMs;

  const codePromise = Promise.resolve(
    context.mailProvider.getVerificationCode({
      account: context.mailboxAccount,
      timeoutMs,
      senderHint,
      codePattern,
      subjectAllowPatterns: VERIFICATION_SUBJECT_ALLOW_PATTERNS,
      subjectIgnorePatterns: VERIFICATION_SUBJECT_IGNORE_PATTERNS,
      notBeforeMs: () => activeWindowStartMs,
      assertNotStopped: context.assertNotStopped,
    }),
  );
  codePromise.then(
    (code) => {
      settled = true;
      resolvedCode = String(code || "").trim();
    },
    (error) => {
      settled = true;
      settledError = error;
    },
  );

  while (now() < deadline) {
    await context.assertNotStopped?.();

    const onErrorPage = page ? await isOpenAiErrorPage(page) : false;
    if (onErrorPage) {
      const activePage = page;
      if (!activePage) {
        continue;
      }
      const current = now();
      if (current - lastErrorRecoveryAt >= ERROR_PAGE_RECOVERY_COOLDOWN_MS) {
        lastErrorRecoveryAt = current;
        consecutiveErrorPageRecoveries += 1;
        logger?.warn("验证码等待期间页面出现错误页，尝试恢复", {
          email: context.email,
          url: typeof activePage.url === "function" ? activePage.url() : "",
          attempt: consecutiveErrorPageRecoveries,
        });
        if (typeof activePage.reload === "function") {
          logger?.info("验证码错误页已触发刷新", {
            email: context.email,
            attempt: consecutiveErrorPageRecoveries,
          });
          await Promise.resolve(activePage.reload({
            waitUntil: "domcontentloaded",
            timeout: Math.min(15000, timeoutMs),
          })).catch((error) => {
            logger?.warn("验证码错误页刷新失败", {
              email: context.email,
              message: formatError(error),
              attempt: consecutiveErrorPageRecoveries,
            });
          });
        }
        if (recoverPage) {
          await recoverPage(activePage).catch((error) => {
            logger?.warn("验证码错误页恢复失败", {
              email: context.email,
              message: formatError(error),
              attempt: consecutiveErrorPageRecoveries,
            });
          });
        } else if (typeof activePage.reload === "function") {
          // already reloaded above
        } else {
          logger?.warn("验证码错误页无法恢复，当前页面不支持刷新", {
            email: context.email,
            attempt: consecutiveErrorPageRecoveries,
          });
        }
        const otpInputVisible = await isVerificationCodeInputVisible(activePage);
        let resendConfirmedAfterRecovery = false;
        if (!otpInputVisible && resendAction) {
          const resendResult = normalizeResendActionResult(await resendAction().catch((error) => {
            logger?.warn("验证码错误页恢复后重发失败", {
              email: context.email,
              message: formatError(error),
              attempt: consecutiveErrorPageRecoveries,
            });
            return undefined;
          }));
          if (resendResult.confirmed) {
            resendConfirmedAfterRecovery = true;
            activeWindowStartMs = current;
            nextResendAt = current + resendAfterMs;
            logger?.info("验证码错误页恢复后重发请求已确认", {
              email: context.email,
              attempt: consecutiveErrorPageRecoveries,
              confirmation: resendResult.confirmation,
              status: resendResult.status || undefined,
              url: resendResult.url || undefined,
            });
          } else if (resendResult.clicked) {
            nextResendAt = current + resendAfterMs;
            logger?.warn("验证码错误页恢复后已点击重发，但尚未确认发送", {
              email: context.email,
              attempt: consecutiveErrorPageRecoveries,
              confirmation: resendResult.confirmation,
            });
          }
        }
        if (otpInputVisible || resendConfirmedAfterRecovery) {
          consecutiveUnrecoverableRecoveries = 0;
        } else {
          consecutiveUnrecoverableRecoveries += 1;
          logger?.warn("验证码错误页恢复后未找到重发按钮", {
            email: context.email,
            attempt: consecutiveErrorPageRecoveries,
            recoveryFailures: consecutiveUnrecoverableRecoveries,
          });
          if (consecutiveUnrecoverableRecoveries >= maxConsecutiveErrorPageRecoveries) {
            logger?.error("验证码页恢复失败，终止当前任务", {
              email: context.email,
              attempt: consecutiveErrorPageRecoveries,
              recoveryFailures: consecutiveUnrecoverableRecoveries,
            });
            throw new Error(`otp_page_unrecoverable: resend_button_missing_after_recovery: ${context.email}`);
          }
        }
        if (consecutiveErrorPageRecoveries >= maxConsecutiveErrorPageRecoveries) {
          logger?.error("验证码页连续进入错误页，终止当前任务", {
            email: context.email,
            url: typeof activePage.url === "function" ? activePage.url() : "",
            attempt: consecutiveErrorPageRecoveries,
          });
          throw new Error(`验证码页连续 ${consecutiveErrorPageRecoveries} 次进入错误页: ${context.email}`);
        }
      }
    } else {
      consecutiveErrorPageRecoveries = 0;
      consecutiveUnrecoverableRecoveries = 0;
    }

    if (settled) {
      if (settledError) {
        throw settledError;
      }
      context.verificationCode = resolvedCode;
      logger?.mail("验证码已写入运行上下文", {
        code: maskSecret(resolvedCode),
      });
      return resolvedCode;
    }

    const current = now();
    if (resendEnabled && current >= nextResendAt) {
      resendAttempt += 1;
      logger?.warn(`${Math.round(resendAfterMs / 1000)} 秒未收到验证码，尝试重发`, {
        email: context.email,
        attempt: resendAttempt,
      });
      if (resendAction) {
        const resendResult = normalizeResendActionResult(await resendAction().catch((error) => {
          logger?.warn("验证码重发按钮点击失败，继续等待", {
            email: context.email,
            message: formatError(error),
            attempt: resendAttempt,
          });
          return undefined;
        }));
        if (resendResult.confirmed) {
          activeWindowStartMs = current;
          nextResendAt = current + resendAfterMs;
          logger?.info("验证码重发请求已确认", {
            email: context.email,
            attempt: resendAttempt,
            confirmation: resendResult.confirmation,
            status: resendResult.status || undefined,
            url: resendResult.url || undefined,
          });
        } else if (resendResult.clicked) {
          nextResendAt = current + resendAfterMs;
          logger?.warn("验证码重发已点击，但尚未确认发送", {
            email: context.email,
            attempt: resendAttempt,
            confirmation: resendResult.confirmation,
          });
        } else {
          nextResendAt = current + DEFAULT_RESEND_CONFIRM_RETRY_MS;
          logger?.warn("验证码重发按钮未找到，继续等待", {
            email: context.email,
            attempt: resendAttempt,
          });
        }
      }
    }

    const nextTick = Math.min(
      page ? Math.max(200, resolveFlowDelayMs(page)) : DEFAULT_POLL_MS,
      Math.max(0, deadline - current),
      Math.max(0, nextResendAt - current),
    );
    await sleep(Math.max(50, nextTick));
  }

  logger?.warn(`${Math.round(timeoutMs / 1000)} 秒内仍未收到邮箱验证码，任务结束`, {
    email: context.email,
    timeoutMs,
  });

  throw new Error(`等待邮箱验证码超时: ${context.email}`);
}

export async function clickVerificationResendButton(page: VerificationPage, timeoutMs: number): Promise<NormalizedResendActionResult> {
  const deadline = Date.now() + timeoutMs;
  const clickTimeoutMs = Math.min(timeoutMs, 5000);

  while (Date.now() < deadline) {
    const preClickButtonText = await readResendButtonText(page).catch(() => "");
    const clicked = await clickResendButtonForReal(page, clickTimeoutMs);

    if (clicked) {
      return await waitForVerificationResendConfirmation(page, preClickButtonText, clickTimeoutMs);
    }

    await delay(resolveFlowDelayMs(page));
  }

  return {
    clicked: false,
    confirmed: false,
    confirmation: "not_found",
    status: 0,
    url: "",
  };
}

async function clickResendButtonForReal(page: VerificationPage, timeoutMs: number): Promise<boolean> {
  if (typeof page.click === "function") {
    for (const selector of buildResendClickSelectors()) {
      const clicked = await page.click(selector, {
        timeout: Math.max(200, Math.min(timeoutMs, 600)),
      }).then(() => true).catch(() => false);
      if (clicked) {
        return true;
      }
    }
  }

  if (typeof page.evaluate !== "function") {
    return false;
  }

  return page.evaluate((patterns: string[]) => {
    const normalize = (value: string) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button']"));
    for (const element of candidates) {
      const text = normalize(
        `${(element.textContent || "")} ${(element.getAttribute("aria-label") || "")} ${(element.getAttribute("title") || "")}`,
      );
      if (!text || !patterns.some((pattern) => text.includes(normalize(pattern)))) {
        continue;
      }

      const htmlElement = element as HTMLElement;
      const ariaDisabled = normalize(element.getAttribute("aria-disabled") || "");
      const disabled = "disabled" in element && Boolean((element as HTMLButtonElement).disabled);
      const style = window.getComputedStyle(htmlElement);
      const box = htmlElement.getBoundingClientRect();
      if (
        disabled
        || ariaDisabled === "true"
        || style.visibility === "hidden"
        || style.display === "none"
        || box.width <= 0
        || box.height <= 0
      ) {
        continue;
      }

      htmlElement.click();
      return true;
    }
    return false;
  }, RESEND_BUTTON_PATTERNS).catch(() => false);
}

function buildResendClickSelectors(): string[] {
  const selectors: string[] = [];
  for (const pattern of RESEND_BUTTON_PATTERNS) {
    const escaped = escapeHasText(pattern);
    selectors.push(`button:has-text("${escaped}")`);
    selectors.push(`a:has-text("${escaped}")`);
    selectors.push(`[role="button"]:has-text("${escaped}")`);
  }
  return [...new Set(selectors)];
}

function escapeHasText(value: string): string {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}

function maskSecret(value: string): string {
  const text = String(value || "").trim();
  if (!text) {
    return "";
  }
  if (text.length <= 4) {
    return "****";
  }
  return `${text.slice(0, 2)}****${text.slice(-2)}`;
}

async function isVerificationCodeInputVisible(page: VerificationPage): Promise<boolean> {
  if (!page || typeof page.$ !== "function") {
    return false;
  }
  const handle = await page.$("input[name='code']").catch(() => null);
  if (!handle) {
    return false;
  }
  try {
    const box = await handle.boundingBox?.();
    if (!box || box.width <= 0 || box.height <= 0) {
      return false;
    }
    return typeof handle.isVisible === "function" ? await handle.isVisible() : true;
  } catch (error) {
    return false;
  } finally {
    await handle.dispose?.().catch(() => {});
  }
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

function normalizeResendActionResult(result: ResendActionResult): NormalizedResendActionResult {
  if (!result || typeof result !== "object") {
    return {
      clicked: false,
      confirmed: false,
      confirmation: "empty",
      status: 0,
      url: "",
    };
  }

  return {
    clicked: Boolean(result.clicked),
    confirmed: Boolean(result.confirmed),
    confirmation: String(result.confirmation || (result.confirmed ? "confirmed" : result.clicked ? "clicked_only" : "empty")),
    status: Number(result.status || 0),
    url: String(result.url || ""),
  };
}

function normalizeTimestampMsValue(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

async function waitForVerificationResendConfirmation(
  page: VerificationPage,
  preClickButtonText: string,
  timeoutMs: number,
): Promise<NormalizedResendActionResult> {
  const responseMatch = await waitForResendResponse(page, timeoutMs);
  if (responseMatch.confirmed) {
    return responseMatch;
  }

  const uiMatch = await waitForResendUiConfirmation(page, preClickButtonText, timeoutMs);
  if (uiMatch.confirmed) {
    return uiMatch;
  }

  return {
    clicked: true,
    confirmed: false,
    confirmation: "click_only",
    status: 0,
    url: "",
  };
}

async function waitForResendResponse(page: VerificationPage, timeoutMs: number): Promise<NormalizedResendActionResult> {
  if (!page || typeof page.waitForResponse !== "function") {
    return {
      clicked: true,
      confirmed: false,
      confirmation: "response_api_unavailable",
      status: 0,
      url: "",
    };
  }

  const match = await page.waitForResponse((response) => {
    try {
      const url = String(response?.url?.() || "").toLowerCase();
      const method = String(response?.request?.()?.method?.() || "").toUpperCase();
      const resourceType = String(response?.request?.()?.resourceType?.() || "").toLowerCase();
      if (method && method !== "POST" && method !== "PUT") {
        return false;
      }
      if (resourceType && resourceType !== "fetch" && resourceType !== "xhr") {
        return false;
      }
      if (!url.includes("/api/")) {
        return false;
      }
      return url.includes("/email-otp/resend")
        || url.includes("/resend")
        || url.includes("/verify")
        || url.includes("/otp")
        || url.includes("/challenge");
    } catch {
      return false;
    }
  }, { timeout: Math.max(1000, timeoutMs) }).catch(() => null);

  if (!match) {
    return {
      clicked: true,
      confirmed: false,
      confirmation: "response_not_observed",
      status: 0,
      url: "",
    };
  }

  const status = Number(match.status?.() || 0);
  return {
    clicked: true,
    confirmed: status > 0 && status < 400,
    confirmation: status > 0 && status < 400 ? "response_ok" : "response_error",
    status,
    url: String(match.url?.() || ""),
  };
}

async function waitForResendUiConfirmation(
  page: VerificationPage,
  preClickButtonText: string,
  timeoutMs: number,
): Promise<NormalizedResendActionResult> {
  if (!page || typeof page.waitForFunction !== "function") {
    return {
      clicked: true,
      confirmed: false,
      confirmation: "ui_api_unavailable",
      status: 0,
      url: "",
    };
  }

  const matched = await page.waitForFunction((args: {
    previousText: string;
    resendPatterns: string[];
    successPatterns: string[];
  }) => {
    const normalize = (value: string) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
    const pageText = normalize(document.body?.innerText || "");
    if (args.successPatterns.some((pattern) => pageText.includes(normalize(pattern)))) {
      return true;
    }
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button']"));
    for (const element of candidates) {
      const text = normalize(
        `${(element.textContent || "")} ${(element.getAttribute("aria-label") || "")} ${(element.getAttribute("title") || "")}`,
      );
      if (!text) {
        continue;
      }
      if (!args.resendPatterns.some((pattern) => text.includes(normalize(pattern)))) {
        continue;
      }
      const disabled = element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
      if (disabled) {
        return true;
      }
      if (args.previousText && text !== args.previousText) {
        return true;
      }
    }
    return false;
  }, {
    previousText: preClickButtonText,
    resendPatterns: RESEND_BUTTON_PATTERNS,
    successPatterns: RESEND_SUCCESS_PATTERNS,
  }, { timeout: Math.max(1000, timeoutMs) }).catch(() => null);

  return {
    clicked: true,
    confirmed: Boolean(matched),
    confirmation: matched ? "ui_changed" : "ui_not_changed",
    status: 0,
    url: "",
  };
}

async function readResendButtonText(page: VerificationPage): Promise<string> {
  if (!page || typeof page.evaluate !== "function") {
    return "";
  }

  return page.evaluate((patterns: string[]) => {
    const normalize = (value: string) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button']"));
    for (const element of candidates) {
      const text = normalize(
        `${(element.textContent || "")} ${(element.getAttribute("aria-label") || "")} ${(element.getAttribute("title") || "")}`,
      );
      if (!text) {
        continue;
      }
      if (patterns.some((pattern) => text.includes(normalize(pattern)))) {
        return text;
      }
    }
    return "";
  }, RESEND_BUTTON_PATTERNS).catch(() => "");
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "");
}
