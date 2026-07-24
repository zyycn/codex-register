import {
  resolveFlowDelayMs,
  typeLikeHuman,
} from "../../../registration/automation/browser.utils";
import type {
  AutomationPage,
  RunLogger,
} from "../../../registration/automation/automation.types";
import {
  clickGrokTurnstile,
  inspectGrokTurnstileFrameState,
  type GrokTurnstileFrameState,
} from "./turnstile";

const COOKIE_ACCEPT_LABELS = [
  "全部允许",
  "接受所有",
  "接受全部",
  "接受所有 Cookie",
  "Accept all cookies",
  "Accept all",
  "Allow all",
  "I agree",
  "Agree",
  "すべての Cookie を受け入れる",
  "すべて許可",
  "모든 쿠키 허용",
  "모두 허용",
] as const;
const CONSENT_LABELS = [
  "允许",
  "授权",
  "同意",
  "继续",
  "Allow",
  "Authorize",
  "Continue",
  "許可",
  "承認",
  "続行",
  "허용",
  "승인",
  "계속",
] as const;
const EMAIL_ENTRY_LABELS = [
  "使用邮箱登录",
  "Continue with email",
  "Sign in with email",
  "Login with email",
  "Log in with email",
  "メールでログイン",
  "メールでサインイン",
  "이메일로 로그인",
] as const;
const EMAIL_SUBMIT_LABELS = ["下一步", "Next", "继续", "Continue", "次へ", "続行", "다음", "계속"] as const;
const LOGIN_LABELS = ["登录", "Login", "Sign in", "Log in", "ログイン", "サインイン", "로그인"] as const;

const EMAIL_SELECTORS = [
  "input[type='email']",
  "input[data-testid='email']",
  "input[name='email']",
  "input[autocomplete='email']",
];
const PASSWORD_SELECTORS = [
  "input[type='password']",
  "input[data-testid='password']",
  "input[name='password']",
  "input[autocomplete='current-password']",
];

const TURNSTILE_TOKEN_MIN_LENGTH = 80;
const MAX_CLICK_TIMEOUT_MS = 5000;
const MAX_TURNSTILE_WAIT_MS = 180000;
const TURNSTILE_RETRY_CLICK_MS = 8000;
const LOGIN_RETRY_DELAY_MS = 5000;
const MAX_LOGIN_ATTEMPTS = 3;

type GrokOAuthBrowserLogger = Pick<
  RunLogger,
  "action" | "success" | "wait" | "warn"
>;

type GrokOAuthBrowserSnapshot = {
  manualAuthorizationCode: string;
  invalidAction: boolean;
  cookieBannerVisible: boolean;
  consentVisible: boolean;
  accountRedirectVisible: boolean;
  emailEntryVisible: boolean;
  emailInputVisible: boolean;
  emailHasValue: boolean;
  passwordInputVisible: boolean;
  passwordHasValue: boolean;
  turnstilePresent: boolean;
  turnstileTokenLength: number;
  turnstileVerifying: boolean;
  turnstileFailed: boolean;
  credentialError: boolean;
  blocked: boolean;
};

export type AuthorizeGrokPkceInBrowserOptions = {
  page: AutomationPage;
  authorizationUrl: string;
  redirectUri: string;
  expectedState: string;
  email: string;
  password: string;
  timeoutMs: number;
  logger: GrokOAuthBrowserLogger;
  assertNotStopped?: () => Promise<void>;
  now?: () => number;
  sleep?: (delayMs: number) => Promise<void>;
};

export type GrokPkceAuthorizationCallback = {
  code: string;
  state: string;
  callbackUrl: string;
};

export type GrokOAuthBrowserErrorCode =
  | "blocked"
  | "credentials_rejected"
  | "invalid_input"
  | "navigation_failed"
  | "oauth_callback_error"
  | "oauth_state_mismatch"
  | "timeout"
  | "turnstile_timeout";

export class GrokOAuthBrowserError extends Error {
  readonly code: GrokOAuthBrowserErrorCode;

  constructor(code: GrokOAuthBrowserErrorCode, message: string) {
    super(message);
    this.name = "GrokOAuthBrowserError";
    this.code = code;
  }
}

export async function authorizeGrokPkceInBrowser(
  options: AuthorizeGrokPkceInBrowserOptions,
): Promise<GrokPkceAuthorizationCallback> {
  const email = String(options.email || "").trim();
  const password = String(options.password || "");
  const authorizationUrl = validateAuthorizationUrl(options.authorizationUrl);
  const consentUrl = toGrokConsentUrl(authorizationUrl);
  const redirectUri = validateRedirectUri(options.redirectUri);
  const expectedState = String(options.expectedState || "").trim();
  const timeoutMs = normalizeTimeout(options.timeoutMs);
  if (!email || !password || !expectedState) {
    throw new GrokOAuthBrowserError(
      "invalid_input",
      "Grok PKCE authorization requires an email, password, and state",
    );
  }

  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  let page = options.page;
  let deadlineMs = now() + timeoutMs;
  let lastLoggedState = "";
  let loginSubmitted = false;
  let loginSubmittedAtMs: number | null = null;
  let loginAttempts = 0;
  let consentTabOpened = false;
  let turnstileStartedAtMs: number | null = null;
  let lastTurnstileClickAtMs: number | null = null;
  let turnstileClickAttempts = 0;

  const logState = (
    state: string,
    method: keyof GrokOAuthBrowserLogger,
    message: string,
  ) => {
    if (lastLoggedState === state) {
      return;
    }
    lastLoggedState = state;
    options.logger[method](message);
  };

  await assertActive(options);
  options.logger.action("打开 Sub2API Grok PKCE 授权页面");
  try {
    await page.goto(authorizationUrl, {
      waitUntil: "domcontentloaded",
      timeout: remainingNavigationTimeout(deadlineMs, now),
    });
  } catch {
    const currentUrl = safePageUrl(page);
    if (!isXaiAuthorizationProgressUrl(currentUrl)) {
      throw new GrokOAuthBrowserError(
        "navigation_failed",
        "无法打开 Sub2API Grok PKCE 授权页面",
      );
    }
    options.logger.warn("Grok PKCE 授权导航被账号重定向接管，继续等待页面稳定");
  }

  while (now() < deadlineMs) {
    await assertActive(options);
    const currentUrl = page.url();
    const callback = parseAuthorizationCallback(
      currentUrl,
      redirectUri,
      expectedState,
    );
    if (callback) {
      options.logger.success("Grok PKCE 浏览器授权回调已获取");
      return callback;
    }
    const snapshot = await readBrowserSnapshot(page);
    const manualCode = parseManualAuthorizationCode(
      currentUrl,
      snapshot.manualAuthorizationCode,
      expectedState,
    );
    if (manualCode) {
      options.logger.success("Grok PKCE 浏览器授权码已获取");
      return manualCode;
    }
    if (snapshot.credentialError) {
      options.logger.warn("Grok 登录凭据被拒绝");
      throw new GrokOAuthBrowserError(
        "credentials_rejected",
        "Grok 登录凭据被拒绝",
      );
    }
    // Cookie banner has priority over OAuth consent. Bare 允许/Allow is never
    // considered a cookie action, so the consent button cannot be consumed here.
    if (snapshot.cookieBannerVisible) {
      logState("cookie-banner", "action", "关闭 Grok Cookie 提示");
      const clicked = await clickExactAction(
        page,
        COOKIE_ACCEPT_LABELS,
        remainingTimeout(deadlineMs, now),
      );
      if (clicked) {
        await waitForNextState(page, deadlineMs, now, sleep, options);
        continue;
      }
    }

    if (snapshot.consentVisible) {
      logState("consent", "action", "确认 Grok OAuth 授权");
      const clicked = await clickExactAction(
        page,
        CONSENT_LABELS,
        remainingTimeout(deadlineMs, now),
      );
      if (clicked) {
        await waitForNextState(page, deadlineMs, now, sleep, options);
        continue;
      }
    }

    if (snapshot.blocked) {
      options.logger.warn("Grok 授权页面被安全验证拦截");
      throw new GrokOAuthBrowserError(
        "blocked",
        "Grok 授权页面被安全验证拦截",
      );
    }

    if (snapshot.invalidAction) {
      logState("invalid-action", "warn", "Grok PKCE 授权页面状态失效，正在重新打开");
      await page.goto(authorizationUrl, {
        waitUntil: "domcontentloaded",
        timeout: remainingNavigationTimeout(deadlineMs, now),
      }).catch(() => undefined);
      await waitForNextState(page, deadlineMs, now, sleep, options);
      continue;
    }

    if (snapshot.accountRedirectVisible) {
      if (!consentTabOpened) {
        logState(
          "open-consent-tab",
          "action",
          loginSubmitted
            ? "Grok 登录完成，新开 PKCE 授权确认页"
            : "Grok 已登录，新开 PKCE 授权确认页",
        );
        page = await openGrokConsentTab(
          page,
          consentUrl,
          remainingNavigationTimeout(deadlineMs, now),
        );
        consentTabOpened = true;
        await waitForNextState(page, deadlineMs, now, sleep, options);
        continue;
      }

      throw new GrokOAuthBrowserError(
        "navigation_failed",
        "Grok PKCE 授权确认页跳回账户中心",
      );
    }

    if (snapshot.emailInputVisible && !snapshot.passwordInputVisible) {
      logState("email", "action", "填写 Grok 登录邮箱");
      if (!snapshot.emailHasValue) {
        await typeLikeHuman(
          page,
          EMAIL_SELECTORS,
          email,
          remainingTimeout(deadlineMs, now),
          inputTiming(page),
        );
      }
      await clickExactAction(
        page,
        EMAIL_SUBMIT_LABELS,
        remainingTimeout(deadlineMs, now),
      );
      await waitForNextState(page, deadlineMs, now, sleep, options);
      continue;
    }

    if (snapshot.passwordInputVisible) {
      if (!snapshot.passwordHasValue) {
        logState("password", "action", "填写 Grok 登录密码");
        await typeLikeHuman(
          page,
          PASSWORD_SELECTORS,
          password,
          remainingTimeout(deadlineMs, now),
          inputTiming(page),
        );
      }

      if (
        snapshot.turnstilePresent
        && snapshot.turnstileTokenLength < TURNSTILE_TOKEN_MIN_LENGTH
      ) {
        if (turnstileStartedAtMs === null) {
          turnstileStartedAtMs = now();
          // The challenge owns a full phase timeout. Time spent entering the
          // device code/email must not consume Cloudflare's second-round wait.
          deadlineMs = Math.max(
            deadlineMs,
            turnstileStartedAtMs + MAX_TURNSTILE_WAIT_MS + 60000,
          );
        }
        const frameState = await inspectGrokTurnstileFrameState(page);
        const observedState: GrokTurnstileFrameState = frameState !== "absent"
          ? frameState
          : snapshot.turnstileFailed
            ? "retry"
            : snapshot.turnstileVerifying
              ? "verifying"
              : "ready";
        if (observedState === "retry") {
          logState(
            "turnstile-first-failed",
            "wait",
            "Grok 首轮人机验证失败，等待 Cloudflare 刷新第二轮",
          );
        }
        const retryWindowElapsed = lastTurnstileClickAtMs !== null
          && now() - lastTurnstileClickAtMs >= TURNSTILE_RETRY_CLICK_MS;
        const challengeClickable = observedState === "ready"
          || (observedState === "retry" && lastTurnstileClickAtMs !== null && retryWindowElapsed);
        const shouldClick = challengeClickable
          && (
            lastTurnstileClickAtMs === null
            || retryWindowElapsed
          );
        if (shouldClick) {
          const clicked = await clickGrokTurnstile(
            page,
            remainingTimeout(deadlineMs, now),
          );
          lastTurnstileClickAtMs = now();
          if (clicked) {
            turnstileClickAttempts += 1;
            logState(
              `turnstile-clicked-${turnstileClickAttempts}`,
              "action",
              turnstileClickAttempts === 1
                ? "点击 Grok 人机验证"
                : `点击 Grok 第 ${turnstileClickAttempts} 轮人机验证`,
            );
          }
        }
        if (observedState === "verifying") {
          logState("turnstile-verifying", "wait", "等待 Grok 人机验证完成");
        }
        if (now() - turnstileStartedAtMs >= MAX_TURNSTILE_WAIT_MS) {
          throw new GrokOAuthBrowserError(
            "turnstile_timeout",
            "Grok 人机验证等待超时",
          );
        }
        if (
          loginSubmitted
          && loginSubmittedAtMs !== null
          && now() - loginSubmittedAtMs >= 2000
        ) {
          // Cloudflare may reject the first challenge and render a second
          // checkbox. Once that happens, the form must be submitted again
          // after the new token is ready.
          loginSubmitted = false;
        }
        await waitForTurnstileState(deadlineMs, now, sleep, options);
        continue;
      }

      turnstileStartedAtMs = null;
      lastTurnstileClickAtMs = null;
      turnstileClickAttempts = 0;
      const mayRetryLogin = !loginSubmitted
        || (loginSubmittedAtMs !== null && now() - loginSubmittedAtMs >= LOGIN_RETRY_DELAY_MS);
      if (mayRetryLogin) {
        if (loginAttempts >= MAX_LOGIN_ATTEMPTS) {
          throw new GrokOAuthBrowserError(
            "credentials_rejected",
            "Grok 登录在 Cloudflare 验证后仍未完成",
          );
        }
        logState("login-submit", "action", "提交 Grok 登录");
        const clicked = await clickExactAction(
          page,
          LOGIN_LABELS,
          remainingTimeout(deadlineMs, now),
        );
        if (!clicked) {
          await waitForNextState(page, deadlineMs, now, sleep, options);
          continue;
        }
        loginSubmitted = true;
        loginSubmittedAtMs = now();
        loginAttempts += 1;
      }
      await waitForNextState(page, deadlineMs, now, sleep, options);
      continue;
    }

    if (snapshot.emailEntryVisible) {
      logState("email-entry", "action", "选择使用邮箱登录 Grok");
      await clickExactAction(
        page,
        EMAIL_ENTRY_LABELS,
        remainingTimeout(deadlineMs, now),
      );
      await waitForNextState(page, deadlineMs, now, sleep, options);
      continue;
    }

    logState("waiting", "wait", "等待 Grok 授权页面进入下一步");
    await waitForNextState(page, deadlineMs, now, sleep, options);
  }

  await assertActive(options);
  throw new GrokOAuthBrowserError(
    "timeout",
    "Grok 浏览器授权等待超时",
  );
}

function safePageUrl(page: AutomationPage): string {
  try {
    return String(page.url() || "");
  } catch {
    return "";
  }
}

function isXaiAuthorizationProgressUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const path = url.pathname.toLowerCase();
    return (host === "accounts.x.ai" || host === "auth.x.ai")
      && (path.startsWith("/account") || path.startsWith("/oauth2"));
  } catch {
    return false;
  }
}

async function openGrokConsentTab(
  page: AutomationPage,
  consentUrl: string,
  timeoutMs: number,
): Promise<AutomationPage> {
  const sourcePage = typeof page.__getTargetPage === "function"
    ? page.__getTargetPage()
    : page;
  const context = typeof sourcePage.context === "function"
    ? sourcePage.context()
    : null;

  // xAI takes the post-login tab to /account. The consent URL must therefore
  // be opened in a separate tab rather than replacing that navigation.
  if (!context || typeof context.newPage !== "function") {
    await page.goto(consentUrl, {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
    }).catch(() => {
      throw new GrokOAuthBrowserError(
        "navigation_failed",
        "无法打开 Grok PKCE 授权确认页",
      );
    });
    return page;
  }

  let consentPage: AutomationPage;
  try {
    consentPage = await context.newPage() as AutomationPage;
    await consentPage.bringToFront?.().catch(() => undefined);
    if (typeof page.__replaceTargetPage === "function") {
      await page.__replaceTargetPage(consentPage);
    }
    await consentPage.goto(consentUrl, {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
    });
  } catch {
    throw new GrokOAuthBrowserError(
      "navigation_failed",
      "无法打开 Grok PKCE 授权确认页",
    );
  }

  return typeof page.__replaceTargetPage === "function" ? page : consentPage;
}

async function waitForTurnstileState(
  deadlineMs: number,
  now: () => number,
  sleep: (delayMs: number) => Promise<void>,
  options: AuthorizeGrokPkceInBrowserOptions,
): Promise<void> {
  await assertActive(options);
  const remainingMs = Math.max(0, deadlineMs - now());
  if (remainingMs > 0) {
    await sleep(Math.min(750, Math.max(1, remainingMs - 1)));
  }
  await assertActive(options);
}

async function readBrowserSnapshot(page: AutomationPage): Promise<GrokOAuthBrowserSnapshot> {
  return await page.evaluate(() => {
    const isVisible = (element: Element | null) => {
      if (!element) {
        return false;
      }
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    const firstVisible = <T extends Element>(selector: string): T | null => (
      Array.from(document.querySelectorAll<T>(selector)).find(isVisible) || null
    );
    const text = String(document.body?.innerText || "");
    const normalizedText = text.replace(/\s+/g, " ").trim();
    const lowerText = normalizedText.toLowerCase();
    const url = String(location.href || "");
    const lowerUrl = url.toLowerCase();
    const lowerPath = String(location.pathname || "").toLowerCase();
    const emailInput = firstVisible<HTMLInputElement>([
      "input[type='email']",
      "input[data-testid='email']",
      "input[name='email']",
      "input[autocomplete='email']",
    ].join(", "));
    const passwordInput = firstVisible<HTMLInputElement>([
      "input[type='password']",
      "input[data-testid='password']",
      "input[name='password']",
      "input[autocomplete='current-password']",
    ].join(", "));
    const turnstileInput = document.querySelector<HTMLInputElement>("input[name='cf-turnstile-response']");
    const manualCodeInput = firstVisible<HTMLInputElement>("input[readonly][type='text'], input[readonly]:not([type])");
    const manualCodeValue = String(manualCodeInput?.value || "").trim();
    const manualAuthorizationCode = manualCodeValue.length >= 43
      && manualCodeValue.length <= 512
      && /^[A-Za-z0-9._~-]+$/.test(manualCodeValue)
      ? manualCodeValue
      : "";
    const turnstilePresent = Boolean(
      turnstileInput
      || document.querySelector("iframe[src*='turnstile'], iframe[src*='challenge']")
      || document.querySelector(".cf-turnstile, [data-sitekey], script[src*='turnstile']"),
    );
    const cookieBannerVisible = [
      "隐私偏好",
      "全部允许",
      "全部拒绝",
      "privacy preference",
      "manage cookies",
      "we use cookies",
      "接受所有 cookie",
      "accept all cookies",
      "cookie preferences",
      "cookie を受け入れる",
      "cookie 설정",
      "쿠키 허용",
    ].some(marker => lowerText.includes(marker.toLowerCase()));
    const consentVisible = (
      (
        lowerUrl.includes("auth.x.ai/oauth2/authorize")
        || lowerPath.startsWith("/oauth2/authorize")
        || lowerPath.startsWith("/oauth2/consent")
      )
      && /授权|允许|同意|继续|authorize|allow|consent|continue|許可|承認|続行|허용|승인|계속/i.test(normalizedText)
    )
      || /授权\s*grok/i.test(normalizedText)
      || /authorize\s+grok/i.test(normalizedText);
    const credentialError = [
      "错误的邮箱地址或密码",
      "邮箱地址或密码不正确",
      "密码错误",
      "账号不存在",
      "incorrect email or password",
      "wrong email or password",
      "invalid email or password",
      "account not found",
    ].some(marker => lowerText.includes(marker.toLowerCase()));
    const blocked = [
      "sorry, you have been blocked",
      "you are unable to access",
      "access denied",
      "error 1020",
      "请求被拒绝",
      "访问被拒绝",
    ].some(marker => lowerText.includes(marker.toLowerCase()));
    const turnstileVerifying = [
      "正在验证",
      "verifying",
      "正在检查",
      "taking longer than expected",
      "確認中",
      "検証中",
      "확인 중",
      "검증 중",
    ].some(marker => lowerText.includes(marker.toLowerCase()));
    const turnstileFailed = [
      "验证失败",
      "verification failed",
      "challenge failed",
      "確認に失敗",
      "検証に失敗",
      "확인 실패",
      "검증 실패",
    ].some(marker => lowerText.includes(marker.toLowerCase()));

    return {
      manualAuthorizationCode,
      invalidAction: lowerText.includes("invalid action"),
      cookieBannerVisible,
      consentVisible,
      accountRedirectVisible: normalizedText.includes("正在重定向")
        || normalizedText.includes("リダイレクトしています")
        || normalizedText.includes("리디렉션 중")
        || (lowerPath.startsWith("/account") && !lowerPath.includes("sign-in")),
      emailEntryVisible: normalizedText.includes("使用邮箱登录")
        || lowerText.includes("continue with email")
        || lowerText.includes("sign in with email")
        || lowerText.includes("login with email")
        || lowerText.includes("log in with email")
        || normalizedText.includes("メールでログイン")
        || normalizedText.includes("メールでサインイン")
        || normalizedText.includes("이메일로 로그인"),
      emailInputVisible: Boolean(emailInput),
      emailHasValue: Boolean(String(emailInput?.value || "").trim()),
      passwordInputVisible: Boolean(passwordInput),
      passwordHasValue: Boolean(String(passwordInput?.value || "")),
      turnstilePresent,
      turnstileTokenLength: String(turnstileInput?.value || "").trim().length,
      turnstileVerifying,
      turnstileFailed,
      credentialError,
      blocked,
    };
  }).catch(() => emptySnapshot());
}

async function clickExactAction(
  page: AutomationPage,
  labels: readonly string[],
  timeoutMs: number,
): Promise<boolean> {
  const timeout = Math.max(1, Math.min(timeoutMs, MAX_CLICK_TIMEOUT_MS));
  for (const label of labels) {
    for (const role of ["button", "link"] as const) {
      const locator = page.getByRole(role, { name: label, exact: true }).first();
      const visible = await locator.isVisible({ timeout: Math.min(timeout, 500) }).catch(() => false);
      if (!visible) {
        continue;
      }
      try {
        const box = typeof locator.boundingBox === "function"
          ? await locator.boundingBox({ timeout: Math.min(timeout, 1000) })
          : null;
        if (box) {
          await page.mouse.click(
            box.x + box.width / 2,
            box.y + box.height / 2,
            { delay: Math.min(120, Math.max(50, resolveFlowDelayMs(page))) },
          );
          return true;
        }
        await locator.click({ timeout });
        return true;
      } catch {
        // Try another exact role/label without falling back to a broad text click.
      }
    }
  }
  return false;
}

async function waitForNextState(
  page: AutomationPage,
  deadlineMs: number,
  now: () => number,
  sleep: (delayMs: number) => Promise<void>,
  options: AuthorizeGrokPkceInBrowserOptions,
): Promise<void> {
  await assertActive(options);
  const remainingMs = Math.max(0, deadlineMs - now());
  if (remainingMs > 0) {
    await sleep(Math.min(resolveFlowDelayMs(page), remainingMs));
  }
  await assertActive(options);
}

async function assertActive(options: AuthorizeGrokPkceInBrowserOptions): Promise<void> {
  await options.assertNotStopped?.();
  if (
    options.page.__assertNotStopped
    && options.page.__assertNotStopped !== options.assertNotStopped
  ) {
    await options.page.__assertNotStopped();
  }
}

function inputTiming(page: AutomationPage): {
  charDelayMs: number;
  postTypeDelayMs: number;
} {
  const flowDelayMs = resolveFlowDelayMs(page);
  return {
    charDelayMs: Math.max(20, Math.min(80, Math.round(flowDelayMs / 3))),
    postTypeDelayMs: flowDelayMs,
  };
}

function remainingTimeout(deadlineMs: number, now: () => number): number {
  return Math.max(1, Math.min(deadlineMs - now(), MAX_CLICK_TIMEOUT_MS));
}

function remainingNavigationTimeout(deadlineMs: number, now: () => number): number {
  return Math.max(1, deadlineMs - now());
}

function normalizeTimeout(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new GrokOAuthBrowserError(
      "invalid_input",
      "Grok browser authorization timeout must be positive",
    );
  }
  return Math.floor(parsed);
}

function validateAuthorizationUrl(value: unknown): string {
  const raw = String(value || "").trim();
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol !== "https:"
      || parsed.hostname.toLowerCase() !== "auth.x.ai"
      || parsed.pathname !== "/oauth2/authorize"
    ) {
      throw new Error("unexpected authorization URL");
    }
    return parsed.toString();
  } catch {
    throw new GrokOAuthBrowserError(
      "invalid_input",
      "Grok PKCE authorization URL 无效",
    );
  }
}

function toGrokConsentUrl(authorizationUrl: string): string {
  const authorization = new URL(authorizationUrl);
  const consent = new URL("https://accounts.x.ai/oauth2/consent");
  consent.search = authorization.search;
  return consent.toString();
}

function validateRedirectUri(value: unknown): string {
  const raw = String(value || "").trim();
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol !== "http:"
      || parsed.hostname !== "127.0.0.1"
      || parsed.pathname !== "/callback"
    ) {
      throw new Error("unexpected redirect URI");
    }
    return parsed.toString();
  } catch {
    throw new GrokOAuthBrowserError(
      "invalid_input",
      "Grok PKCE redirect URI 无效",
    );
  }
}

function parseAuthorizationCallback(
  currentUrl: string,
  redirectUri: string,
  expectedState: string,
): GrokPkceAuthorizationCallback | null {
  let current: URL;
  let expected: URL;
  try {
    current = new URL(String(currentUrl || ""));
    expected = new URL(redirectUri);
  } catch {
    return null;
  }
  if (current.origin !== expected.origin || current.pathname !== expected.pathname) {
    return null;
  }
  const oauthError = String(current.searchParams.get("error") || "").trim();
  if (oauthError) {
    const description = String(current.searchParams.get("error_description") || "").trim();
    throw new GrokOAuthBrowserError(
      "oauth_callback_error",
      description ? `Grok OAuth 回调失败: ${oauthError} (${description})` : `Grok OAuth 回调失败: ${oauthError}`,
    );
  }
  const code = String(current.searchParams.get("code") || "").trim();
  const state = String(current.searchParams.get("state") || "").trim();
  if (!code) {
    throw new GrokOAuthBrowserError(
      "oauth_callback_error",
      "Grok OAuth 回调缺少 authorization code",
    );
  }
  if (!state || state !== expectedState) {
    throw new GrokOAuthBrowserError(
      "oauth_state_mismatch",
      "Grok OAuth state 与当前 PKCE 会话不匹配",
    );
  }
  return {
    code,
    state,
    callbackUrl: current.toString(),
  };
}

function parseManualAuthorizationCode(
  currentUrl: string,
  code: string,
  expectedState: string,
): GrokPkceAuthorizationCallback | null {
  const normalizedCode = String(code || "").trim();
  if (!normalizedCode) {
    return null;
  }
  let current: URL;
  try {
    current = new URL(String(currentUrl || ""));
  } catch {
    return null;
  }
  if (
    current.protocol !== "https:"
    || !["accounts.x.ai", "auth.x.ai"].includes(current.hostname.toLowerCase())
    || current.pathname !== "/oauth2/consent"
  ) {
    return null;
  }
  const state = String(current.searchParams.get("state") || "").trim();
  if (!state || state !== expectedState) {
    throw new GrokOAuthBrowserError(
      "oauth_state_mismatch",
      "Grok OAuth state 与当前 PKCE 会话不匹配",
    );
  }
  return {
    code: normalizedCode,
    state,
    callbackUrl: current.toString(),
  };
}

function emptySnapshot(): GrokOAuthBrowserSnapshot {
  return {
    manualAuthorizationCode: "",
    invalidAction: false,
    cookieBannerVisible: false,
    consentVisible: false,
    accountRedirectVisible: false,
    emailEntryVisible: false,
    emailInputVisible: false,
    emailHasValue: false,
    passwordInputVisible: false,
    passwordHasValue: false,
    turnstilePresent: false,
    turnstileTokenLength: 0,
    turnstileVerifying: false,
    turnstileFailed: false,
    credentialError: false,
    blocked: false,
  };
}

function defaultSleep(delayMs: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, delayMs)));
}
