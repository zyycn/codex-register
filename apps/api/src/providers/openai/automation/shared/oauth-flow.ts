import crypto from "crypto";

import {
  getOAuthPkceSession,
  registerOAuthPkceSession,
  setOAuthPkceSessionTokenError,
  setOAuthPkceSessionTokens,
} from "../../../../platform/state/oauth-pkce-store";
import {
  createManagedPage,
  isCloudflareChallengePage,
  isCloudflareChallengeUrl,
  recordPageSnapshot,
  recoverNavigationWithFreshPage,
  resolveFlowDelayMs,
  runGuardedPageAction,
  saveScreenshot,
  setPageFlowDelay,
  typeLikeHuman,
  waitForCloudflareClear,
  waitForPageSettled,
} from "../../../../registration/automation/browser.utils";
import type {
  AutomationConfig,
  AutomationIdentity,
  AutomationPage,
  AutomationResponse,
  JsonObject,
  OAuthTokenPayload,
  RunLogger,
} from "../../../../registration/automation/automation.types";
import { SmsCodeSendNotStartedError, SmsResendCooldownError, type ActivationLease, type SmsVerificationCode } from "../../../../registration/automation/sms/provider";
import { clickVerificationResendButton, MAIL_VERIFICATION_TIMEOUT_MS, waitForVerificationCodeWithResend } from "../../../../registration/automation/verification-code";

const DEFAULT_OAUTH_ISSUER = "https://auth.openai.com";
const DEFAULT_OAUTH_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const DEFAULT_OAUTH_REDIRECT_URI = "http://localhost:1455/auth/callback";
const DEFAULT_OAUTH_SCOPE = "openid profile email offline_access api.connectors.read api.connectors.invoke";
const DEFAULT_OAUTH_CONSENT_URL_FRAGMENT = "/sign-in-with-chatgpt/codex/consent";
const CODEX_DESKTOP_AUTH_ORIGIN = "https://chatgpt.com";
const CODEX_DESKTOP_AUTH_PATH = "/codex/desktop-auth";
const CODEX_DESKTOP_AUTH_ENDPOINT = `${CODEX_DESKTOP_AUTH_ORIGIN}${CODEX_DESKTOP_AUTH_PATH}`;
const CODEX_DESKTOP_ORIGINATOR = "Codex Desktop";
const CODEX_DESKTOP_VERSION = "26.803.81509";
const CODEX_DESKTOP_STREAMLINED_LOGIN_QUERY = "codex_streamlined_login";
const CODEX_DESKTOP_SURFACE_STABLE_ID_DOMAIN = "openai/codex-desktop/surface-stable-id/v1\0";

export type OAuthLoginPreference = "email-otp" | "phone-password";

const NAME_SELECTORS = [
  "input[name='name']",
  "input#name",
  "input[autocomplete='name']",
];

const AGE_SELECTORS = [
  "input[name='age']",
  "input#age",
  "input[aria-label*='年龄']",
  "input[placeholder*='年龄']",
  "div[role='spinbutton'][aria-label*='年龄']",
  "div[role='spinbutton'][aria-label*='Age']",
];

const BIRTHDATE_SELECTORS = [
  "input[name='birthdate']",
  "input[name='date_of_birth']",
  "input[autocomplete='bday']",
  "input[aria-label*='生日日期']",
  "input[aria-label*='生日']",
  "input[placeholder*='生日']",
  "input[placeholder*='生日日期']",
  "input[placeholder*='出生']",
  "div[role='textbox'][aria-label*='生日']",
  "div[role='combobox'][aria-label*='生日']",
  "div[role='textbox'][aria-label*='出生']",
  "div[role='combobox'][aria-label*='出生']",
];

const BIRTHDAY_HIDDEN_SELECTOR = "input[name='birthday']";
const BIRTHDAY_DATE_FIELD_SEGMENT_SELECTORS = [
  "[role='spinbutton'][data-type='year'], [role='spinbutton'][aria-label*='年'], [role='spinbutton'][aria-label*='Year'], [role='spinbutton'][aria-label*='year']",
  "[role='spinbutton'][data-type='month'], [role='spinbutton'][aria-label*='月'], [role='spinbutton'][aria-label*='Month'], [role='spinbutton'][aria-label*='month']",
  "[role='spinbutton'][data-type='day'], [role='spinbutton'][aria-label*='日'], [role='spinbutton'][aria-label*='Day'], [role='spinbutton'][aria-label*='day']",
];
const BIRTHDAY_DATE_FIELD_SEGMENT_BY_TYPE = {
  year: "[role='spinbutton'][data-type='year'], [role='spinbutton'][aria-label*='年'], [role='spinbutton'][aria-label*='Year'], [role='spinbutton'][aria-label*='year']",
  month: "[role='spinbutton'][data-type='month'], [role='spinbutton'][aria-label*='月'], [role='spinbutton'][aria-label*='Month'], [role='spinbutton'][aria-label*='month']",
  day: "[role='spinbutton'][data-type='day'], [role='spinbutton'][aria-label*='日'], [role='spinbutton'][aria-label*='Day'], [role='spinbutton'][aria-label*='day']",
} as const;
const BIRTHDAY_DATE_FIELD_SEGMENT_KEYS = ["year", "month", "day"] as const;
type BirthdayDateFieldSegmentKey = typeof BIRTHDAY_DATE_FIELD_SEGMENT_KEYS[number];
type AboutYouExtraFieldKind = "age" | "birthdate" | "birthday-segments" | "hidden-birthday";
type AboutYouExtraFieldResult = {
  filled: boolean;
  submitted: boolean;
  kind?: AboutYouExtraFieldKind;
};
type AboutYouBirthdayState = {
  hiddenBirthday: string;
  visibleBirthdateValue: string;
  visibleSegments: Record<string, string>;
};

type AboutYouCompletionActionTarget = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
};

const ABOUT_YOU_AGREE_ALL_PATTERNS = [
  "我同意以下所有各项",
  "i agree to all",
  "agree to all",
];
const ABOUT_YOU_COMPLETION_TEXTS = [
  "你已准备就绪",
  "you are all set",
  "you're all set",
  "you’re all set",
];
const ABOUT_YOU_COMPLETION_ACTION_TEXTS = [
  "继续",
  "continue",
  "get started",
];
const ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS = 3;
const ABOUT_YOU_COMPLETION_ACTION_TRANSITION_WAIT_MS = 5000;

const SUBMIT_SELECTORS = [
  "button[type='submit'][name='intent'][value='validate']",
  "button[type='submit']",
  "button[name='intent'][value='continue']",
  "form button",
];
const OAUTH_EMAIL_SELECTORS = ["#email", "input[name='email']"];
const OAUTH_PASSWORD_SELECTORS = ["input[name='password']", "input[name='new-password']", "input[type='password']"];
const OAUTH_CODE_SELECTORS = [
  "input[name='code']",
  "input[autocomplete='one-time-code']",
  "input[inputmode='numeric']",
  "input[aria-label*='验证码']",
  "input[aria-label*='code' i]",
  "input[placeholder*='验证码']",
  "input[placeholder*='code' i]",
];
const OAUTH_PHONE_SELECTORS = [
  "input#phoneNumberInput",
  "input[name='phoneNumberInput']",
  "input[name='phone_number']",
  "input[name='phone']",
  "input[type='tel']",
  "input[autocomplete='tel']",
  "input#phone",
];
const OAUTH_PHONE_LOGIN_TEXTS = [
  "continue with phone",
  "continue with phone number",
  "use phone number",
  "使用电话号码继续",
  "使用手机号继续",
  "用电话号码继续",
  "用手机号继续",
  "继续使用电话号码",
  "继续使用手机号",
  "使用電話號碼繼續",
  "使用手機號碼繼續",
];
const OAUTH_PASSWORD_LOGIN_ERROR_PATTERNS = [
  "incorrect phone number or password",
  "incorrect password",
  "invalid credentials",
  "wrong password",
  "电话号码或密码不正确",
  "手机号或密码不正确",
  "密码不正确",
  "密码错误",
];
const OAUTH_PHONE_CODE_SELECTORS = [
  "input[name='code']",
  "input[autocomplete='one-time-code']",
  "input[inputmode='numeric']",
];
const OAUTH_PHONE_CODE_INVALID_PATTERNS = [
  "验证码错误",
  "验证码无效",
  "代码错误",
  "invalid code",
  "incorrect code",
  "wrong code",
];
const OPENAI_USER_ALREADY_EXISTS_CODE = "user_already_exists";
const OPENAI_EMAIL_ALREADY_IN_USE_CODE = "email_already_in_use";
const OAUTH_PHONE_NUMBER_IN_USE_PATTERNS = [
  "phone_number_in_use",
  "此电话号码近期已被使用",
  "电话号码近期已被使用",
  "phone number was recently used",
  "phone number has been used recently",
  "phone number recently used",
];
const OAUTH_PHONE_UNAVAILABLE_ERROR_CODES = [
  ...OAUTH_PHONE_NUMBER_IN_USE_PATTERNS,
  "phone_max_usage_exceeded",
  "此电话号码已关联到可关联的最多账户",
  "已关联到可关联的最多账户",
  "最多账户",
  "phone_number_invalid",
  "invalid phone number",
  "phone number is invalid",
  "电话号码无效",
  "手机号无效",
  "无法向此电话号码发送验证码",
  "请稍后重试或使用其他号码",
  "cannot send a code to this phone number",
  "try again later or use a different phone number",
  "你请求手机验证的次数过多",
  "请求手机验证的次数过多",
  "too many phone verification requests",
  "too many requests for phone verification",
  "too many verification requests",
];
const OAUTH_PHONE_MAX_USAGE_EXCEEDED_CODE = "phone_max_usage_exceeded";
const OAUTH_PHONE_MAX_USAGE_EXCEEDED_PATTERNS = [
  "phone_max_usage_exceeded",
  "此电话号码已关联到可关联的最多账户",
  "已关联到可关联的最多账户",
  "最多账户",
];
const OAUTH_PHONE_INVALID_ERROR_PATTERNS = [
  "phone_number_invalid",
  "invalid phone number",
  "phone number is invalid",
  "电话号码无效",
  "手机号无效",
];
const OAUTH_PHONE_SEND_UNAVAILABLE_ERROR_PATTERNS = [
  "无法向此电话号码发送验证码",
  "请稍后重试或使用其他号码",
  "cannot send a code to this phone number",
  "try again later or use a different phone number",
];
const OAUTH_PHONE_RATE_LIMIT_ERROR_PATTERNS = [
  "你请求手机验证的次数过多",
  "请求手机验证的次数过多",
  "too many phone verification requests",
  "too many requests for phone verification",
  "too many verification requests",
];
const OAUTH_SMS_DELIVERY_CHANNEL_TEXTS = [
  "短信",
  "sms",
  "text message",
];
const OAUTH_NON_SMS_DELIVERY_CHANNEL_TEXTS = [
  "whatsapp",
  "whats app",
];
const OAUTH_MAX_PHONE_NUMBER_ATTEMPTS = 10;
const OAUTH_FIRST_SMS_CODE_WAIT_TIMEOUT_MS = 180000;
const OAUTH_SMS_CODE_WAIT_TIMEOUT_MS = 240000;
const OAUTH_SMS_CODE_RESEND_INTERVAL_MS = 60000;
const OAUTH_SMS_CODE_MAX_RESEND_ATTEMPTS = Math.floor(
  OAUTH_SMS_CODE_WAIT_TIMEOUT_MS / OAUTH_SMS_CODE_RESEND_INTERVAL_MS,
);
const OAUTH_PHONE_CODE_SUBMISSION_TRANSITION_TIMEOUT_MS = 90000;
const OAUTH_PHONE_CODE_READY_TIMEOUT_MS = 15000;
const OAUTH_PHONE_COUNTRY_SELECTORS = [
  "select",
  "select[autocomplete='tel-country-code']",
  "select[aria-label*='国家']",
  "select[aria-label*='country']",
];
const OAUTH_DIALING_COUNTRY_BY_PREFIX = [
  { prefix: "1", countryCode: "US", localLength: 10 },
  { prefix: "33", countryCode: "FR" },
  { prefix: "44", countryCode: "GB" },
  { prefix: "54", countryCode: "AR" },
  { prefix: "52", countryCode: "MX" },
  { prefix: "60", countryCode: "MY" },
  { prefix: "66", countryCode: "TH" },
  { prefix: "81", countryCode: "JP" },
  { prefix: "82", countryCode: "KR" },
  { prefix: "886", countryCode: "TW" },
].sort((left, right) => right.prefix.length - left.prefix.length);
const OAUTH_OTP_LOGIN_TEXTS = [
  "使用一次性验证码登录",
  "一次性验证码登录",
  "one-time passcode",
  "one time passcode",
  "one-time code",
  "one time code",
  "email code",
  "使用一次性代码登录",
  "一次性代码登录",
  "验证码登录",
];
const OAUTH_PASSWORD_SWITCH_STABLE_PASSES = 3;
const OAUTH_PASSWORD_OTP_SWITCH_MAX_ATTEMPTS = 3;
const OAUTH_CLOUDFLARE_WAIT_MS = 90000;
const OAUTH_EMAIL_SUBMISSION_TRANSITION_WAIT_MS = 90000;
const OAUTH_OTP_SWITCH_TRANSITION_WAIT_MS = 90000;
const OAUTH_CONSENT_SUBMISSION_WAIT_MS = 150000;
const OAUTH_CONSENT_SUBMISSION_PROGRESS_LOG_MS = 15000;
const OAUTH_PASSWORD_SUBMISSION_WAIT_MS = 90000;
const OAUTH_PHONE_LOGIN_OPTION_RECLICK_MS = 5000;
const ABOUT_YOU_PRESENCE_WAIT_MS = 90000;
const OAUTH_EMAIL_BINDING_URL_MARKERS = [
  "/add-email",
  "/email-required",
];
const OAUTH_EMAIL_BINDING_TEXT_MARKERS = [
  "email required",
  "email address is required",
  "you’ll be able to log in with this email",
  "you'll be able to log in with this email",
  "you will be able to log in with this email",
];

export async function completeAboutYou({
  page,
  context,
  artifactsDir,
  timeoutMs,
  logger,
}: {
  page: AutomationPage;
  context: AutomationIdentity;
  artifactsDir: string;
  timeoutMs: number;
  logger: RunLogger;
}): Promise<Record<string, unknown>> {
  const initialUrl = page.url();
  const initialPageType = inferPageTypeFromUrl(initialUrl);
  if (initialPageType && initialPageType !== "about_you") {
    logger?.info("AboutYou 已完成，跳过资料填写", {
      url: initialUrl,
      pageType: initialPageType,
    });
    return {
      success: true,
      skipped: true,
      reason: "about-you-already-completed",
      currentUrl: initialUrl,
      continueUrl: initialUrl,
      pageType: initialPageType,
    };
  }

  const aboutYouPresent = await waitForAboutYouPresence(page, timeoutMs, logger);
  if (!aboutYouPresent) {
    const currentUrl = page.url();
    const currentPageType = inferPageTypeFromUrl(currentUrl);
    if (currentPageType && currentPageType !== "about_you") {
      logger?.info("AboutYou 已完成，跳过资料填写", {
        url: currentUrl,
        pageType: currentPageType,
      });
      return {
        success: true,
        skipped: true,
        reason: "about-you-already-completed",
        currentUrl,
        continueUrl: currentUrl,
        pageType: currentPageType,
      };
    }
    logger?.warn?.("未检测到 AboutYou 页面，跳过资料填写", {
      url: currentUrl,
    });
    return {
      skipped: true,
      reason: "about-you-not-found",
      url: currentUrl,
    };
  }

  const completeReadyPage = async (
    target: AboutYouCompletionActionTarget,
  ): Promise<Record<string, unknown>> => {
    const continuationClicked = await continueFromAboutYouCompletionPage(
      page,
      target,
      timeoutMs,
      logger,
    );
    const currentUrl = page.url();
    logger?.info("AboutYou 完成页已处理，继续后续 OAuth", {
      url: currentUrl,
      continuationClicked,
    });
    return {
      success: true,
      skipped: true,
      reason: "about-you-completion-confirmed",
      currentUrl,
      continueUrl: currentUrl,
      pageType: inferPageTypeFromUrl(currentUrl) || "about_you_completed",
      continuationClicked,
    };
  };

  const aboutYouReady = await waitForAboutYouNameInputOrCompletion(page, timeoutMs, logger);
  if (aboutYouReady.status === "completed") {
    logger?.info("AboutYou 已完成，跳过资料填写", {
      url: aboutYouReady.url,
      pageType: aboutYouReady.pageType,
    });
    return {
      success: true,
      skipped: true,
      reason: "about-you-already-completed",
      currentUrl: aboutYouReady.url,
      continueUrl: aboutYouReady.url,
      pageType: aboutYouReady.pageType,
    };
  }
  if (aboutYouReady.status === "completion-action") {
    return completeReadyPage(aboutYouReady.target);
  }

  const createAccountState = {
    status: 0,
    continueUrl: "",
    responsePageType: "",
    error: "",
  };

  const responseHandler = async (response: AutomationResponse) => {
    if (!response.url().includes("/api/accounts/create_account")) {
      return;
    }

    createAccountState.status = response.status();
    try {
      const payload = await response.json();
      createAccountState.continueUrl = String(payload.continue_url || "").trim();
      createAccountState.responsePageType = String((payload.page || {}).type || "").trim();
    } catch (error) {
      createAccountState.error = `create_account 响应解析失败: ${errorMessage(error)}`;
    }

    if (response.status() >= 400 && !createAccountState.error) {
      try {
        createAccountState.error = (await response.text()).slice(0, 300);
      } catch (error) {
        createAccountState.error = `HTTP ${response.status()}`;
      }
    }
  };

  page.on("response", responseHandler);

  try {
    logger?.action("开始填写 AboutYou", {
      url: page.url(),
    });
    try {
      await fillVisibleSelector(page, aboutYouReady.selector, context.name, timeoutMs);
    } catch (error) {
      const completionTarget = await resolveAboutYouCompletionAction(page);
      if (completionTarget) {
        logger?.warn("AboutYou 填写期间页面已进入完成页，改为点击继续", {
          message: errorMessage(error),
          url: page.url(),
        });
        return completeReadyPage(completionTarget);
      }
      throw error;
    }
    await saveScreenshot(page, artifactsDir, "08-about-you-name");

    let extraFieldResult = await fillAboutYouExtraFields(page, context, 4000);
    if (!extraFieldResult.submitted) {
      await submitAboutYouForm(page, context, timeoutMs, logger);
    }

    if (!extraFieldResult.filled && (await isStillOnAboutYou(page))) {
      extraFieldResult = await fillAboutYouExtraFields(page, context, 20000);
      if (extraFieldResult.filled) {
        logger?.action("AboutYou 出现年龄/生日字段，开始补填", {
          url: page.url(),
        });
        await saveScreenshot(page, artifactsDir, "09-about-you-extra");
        if (!extraFieldResult.submitted) {
          await submitAboutYouForm(page, context, timeoutMs, logger);
        }
      }
    }

    const result = await waitForAboutYouCompletion(page, createAccountState, timeoutMs, logger);
    await saveScreenshot(page, artifactsDir, "10-about-you-submitted");
    return result;
  } finally {
    page.off("response", responseHandler);
  }
}

export async function runOAuthFlow({
  page,
  context,
  oauth,
  flowDelayMs,
  artifactsDir,
  timeoutMs,
  logger,
  onPreviewPage,
  loginPreference = "email-otp",
}: {
  page: AutomationPage;
  context: AutomationIdentity;
  oauth: AutomationConfig["oauth"];
  flowDelayMs?: number;
  artifactsDir: string;
  timeoutMs: number;
  logger: RunLogger;
  onPreviewPage?: (page: AutomationPage) => void;
  loginPreference?: OAuthLoginPreference;
}): Promise<{ callbackUrl: string; tokens: OAuthTokenPayload }> {
  const oauthConfig = resolveOAuthConfig(oauth);
  const oauthStart = generateOAuthStart(oauthConfig);
  const oauthRawPage = await page.context().newPage();
  let bindOAuthPage = (nextPage: AutomationPage) => {
    onPreviewPage?.(nextPage);
  };
  const oauthPage = createManagedPage(oauthRawPage, {
    onReplace: (nextPage) => {
      bindOAuthPage(nextPage);
    },
  });
  oauthPage.__assertNotStopped = context.assertNotStopped;
  setPageFlowDelay(oauthPage, flowDelayMs ?? resolveFlowDelayMs(page));
  await oauthPage.bringToFront().catch(() => {});
  onPreviewPage?.(oauthRawPage);
  const oauthTimeoutMs = Math.max(timeoutMs, 120000);
  const callbackState = {
    callbackUrl: "",
  };
  const authorizeObservation = {
    status: 0,
    url: "",
  };
  let lastState = "";
  let stepIndex = 0;
  let completed = false;
  const runtimeBudget: OAuthRuntimeBudget = {
    passwordOtpSwitchAttempts: 0,
  };

  configureOAuthPage(oauthPage, oauthTimeoutMs);

  const responseHandler = (response: AutomationResponse) => {
    captureCallbackCandidate(callbackState, response.url());
    captureAuthorizeObservation(authorizeObservation, response, oauthConfig);
    try {
      const headers = response.headers();
      captureCallbackCandidate(callbackState, headers.location || headers.Location || "");
    } catch (error) {
      // Ignore response header parsing failures.
    }
  };

  bindOAuthPage = (nextPage: AutomationPage) => {
    nextPage.on?.("response", responseHandler);
    onPreviewPage?.(nextPage);
  };
  bindOAuthPage(oauthRawPage);

  try {
    logger?.action("打开 OAuth 标签页", {
      authUrl: oauthStart.authUrl,
    });
    await navigateWithRetry(oauthPage, oauthStart.authUrl, oauthTimeoutMs, logger, "OAuth");
    await oauthPage.bringToFront().catch(() => {});
    await waitForPageSettled(oauthPage, oauthTimeoutMs, {
      timeoutMs: Math.min(15000, oauthTimeoutMs),
      postIdleDelayMs: resolveFlowDelayMs(oauthPage),
    });
    await ensureOAuthCloudflareCheckpoint(
      oauthPage,
      oauthTimeoutMs,
      logger,
      "OAuth 初始页面",
    );
    await saveScreenshot(oauthPage, artifactsDir, "11-oauth-opened");

    let deadline = Date.now() + oauthTimeoutMs;
    while (Date.now() < deadline) {
      await assertPageNotStopped(oauthPage);
      if (callbackState.callbackUrl) {
        break;
      }

      captureCallbackCandidate(callbackState, oauthPage.url());
      if (callbackState.callbackUrl) {
        break;
      }

      const state = await detectOAuthPageState(oauthPage, oauthConfig, authorizeObservation);
      if (state !== lastState) {
        logger?.step(`OAuth 页面状态: ${state}`, {
          url: oauthPage.url(),
        });
        lastState = state;
        deadline = Date.now() + oauthTimeoutMs;
      }

      // 状态探测和具体操作之间也可能被 Cloudflare 接管。先处理挑战并
      // 重新探测页面，不能拿挑战前的 state 继续填写或提交旧表单。
      if (await ensureOAuthCloudflareCheckpoint(
        oauthPage,
        remainingOAuthDeadlineMs(deadline),
        logger,
        `OAuth ${state} 步骤前`,
      )) {
        deadline = Date.now() + oauthTimeoutMs;
        continue;
      }

      let next: OAuthStateHandleResult;
      try {
        next = await handleOAuthState({
          state,
          oauthPage,
          oauthTimeoutMs,
          artifactsDir,
          context,
          logger,
          callbackState,
          stepIndex,
          runtimeBudget,
          loginPreference,
          consentPathFragment: oauthConfig.consentPathFragment,
        });
      } catch (error) {
        // 表单动作抛错时，页面可能已经跳到了 callback（包括 error callback）。
        // 先捕获结果再离开当前窗口，避免把已提交邮箱当成可复用资源。
        if (await captureOAuthCallbackAfterActionError(oauthPage, callbackState, 500)) {
          next = { action: "break", stepIndex };
        } else {
          throw error;
        }
      }
      stepIndex = next.stepIndex;
      if (next.action === "break") {
        break;
      }

      // 每个状态步骤结束后再次检查。这样邮箱、密码、OTP、手机号、资料和
      // 授权确认任一步触发 Turnstile 时，下一步都只会在真实放行后执行。
      if (await ensureOAuthCloudflareCheckpoint(
        oauthPage,
        remainingOAuthDeadlineMs(deadline),
        logger,
        `OAuth ${state} 步骤后`,
      )) {
        deadline = Date.now() + oauthTimeoutMs;
        continue;
      }
      if (next.action === "continue") {
        deadline = Date.now() + oauthTimeoutMs;
        continue;
      }

      await delayWithPageStopCheck(oauthPage, resolveFlowDelayMs(oauthPage));
    }

    if (!callbackState.callbackUrl) {
      throw new Error(`OAuth 流程未拿到 callback_url，当前页面: ${oauthPage.url()}`);
    }

    commitOAuthMailboxBinding(context, logger, "oauth_callback");

    logger?.success("OAuth callback 已捕获", {
      callbackUrl: callbackState.callbackUrl,
    });

    const tokens = await exchangeCodeForTokens({
      page,
      callbackUrl: callbackState.callbackUrl,
      expectedState: oauthStart.state,
      codeVerifier: oauthStart.codeVerifier,
      oauth: oauthConfig,
      logger,
      onPreviewPage,
    });

    logger?.success("OpenAI OAuth 凭据已获取", {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      idToken: tokens.idToken,
      expiresIn: tokens.expiresIn,
      accountId: tokens.accountId,
    });

    await saveScreenshot(oauthPage, artifactsDir, "15-oauth-callback");
    completed = true;
    return {
      callbackUrl: callbackState.callbackUrl,
      tokens,
    };
  } finally {
    const activeOauthPage = oauthPage.__getTargetPage?.() ?? oauthPage;
    activeOauthPage.off?.("response", responseHandler);
    if (completed) {
      await oauthPage.close().catch(() => {});
    }
  }
}

type OAuthPageState =
  | "callback"
  | "session_invalid"
  | "authorize"
  | "authorize_blocked"
  | "add_phone"
  | "phone_verification"
  | "account_deactivated"
  | "email_already_in_use"
  | "unsupported_country"
  | "about_you"
  | "cloudflare"
  | "email"
  | "email_binding"
  | "password"
  | "email_otp"
  | "consent"
  | "unknown";

type OAuthStateHandleResult = {
  action: "break" | "continue" | "idle";
  stepIndex: number;
};

type OAuthAuthorizeObservation = {
  status: number;
  url: string;
};

type OAuthStateHandlerParams = {
  oauthPage: AutomationPage;
  oauthTimeoutMs: number;
  artifactsDir: string;
  context: AutomationIdentity;
  logger: RunLogger;
  callbackState: { callbackUrl: string };
  stepIndex: number;
  runtimeBudget: OAuthRuntimeBudget;
  loginPreference?: OAuthLoginPreference;
  consentPathFragment: string;
};

type OAuthRuntimeBudget = {
  passwordOtpSwitchAttempts: number;
};

type OAuthPhoneLoginTarget = {
  x: number;
  y: number;
  text: string;
};

async function handleOAuthState(params: OAuthStateHandlerParams & {
  state: OAuthPageState;
}): Promise<OAuthStateHandleResult> {
  const { state, ...shared } = params;

  switch (state) {
    case "callback":
      return handleOAuthCallbackState(shared);
    case "session_invalid":
      return handleOAuthSessionInvalidState(shared);
    case "authorize":
      return handleOAuthAuthorizeState(shared);
    case "authorize_blocked":
      return handleOAuthAuthorizeBlockedState(shared);
    case "add_phone":
      return handleOAuthAddPhoneState(shared);
    case "phone_verification":
      return handleOAuthPhoneVerificationState(shared);
    case "account_deactivated":
      return handleOAuthAccountDeactivatedState(shared);
    case "email_already_in_use":
      return handleOAuthEmailAlreadyInUseState(shared);
    case "unsupported_country":
      return handleOAuthUnsupportedCountryState(shared);
    case "about_you":
      return handleOAuthAboutYouState(shared);
    case "cloudflare":
      return handleOAuthCloudflareState(shared);
    case "email":
      return handleOAuthEmailState(shared);
    case "email_binding":
      return handleOAuthEmailBindingState(shared);
    case "password":
      return handleOAuthPasswordEntryState(shared);
    case "email_otp":
      return handleOAuthEmailOtpState(shared);
    case "consent":
      return handleOAuthConsentState(shared);
    default:
      return { action: "idle", stepIndex: shared.stepIndex };
  }
}

async function handleOAuthCallbackState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  params.callbackState.callbackUrl = params.oauthPage.url();
  return { action: "break", stepIndex: params.stepIndex };
}

async function handleOAuthSessionInvalidState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const pageText = await readOAuthPageText(params.oauthPage);
  await recordPageSnapshot(params.oauthPage, {
    label: "oauth-session-invalid",
    level: "warn",
    emoji: "♻️",
    message: "OAuth 登录会话已失效",
    meta: {
      url: params.oauthPage.url(),
      body: summarizeDiagnosticText(pageText),
    },
  }).catch(() => undefined);
  await saveScreenshot(
    params.oauthPage,
    params.artifactsDir,
    `12-oauth-session-invalid-${params.stepIndex + 1}`,
  ).catch(() => undefined);
  throw createOAuthSessionInvalidError();
}

async function handleOAuthAuthorizeState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  return { action: "idle", stepIndex: params.stepIndex };
}

async function handleOAuthAuthorizeBlockedState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const title = await params.oauthPage.title().catch(() => "");
  const body = await params.oauthPage.evaluate(() => String(document.body?.innerText || "")).catch(() => "");
  await recordPageSnapshot(params.oauthPage, {
    label: "oauth-authorize-blocked",
    level: "error",
    emoji: "🚫",
    message: "OAuth authorize 请求被拒绝",
    meta: {
      url: params.oauthPage.url(),
      title,
      body: summarizeDiagnosticText(body),
    },
  });
  await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-authorize-blocked-${params.stepIndex + 1}`).catch(() => {});
  throw new Error(`OAuth authorize 请求被拒绝: ${params.oauthPage.url()}`);
}

async function handleOAuthAddPhoneState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  if (params.context.failFastOnPhoneVerification) {
    throw new Error("OAuth 流程进入手机号验证");
  }

  const broker = params.context.smsActivationBroker;
  if (!broker) {
    const title = await params.oauthPage.title().catch(() => "");
    const body = await params.oauthPage.evaluate(() => String(document.body?.innerText || "")).catch(() => "");
    await recordPageSnapshot(params.oauthPage, {
      label: "oauth-add-phone",
      level: "warn",
      emoji: "📵",
      message: "OAuth 进入 add-phone",
      meta: {
        url: params.oauthPage.url(),
        title,
        body: summarizeDiagnosticText(body),
      },
    });
    await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-add-phone-${params.stepIndex + 1}`).catch(() => {});
    throw new Error("OAuth 流程进入 add-phone（电话号码必填），但未配置 SMS provider");
  }

  let lastError: unknown = null;
  phoneAttemptLoop:
  for (let phoneAttempt = 1; phoneAttempt <= OAUTH_MAX_PHONE_NUMBER_ATTEMPTS; phoneAttempt += 1) {
    const reservedLease = params.context.reservedSmsActivation ?? null;
    const lease = reservedLease ?? await broker.getActivation();
    if (reservedLease) {
      params.context.reservedSmsActivation = null;
    }
    const phoneNumber = `+${String(lease.phoneNumber || "").replace(/^\+/, "")}`;
    const phoneInput = resolveOAuthPhoneInput(phoneNumber, {
      countryIso: lease.countryIso,
      countryDialCode: lease.countryDialCode,
    });
    if (params.context.runId && params.context.email) {
      await broker.recordAttempt?.({
        runId: params.context.runId,
        email: params.context.email,
        activationId: lease.activationId,
        phoneNumber: lease.phoneNumber,
        round: lease.round,
      });
    }
    params.logger?.action("OAuth 进入手机号验证，开始发送短信验证码", {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      isNewActivation: lease.isNewActivation,
      requestedAnotherSms: lease.requestedAnotherSms,
      round: lease.round,
      phoneAttempt,
      maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
    });

    let verificationWait: Promise<SmsVerificationCode> | null = null;
    let verificationWaitAbandoned = false;
    const shouldPrimeSmsProviderBeforeSubmit = shouldPrimeOAuthSmsProviderBeforePhoneSubmit(lease);
    const startVerificationWait = (options: { suppressImmediateResendAction?: boolean } = {}) => {
      if (!verificationWait) {
        const smsWaitOptions = resolveOAuthSmsWaitOptions(lease);
        const waitResult = lease.waitForVerificationCode({
          resendImmediately: shouldPrimeSmsProviderBeforeSubmit,
          suppressImmediateResendAction: options.suppressImmediateResendAction ?? lease.requestedAnotherSms,
          keepAttemptOpenOnFailure: true,
          ...smsWaitOptions,
          assertNotStopped: params.context.assertNotStopped,
          shouldAbort: () => verificationWaitAbandoned,
          resendAction: async () => {
            if (verificationWaitAbandoned) {
              return undefined;
            }
            return clickVerificationResendButton(params.oauthPage, params.oauthTimeoutMs);
          },
        });
        verificationWait = Promise.resolve(waitResult);
        verificationWait.catch(() => undefined);
      }
      return verificationWait;
    };

    try {
      await ensureOAuthSmsDeliveryChannel(params.oauthPage, params.oauthTimeoutMs, params.logger, {
        stage: "before-phone-input",
      });
      await fillOAuthPhoneNumber(params.oauthPage, phoneInput, params.oauthTimeoutMs, params.logger);
      await ensureOAuthSmsDeliveryChannel(params.oauthPage, params.oauthTimeoutMs, params.logger, {
        stage: "after-phone-input",
        requireSmsWhenNonSmsVisible: true,
      });
      if (shouldPrimeSmsProviderBeforeSubmit) {
        startVerificationWait({ suppressImmediateResendAction: true });
      }
      await submitPrimaryAction(params.oauthPage, params.oauthTimeoutMs);
      await waitForOAuthPhoneCodeReady(
        params.oauthPage,
        resolveOAuthPhoneCodeReadyTimeoutMs(params.oauthTimeoutMs),
      );
      await ensureOAuthSmsDeliveryChannel(params.oauthPage, params.oauthTimeoutMs, params.logger, {
        stage: "after-phone-submit",
        requireSmsWhenNonSmsVisible: true,
        clickSmsOption: false,
      });
      startVerificationWait();
    } catch (error) {
      verificationWaitAbandoned = true;
      lastError = error;
      if (isOAuthPhoneCodeInputMissingError(error)) {
        const evidence = await collectOAuthPhoneInputEvidence(params.oauthPage).catch(() => ({}));
        params.logger?.warn("OAuth 手机号提交后验证码输入框未出现，已保存页面证据", {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          phoneAttempt,
          message: errorMessage(error),
          ...evidence,
        });
        await recordPageSnapshot(params.oauthPage, {
          label: "oauth-phone-code-input-missing",
          level: "warn",
          emoji: "📵",
          message: "OAuth 手机号提交后验证码输入框未出现",
          meta: {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            phoneAttempt,
            message: errorMessage(error),
            ...evidence,
          },
          bodyMaxLength: 1200,
        }).catch(() => undefined);
        await saveScreenshot(
          params.oauthPage,
          params.artifactsDir,
          `13-oauth-phone-code-input-missing-${params.stepIndex + phoneAttempt}`,
        ).catch(() => undefined);
      }
      if (isOAuthPhoneMaxUsageExceededError(error)) {
        const usage = await broker.getCurrentUsage().catch(() => ({ successfulTokenBindings: 0 }));
        if (phoneAttempt < OAUTH_MAX_PHONE_NUMBER_ATTEMPTS) {
          params.logger?.warn("OAuth 判定手机号已达可关联账户上限，取消当前号码并更换新号", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            successfulTokenBindings: usage.successfulTokenBindings,
            round: lease.round,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
          });
          if (broker.blockCurrentActivation) {
            await broker.blockCurrentActivation("phone_max_usage_exceeded").catch(() => undefined);
          } else {
            await broker.discardAndCancelCurrentActivation("phone_max_usage_exceeded").catch(() => undefined);
          }
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          continue;
        }

        params.logger?.warn("OAuth 判定手机号已达可关联账户上限，已到最大换号次数", {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          successfulTokenBindings: usage.successfulTokenBindings,
          round: lease.round,
          phoneAttempt,
          maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
        });
        if (broker.blockCurrentActivation) {
          await broker.blockCurrentActivation("phone_max_usage_exceeded").catch(() => undefined);
        } else {
          await broker.discardAndCancelCurrentActivation("phone_max_usage_exceeded").catch(() => undefined);
        }
        throw new OAuthPhoneMaxUsageExceededError(errorMessage(error), {
          activationId: lease.activationId,
          phoneNumber: lease.phoneNumber,
          round: lease.round,
        });
      }

      if (isOAuthPhoneNumberInUseError(error) || isOAuthPhoneInvalidError(error)) {
        const usage = await broker.getCurrentUsage().catch(() => ({ successfulTokenBindings: 0 }));
        const reason = getOAuthPhoneReplacementReason(error);
        const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
        params.logger?.warn(
          formatRejectedPhoneReplacementMessage(reason, canReplacePhone),
          {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            successfulTokenBindings: usage.successfulTokenBindings,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
          },
        );
        if (broker.blockCurrentActivation) {
          await broker.blockCurrentActivation(reason).catch(() => undefined);
        } else {
          await broker.discardAndCancelCurrentActivation(reason).catch(() => undefined);
        }
        if (!canReplacePhone) {
          throw new OAuthPhoneNumberInUseAfterBindingError(errorMessage(error), {
            activationId: lease.activationId,
            phoneNumber: lease.phoneNumber,
            successfulTokenBindings: usage.successfulTokenBindings,
          });
        }
        await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
        continue;
      }
      if (isOAuthPhoneSendUnavailableError(error)) {
        const usage = await broker.getCurrentUsage().catch(() => ({ successfulTokenBindings: 0 }));
        const reason = "phone_code_send_unavailable";
        const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
        params.logger?.warn(
          canReplacePhone
            ? "OAuth 判定手机号无法发送验证码，取消当前号码并更换新号"
            : "OAuth 判定手机号无法发送验证码，已到最大换号次数",
          {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            successfulTokenBindings: usage.successfulTokenBindings,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
          },
        );
        if (broker.blockCurrentActivation) {
          await broker.blockCurrentActivation(reason).catch(() => undefined);
        } else {
          await broker.discardAndCancelCurrentActivation(reason).catch(() => undefined);
        }
        if (!canReplacePhone) {
          throw error;
        }
        await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
        continue;
      }
      if (isOAuthPhoneRateLimitedError(error)) {
        const usage = await broker.getCurrentUsage().catch(() => ({ successfulTokenBindings: 0 }));
        if (usage.successfulTokenBindings <= 0) {
          const reason = "phone_verification_rate_limited";
          const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
          params.logger?.warn(
            formatRejectedPhoneReplacementMessage(reason, canReplacePhone),
            {
              activationId: lease.activationId,
              phoneNumber: phoneNumber,
              successfulTokenBindings: usage.successfulTokenBindings,
              phoneAttempt,
              maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
              message: errorMessage(error),
            },
          );
          await broker.discardAndCancelCurrentActivation(reason).catch(() => undefined);
          if (!canReplacePhone) {
            throw error;
          }
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          continue;
        }

        const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
        params.logger?.warn(
          canReplacePhone
            ? "OAuth 判定已绑定手机号触发手机验证频率限制，拉黑当前号码并更换新号"
            : "OAuth 判定已绑定手机号触发手机验证频率限制，已拉黑当前号码但到达最大换号次数",
          {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          successfulTokenBindings: usage.successfulTokenBindings,
          phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
          },
        );
        if (broker.blockCurrentActivation) {
          await broker.blockCurrentActivation("phone_verification_rate_limited").catch(() => undefined);
        } else {
          await broker.discardAndCancelCurrentActivation("phone_verification_rate_limited").catch(() => undefined);
        }
        if (canReplacePhone) {
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          continue;
        }
        throw error;
      }
      if (isOAuthPhoneCodeInputMissingError(error)) {
        const usage = await broker.getCurrentUsage().catch(() => ({ successfulTokenBindings: 0 }));
        const pageErrorText = await readOAuthPhoneNumberUnavailableError(params.oauthPage).catch(() => "");
        const reason = pageErrorText
          ? getOAuthPhoneReplacementReason(new Error(pageErrorText))
          : "phone_code_input_missing";
        const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
        params.logger?.warn(
          isOAuthPhoneMaxUsageExceededError(new Error(pageErrorText))
            ? (
              canReplacePhone
                ? "OAuth 判定手机号已达可关联账户上限，取消当前号码并更换新号"
                : "OAuth 判定手机号已达可关联账户上限，已到最大换号次数"
            )
            : (
              canReplacePhone
                ? "OAuth 手机号提交后验证码输入框未出现，取消当前号码并更换新号"
                : "OAuth 手机号提交后验证码输入框未出现，已到最大换号次数"
            ),
          {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            successfulTokenBindings: usage.successfulTokenBindings,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
            pageErrorText: pageErrorText ? summarizeDiagnosticText(pageErrorText) : null,
          },
        );
        if (reason === "phone_max_usage_exceeded") {
          if (broker.blockCurrentActivation) {
            await broker.blockCurrentActivation(reason).catch(() => undefined);
          } else {
            await broker.discardAndCancelCurrentActivation(reason).catch(() => undefined);
          }
        } else {
          await broker.discardAndCancelCurrentActivation(reason).catch(() => undefined);
        }
        if (!canReplacePhone) {
          throw error;
        }
        await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
        continue;
      }
      if (isOAuthNonSmsDeliveryChannelError(error)) {
        const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
        params.logger?.warn(
          canReplacePhone
            ? "OAuth 手机验证码发送方式不是短信，取消当前号码并更换新号"
            : "OAuth 手机验证码发送方式不是短信，已到最大换号次数",
          {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
            ...error.details,
          },
        );
        await broker.discardAndCancelCurrentActivation("non_sms_delivery_channel").catch(() => undefined);
        if (!canReplacePhone) {
          throw error;
        }
        await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
        continue;
      }
      await broker.markAsFailed(true).catch(() => undefined);
      throw error;
    }

    let smsCodeReceived = false;
    try {
      let verification: SmsVerificationCode;
      try {
        verification = await startVerificationWait();
      } catch (initialWaitError) {
        if (!(initialWaitError instanceof SmsResendCooldownError)) {
          throw initialWaitError;
        }
        params.logger?.warn("SMSPool 当前号码 resend 冷却中，保留当前验证码页继续等待当前号码短信", {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          phoneAttempt,
          maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
          retryAfterSeconds: initialWaitError.retryAfterSeconds,
          message: errorMessage(initialWaitError),
        });
        verificationWait = Promise.resolve(lease.waitForVerificationCode({
          resendImmediately: false,
          keepAttemptOpenOnFailure: true,
          waitTimeoutMs: OAUTH_SMS_CODE_WAIT_TIMEOUT_MS,
          maxResendAttempts: 0,
          assertNotStopped: params.context.assertNotStopped,
          shouldAbort: () => verificationWaitAbandoned,
        }));
        verificationWait.catch(() => undefined);
        verification = await verificationWait;
      }
      smsCodeReceived = true;
      const maxPhoneCodeAttempts = 3;
      let phoneCodeAccepted = false;
      for (let attempt = 1; attempt <= maxPhoneCodeAttempts; attempt += 1) {
        params.context.verificationCode = verification.code;
        params.logger?.mail("短信验证码已获取", {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          source: verification.source,
          code: verification.code,
          attempt,
        });

        await retryAction(params.oauthPage, params.oauthTimeoutMs, params.logger, "OAuth 手机验证码输入", async () => {
          params.logger?.action("OAuth 开始填写手机验证码", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            attempt,
            codeLength: String(verification.code || "").length,
          });
          const selector = await fillOAuthPhoneVerificationCode(
            params.oauthPage,
            verification.code,
            Math.min(params.oauthTimeoutMs, 15000),
          );
          params.logger?.success("OAuth 手机验证码已写入页面", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            attempt,
            selector,
            codeLength: String(verification.code || "").length,
          });
          await submitPrimaryAction(params.oauthPage, params.oauthTimeoutMs);
          params.logger?.action("OAuth 手机验证码提交动作已触发", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            attempt,
            url: params.oauthPage.url(),
          });
        });

        const transition = await waitForOAuthPhoneOtpSubmissionTransition(
          params.oauthPage,
          params.consentPathFragment,
          params.oauthTimeoutMs,
        );
        if (transition === "advanced") {
          phoneCodeAccepted = true;
          break;
        }
        if (transition === "phone_unavailable") {
          const pageErrorText = await readOAuthPhoneNumberUnavailableError(params.oauthPage).catch(() => "");
          const usage = await broker.getCurrentUsage().catch(() => ({ successfulTokenBindings: 0 }));
          const reason = getOAuthPhoneReplacementReason(new Error(pageErrorText || "phone_number_unavailable"));
          const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
          params.logger?.warn(
            formatRejectedPhoneReplacementMessage(reason, canReplacePhone),
            {
              activationId: lease.activationId,
              phoneNumber: phoneNumber,
              successfulTokenBindings: usage.successfulTokenBindings,
              phoneAttempt,
              maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
              attempt,
              maxPhoneCodeAttempts,
              message: pageErrorText ? summarizeDiagnosticText(pageErrorText) : "phone_number_unavailable",
            },
          );
          if (broker.blockCurrentActivation) {
            await broker.blockCurrentActivation(reason).catch(() => undefined);
          } else {
            await broker.discardAndCancelCurrentActivation(reason).catch(() => undefined);
          }
          if (!canReplacePhone) {
            throw new OAuthPhoneNumberInUseAfterBindingError(pageErrorText || "phone_number_unavailable", {
              activationId: lease.activationId,
              phoneNumber: lease.phoneNumber,
              successfulTokenBindings: usage.successfulTokenBindings,
            });
          }
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          lastError = new Error(pageErrorText || "OAuth 手机号不可继续使用，已更换新号");
          continue phoneAttemptLoop;
        }
        if (transition !== "invalid" || attempt >= maxPhoneCodeAttempts) {
          await recordOAuthPhoneCodeSubmissionFailure(params, lease, phoneNumber, {
            attempt,
            maxPhoneCodeAttempts,
            phoneAttempt,
            transition,
          });
          throw new Error(`OAuth 手机验证码提交未通过: ${transition}`);
        }

        if (attempt >= 2 && phoneAttempt < OAUTH_MAX_PHONE_NUMBER_ATTEMPTS) {
          params.logger?.warn("OAuth 手机验证码连续无效，归档当前 SMS 订单并原地更换新号", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            attempt,
            maxPhoneCodeAttempts,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
          });
          await broker.discardCurrentActivationForReplacement?.("sms_code_repeated_invalid");
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          lastError = new Error("OAuth 手机验证码连续无效，已更换新号");
          continue phoneAttemptLoop;
        }

        params.logger?.warn("OAuth 手机验证码被页面判定无效，重新请求下一条短信", {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          attempt,
          maxPhoneCodeAttempts,
        });
        try {
          verification = await lease.waitForVerificationCode({
            resendImmediately: true,
            keepAttemptOpenOnFailure: true,
            waitTimeoutMs: OAUTH_SMS_CODE_WAIT_TIMEOUT_MS,
            resendIntervalMs: OAUTH_SMS_CODE_RESEND_INTERVAL_MS,
            maxResendAttempts: OAUTH_SMS_CODE_MAX_RESEND_ATTEMPTS,
            assertNotStopped: params.context.assertNotStopped,
            shouldAbort: () => verificationWaitAbandoned,
            resendAction: async () => {
              return clickVerificationResendButton(params.oauthPage, params.oauthTimeoutMs);
            },
          });
        } catch (smsWaitError) {
          if (smsWaitError instanceof SmsResendCooldownError && phoneAttempt < OAUTH_MAX_PHONE_NUMBER_ATTEMPTS) {
            const cooldownUntil = new Date(Date.now() + smsWaitError.retryAfterSeconds * 1000);
            params.logger?.warn("SMSPool 当前号码 resend 冷却中，暂存号码并原地更换新号", {
              activationId: lease.activationId,
              phoneNumber: phoneNumber,
              attempt,
              maxPhoneCodeAttempts,
              phoneAttempt,
              maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
              retryAfterSeconds: smsWaitError.retryAfterSeconds,
              cooldownUntil: cooldownUntil.toISOString(),
              message: errorMessage(smsWaitError),
            });
            await broker.deferCurrentActivationUntil?.(cooldownUntil, "sms_resend_cooldown");
            await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
            lastError = smsWaitError;
            continue phoneAttemptLoop;
          }
          if (phoneAttempt >= OAUTH_MAX_PHONE_NUMBER_ATTEMPTS) {
            throw smsWaitError;
          }
          params.logger?.warn("OAuth 手机验证码无效后下一条短信超时，归档当前 SMS 订单并原地更换新号", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            attempt,
            maxPhoneCodeAttempts,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(smsWaitError),
          });
          await broker.discardCurrentActivationForReplacement?.("sms_code_invalid_next_timeout");
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          lastError = smsWaitError;
          continue phoneAttemptLoop;
        }
        smsCodeReceived = true;
      }
      if (!phoneCodeAccepted) {
        throw new Error("OAuth 手机验证码提交未通过");
      }
      await broker.markAsSucceed();
      lastError = null;
      break;
    } catch (error) {
      if (!smsCodeReceived) {
        if (error instanceof SmsCodeSendNotStartedError && hasRemainingOAuthPhoneAttempts(phoneAttempt)) {
          params.logger?.warn("SMSPool 判定短信发送未成立，取消当前号码并原地更换新号", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
          });
          await broker.discardAndCancelCurrentActivation("sms_code_send_not_started").catch(() => undefined);
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          lastError = error;
          continue phoneAttemptLoop;
        }
        if (error instanceof SmsResendCooldownError && hasRemainingOAuthPhoneAttempts(phoneAttempt)) {
          const cooldownUntil = new Date(Date.now() + error.retryAfterSeconds * 1000);
          params.logger?.warn("SMSPool 当前号码 resend 冷却中，暂存号码并原地更换新号", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            retryAfterSeconds: error.retryAfterSeconds,
            cooldownUntil: cooldownUntil.toISOString(),
            message: errorMessage(error),
          });
          await broker.deferCurrentActivationUntil?.(cooldownUntil, "sms_resend_cooldown");
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          lastError = error;
          continue phoneAttemptLoop;
        }
        const canReplacePhone = hasRemainingOAuthPhoneAttempts(phoneAttempt);
        params.logger?.warn(
          canReplacePhone
            ? "短信验证码等待超时，准备先取消当前号码再换号"
            : "短信验证码等待超时，已到最大换号次数，准备取消当前号码并结束本轮",
          {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          phoneAttempt,
          maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
          message: errorMessage(error),
          },
        );
        let discardedUnusedActivation = false;
        try {
          discardedUnusedActivation = await broker.discardCurrentActivationIfUnused("sms_code_timeout_unused");
        } catch (cancelError) {
          params.logger?.warn("短信验证码等待超时，但当前号码取消失败，停止换号", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
            cancelMessage: errorMessage(cancelError),
          });
          throw cancelError;
        }
        if (discardedUnusedActivation) {
          params.logger?.warn(
            canReplacePhone
              ? "短信验证码等待超时，未绑定号码已取消，原地更换新号"
              : "短信验证码等待超时，未绑定号码已取消，但已到最大换号次数",
            {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
            },
          );
          if (!canReplacePhone) {
            throw error;
          }
          await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
          lastError = error;
          continue;
        }
        params.logger?.warn(
          canReplacePhone
            ? "短信验证码等待超时，已绑定历史号码已取消，原地更换新号"
            : "短信验证码等待超时，已绑定历史号码已取消，但已到最大换号次数",
          {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          phoneAttempt,
          maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
          message: errorMessage(error),
          },
        );
        try {
          await broker.discardCurrentActivationForReplacement?.("sms_code_timeout_bound");
        } catch (cancelError) {
          params.logger?.warn("短信验证码等待超时，但已绑定历史号码取消失败，停止换号", {
            activationId: lease.activationId,
            phoneNumber: phoneNumber,
            phoneAttempt,
            maxPhoneAttempts: OAUTH_MAX_PHONE_NUMBER_ATTEMPTS,
            message: errorMessage(error),
            cancelMessage: errorMessage(cancelError),
          });
          throw cancelError;
        }
        if (!canReplacePhone) {
          throw error;
        }
        await reloadOAuthAddPhonePage(params.oauthPage, params.oauthTimeoutMs, params.logger);
        lastError = error;
        continue;
      }
      if (smsCodeReceived) {
        const result = typeof broker.completeCurrentActivation === "function"
          ? await broker.completeCurrentActivation().catch(error => `failed: ${errorMessage(error)}`)
          : "skipped: broker_complete_current_activation_unavailable";
        params.logger?.warn("短信验证码已收到但后续流程失败，当前 SMS 订单已单独归档", {
          activationId: lease.activationId,
          phoneNumber: phoneNumber,
          result,
          message: errorMessage(error),
        });
      } else {
        await broker.markAsFailed(true).catch(() => undefined);
      }
      throw error;
    }
  }

  if (lastError) {
    throw lastError;
  }

  const nextStepIndex = params.stepIndex + 1;
  await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-phone-${nextStepIndex}`).catch(() => {});
  return { action: "continue", stepIndex: nextStepIndex };
}

async function recordOAuthPhoneCodeSubmissionFailure(
  params: OAuthStateHandlerParams,
  lease: ActivationLease,
  phoneNumber: string,
  details: {
    attempt: number;
    maxPhoneCodeAttempts: number;
    phoneAttempt: number;
    transition: "invalid" | "stalled" | "phone_unavailable";
  },
): Promise<void> {
  const title = typeof params.oauthPage.title === "function"
    ? await params.oauthPage.title().catch(() => "")
    : "";
  const body = await params.oauthPage.evaluate(() => String(document.body?.innerText || "")).catch(() => "");
  const url = typeof params.oauthPage.url === "function" ? params.oauthPage.url() : "";
  const meta = {
    activationId: lease.activationId,
    phoneNumber: phoneNumber,
    ...details,
    url,
    title,
    body: summarizeDiagnosticText(body, 600),
  };

  params.logger?.warn("OAuth 手机验证码提交后页面未推进，已保存 OAuth 页证据", meta);
  await recordPageSnapshot(params.oauthPage, {
    label: "oauth-phone-code-submission-failed",
    level: "warn",
    emoji: "📵",
    message: "OAuth 手机验证码提交后页面未推进",
    meta,
    bodyMaxLength: 1200,
  }).catch(() => undefined);
  await saveScreenshot(
    params.oauthPage,
    params.artifactsDir,
    `13-oauth-phone-code-${details.transition}-${params.stepIndex + details.phoneAttempt}-${details.attempt}`,
  ).catch(() => undefined);
}

function resolveOAuthSmsWaitOptions(lease: { round: number; requestedAnotherSms: boolean }) {
  if (lease.round <= 1 && !lease.requestedAnotherSms) {
    return {
      waitTimeoutMs: OAUTH_FIRST_SMS_CODE_WAIT_TIMEOUT_MS,
      maxResendAttempts: 0,
    };
  }
  return {
    waitTimeoutMs: OAUTH_SMS_CODE_WAIT_TIMEOUT_MS,
    resendIntervalMs: OAUTH_SMS_CODE_RESEND_INTERVAL_MS,
    maxResendAttempts: OAUTH_SMS_CODE_MAX_RESEND_ATTEMPTS,
  };
}

function shouldPrimeOAuthSmsProviderBeforePhoneSubmit(
  lease: Pick<ActivationLease, "isNewActivation" | "requestedAnotherSms" | "reusedExisting" | "round">,
): boolean {
  return Boolean(
    lease.requestedAnotherSms
    || lease.reusedExisting
    || !lease.isNewActivation
    || lease.round > 1,
  );
}

function resolveOAuthPhoneCodeReadyTimeoutMs(oauthTimeoutMs: number): number {
  if (oauthTimeoutMs < 30000) {
    return oauthTimeoutMs;
  }
  return OAUTH_PHONE_CODE_READY_TIMEOUT_MS;
}

export const __test__ = {
  clickOAuthPhoneLoginOption,
  continueFromAboutYouCompletionPage,
  commitOAuthMailboxBinding,
  ensureOAuthPhoneLoginInput,
  handleOAuthAddPhoneState,
  handleOAuthEmailBindingState,
  handleOAuthPhoneLoginState,
  resolveOAuthPhoneCodeReadyTimeoutMs,
  ensureOAuthSmsDeliveryChannel,
  handleOAuthPasswordState,
  isOAuthSessionInvalidText,
  switchToEmailOtpLogin,
  acceptAboutYouRequiredCheckboxes,
  ensureAboutYouBirthdateBeforeSubmit,
  submitAboutYouForm,
  ensureAboutYouBirthdate,
  fillBirthdayDateField,
  fillAboutYouExtraFields,
  resolveAboutYouCompletionAction,
  waitForAboutYouNameInputOrCompletion,
  parseBirthdateParts,
  waitForAboutYouCompletion,
  fillOAuthPhoneVerificationCode,
  waitForOAuthPhoneOtpSubmissionTransition,
  handleOAuthPhoneVerificationState,
  handleOAuthConsentState,
  ensureOAuthCloudflareCheckpoint,
  waitForOAuthPasswordSubmissionTransition,
  deriveCodexDesktopSurfaceStableId,
};

async function handleOAuthPhoneVerificationState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  if (params.context.failFastOnPhoneVerification) {
    throw new Error("OAuth 流程进入手机号验证");
  }

  if (!params.context.smsActivationBroker) {
    const title = await params.oauthPage.title().catch(() => "");
    const body = await params.oauthPage.evaluate(() => String(document.body?.innerText || "")).catch(() => "");
    await recordPageSnapshot(params.oauthPage, {
      label: "oauth-phone-verification",
      level: "warn",
      emoji: "📵",
      message: "OAuth 进入 phone-verification",
      meta: {
        url: params.oauthPage.url(),
        title,
        body: summarizeDiagnosticText(body),
      },
    });
    await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-phone-verification-${params.stepIndex + 1}`).catch(() => {});
    throw new Error("OAuth 流程进入手机号验证（电话号码必填），但未配置 SMS provider");
  }

  const transition = await waitForOAuthPhoneOtpSubmissionTransition(
    params.oauthPage,
    params.consentPathFragment,
    params.oauthTimeoutMs,
  );
  if (transition === "invalid") {
    throw new Error("OAuth 手机验证码提交未通过: invalid");
  }
  if (transition === "phone_unavailable") {
    const pageErrorText = await readOAuthPhoneNumberUnavailableError(params.oauthPage).catch(() => "");
    throw new OAuthPhoneNumberInUseAfterBindingError(pageErrorText || "phone_number_unavailable", {
      activationId: "",
      phoneNumber: "",
      successfulTokenBindings: 0,
    });
  }
  if (transition === "stalled") {
    throw new Error("OAuth 手机验证码提交未通过: stalled");
  }
  return { action: "continue", stepIndex: params.stepIndex };
}

async function handleOAuthUnsupportedCountryState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const title = await params.oauthPage.title().catch(() => "");
  const body = await params.oauthPage.evaluate(() => String(document.body?.innerText || "")).catch(() => "");
  await recordPageSnapshot(params.oauthPage, {
    label: "oauth-unsupported-region",
    level: "error",
    emoji: "🚫",
    message: "OAuth 国家/地区不支持",
    meta: {
      url: params.oauthPage.url(),
      title,
      body,
    },
  });
  throw new Error("OAuth 国家/地区不支持（unsupported_country_region_territory）");
}

async function handleOAuthAccountDeactivatedState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const title = await params.oauthPage.title().catch(() => "");
  const body = await params.oauthPage.evaluate(() => String(document.body?.innerText || "")).catch(() => "");
  await recordPageSnapshot(params.oauthPage, {
    label: "oauth-account-deactivated",
    level: "error",
    emoji: "⛔",
    message: "OpenAI 账号已被停用",
    meta: {
      url: params.oauthPage.url(),
      title,
      body: summarizeDiagnosticText(body),
      errorCode: "account_deactivated",
    },
  });
  await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-account-deactivated-${params.stepIndex + 1}`).catch(() => {});
  throw new Error("OpenAI 账号已被停用（account_deactivated）");
}

async function handleOAuthEmailAlreadyInUseState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const title = await params.oauthPage.title().catch(() => "");
  const body = await params.oauthPage.evaluate(() => String(document.body?.innerText || "")).catch(() => "");
  await recordPageSnapshot(params.oauthPage, {
    label: "oauth-email-already-in-use",
    level: "error",
    emoji: "⛔",
    message: "OpenAI 邮箱已被使用",
    meta: {
      url: params.oauthPage.url(),
      title,
      body: summarizeDiagnosticText(body),
      errorCode: OPENAI_EMAIL_ALREADY_IN_USE_CODE,
    },
  });
  await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-email-already-in-use-${params.stepIndex + 1}`).catch(() => {});
  throw new Error(`OpenAI 邮箱已被使用（${OPENAI_EMAIL_ALREADY_IN_USE_CODE}）`);
}

async function handleOAuthAboutYouState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  await retryAction(
    params.oauthPage,
    params.oauthTimeoutMs,
    params.logger,
    "OAuth AboutYou 填写",
    async () => {
      await completeAboutYou({
        page: params.oauthPage,
        context: params.context,
        artifactsDir: params.artifactsDir,
        timeoutMs: params.oauthTimeoutMs,
        logger: params.logger,
      });
    },
    { reloadOnFailure: params.loginPreference !== "phone-password" },
  );
  const nextStepIndex = params.stepIndex + 1;
  await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-about-you-${nextStepIndex}`);
  return { action: "continue", stepIndex: nextStepIndex };
}

async function handleOAuthCloudflareState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  await ensureOAuthCloudflareCheckpoint(
    params.oauthPage,
    Math.min(params.oauthTimeoutMs, OAUTH_CLOUDFLARE_WAIT_MS),
    params.logger,
    "OAuth",
  );
  return { action: "continue", stepIndex: params.stepIndex };
}

/**
 * 在 OpenAI 状态机的步骤边界确认 Cloudflare 已真正放行。
 *
 * 返回 true 表示本次处理过挑战，调用方必须重新识别页面状态；返回 false
 * 表示当前没有挑战，可继续执行本步骤。挑战在预算内仍未消失则直接失败，
 * 绝不在验证页上沿用旧页面状态继续填表或提交。
 */
async function ensureOAuthCloudflareCheckpoint(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
  label: string,
): Promise<boolean> {
  await assertPageNotStopped(page);
  if (!(await isCloudflareChallengePage(page))) {
    return false;
  }

  const waitMs = Math.min(
    OAUTH_CLOUDFLARE_WAIT_MS,
    Math.max(1000, Number(timeoutMs) || 0),
  );
  const cleared = await waitForCloudflareClear(page, waitMs, logger, label).catch(() => false);
  if (cleared || !(await isCloudflareChallengePage(page))) {
    return true;
  }

  throw new Error(`${label} Cloudflare 人机验证未在 ${waitMs}ms 内通过`);
}

function remainingOAuthDeadlineMs(deadline: number): number {
  return Math.max(1000, deadline - Date.now());
}

async function handleOAuthEmailState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  if (params.loginPreference === "phone-password") {
    return handleOAuthPhoneLoginState(params);
  }

  await retryAction(params.oauthPage, params.oauthTimeoutMs, params.logger, "OAuth 邮箱输入", async () => {
    await fillFirstVisibleSelector(params.oauthPage, OAUTH_EMAIL_SELECTORS, params.context.email, params.oauthTimeoutMs);
    params.context.mailVerificationRequestedAtMs = Date.now();
    await submitPrimaryAction(params.oauthPage, params.oauthTimeoutMs);
  });
  const nextStepIndex = params.stepIndex + 1;
  const nextState = await waitForOAuthEmailSubmissionTransition(
    params.oauthPage,
    params.consentPathFragment,
    params.oauthTimeoutMs,
    params.logger,
  );
  await saveScreenshot(params.oauthPage, params.artifactsDir, `11-oauth-email-${nextStepIndex}`);
  if (nextState === "password") {
    const advancedStepIndex = await handleOAuthPasswordState({
      oauthPage: params.oauthPage,
      oauthTimeoutMs: params.oauthTimeoutMs,
      artifactsDir: params.artifactsDir,
      logger: params.logger,
      stepIndex: nextStepIndex,
      runtimeBudget: params.runtimeBudget,
      context: params.context,
      loginPreference: params.loginPreference,
      consentPathFragment: params.consentPathFragment,
    });
    return { action: "continue", stepIndex: advancedStepIndex };
  }
  return { action: "continue", stepIndex: nextStepIndex };
}

async function handleOAuthEmailBindingState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const email = String(params.context.email || "").trim();
  if (!email) {
    throw new Error("OAuth 绑定邮箱缺少邮箱地址");
  }

  await retryAction(
    params.oauthPage,
    params.oauthTimeoutMs,
    params.logger,
    "OAuth 绑定邮箱输入",
    async () => {
      await fillFirstVisibleSelector(
        params.oauthPage,
        OAUTH_EMAIL_SELECTORS,
        email,
        params.oauthTimeoutMs,
      );
      params.context.mailVerificationRequestedAtMs = Date.now();
      await submitPrimaryAction(params.oauthPage, params.oauthTimeoutMs);
    },
    { reloadOnFailure: false },
  );

  const nextStepIndex = params.stepIndex + 1;
  const nextState = await waitForOAuthEmailSubmissionTransition(
    params.oauthPage,
    params.consentPathFragment,
    params.oauthTimeoutMs,
    params.logger,
    { initialState: "email_binding" },
  );
  await saveScreenshot(params.oauthPage, params.artifactsDir, `11-oauth-email-binding-${nextStepIndex}`);

  if (nextState === "password") {
    const advancedStepIndex = await handleOAuthPasswordState({
      oauthPage: params.oauthPage,
      oauthTimeoutMs: params.oauthTimeoutMs,
      artifactsDir: params.artifactsDir,
      logger: params.logger,
      stepIndex: nextStepIndex,
      runtimeBudget: params.runtimeBudget,
      context: params.context,
      loginPreference: params.loginPreference,
      consentPathFragment: params.consentPathFragment,
    });
    return { action: "continue", stepIndex: advancedStepIndex };
  }

  if (!["email_otp", "consent", "callback", "about_you", "add_phone"].includes(nextState)) {
    throw new Error(`OAuth 绑定邮箱提交后未进入验证码页: ${params.oauthPage.url()}`);
  }

  return { action: "continue", stepIndex: nextStepIndex };
}

async function handleOAuthPhoneLoginState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const credential = params.context.phoneSignupCredential;
  if (!credential?.phoneNumber) {
    throw new Error("OAuth 会话恢复缺少手机号注册凭据，无法使用手机号重新登录");
  }

  await retryAction(
    params.oauthPage,
    params.oauthTimeoutMs,
    params.logger,
    "OAuth 手机号登录",
    async () => {
      await ensureOAuthPhoneLoginInput(params.oauthPage, params.oauthTimeoutMs, params.logger);
      await fillOAuthPhoneNumber(
        params.oauthPage,
        resolveOAuthPhoneInput(credential.phoneNumber, credential),
        params.oauthTimeoutMs,
        params.logger,
      );
      await submitPrimaryAction(params.oauthPage, params.oauthTimeoutMs);
    },
    { reloadOnFailure: false },
  );

  const nextStepIndex = params.stepIndex + 1;
  const nextState = await waitForOAuthEmailSubmissionTransition(
    params.oauthPage,
    params.consentPathFragment,
    params.oauthTimeoutMs,
    params.logger,
  );
  await saveScreenshot(params.oauthPage, params.artifactsDir, `11-oauth-phone-login-${nextStepIndex}`);

  if (nextState === "password") {
    const advancedStepIndex = await handleOAuthPasswordState({
      oauthPage: params.oauthPage,
      oauthTimeoutMs: params.oauthTimeoutMs,
      artifactsDir: params.artifactsDir,
      logger: params.logger,
      stepIndex: nextStepIndex,
      runtimeBudget: params.runtimeBudget,
      context: params.context,
      loginPreference: params.loginPreference,
      consentPathFragment: params.consentPathFragment,
    });
    return { action: "continue", stepIndex: advancedStepIndex };
  }

  if (["callback", "consent", "about_you", "add_phone", "email_binding"].includes(nextState)) {
    return { action: "continue", stepIndex: nextStepIndex };
  }

  throw new Error(`OAuth 手机号提交后未进入密码页: ${params.oauthPage.url()}`);
}

async function handleOAuthPasswordEntryState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const nextStepIndex = await handleOAuthPasswordState({
    oauthPage: params.oauthPage,
    oauthTimeoutMs: params.oauthTimeoutMs,
    artifactsDir: params.artifactsDir,
    logger: params.logger,
    stepIndex: params.stepIndex,
    runtimeBudget: params.runtimeBudget,
    context: params.context,
    loginPreference: params.loginPreference,
    consentPathFragment: params.consentPathFragment,
  });
  return { action: "continue", stepIndex: nextStepIndex };
}

async function handleOAuthEmailOtpState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const code = await waitForVerificationCodeWithResend({
    context: params.context,
    logger: params.logger,
    page: params.oauthPage,
    timeoutMs: MAIL_VERIFICATION_TIMEOUT_MS,
  });
  await retryAction(
    params.oauthPage,
    params.oauthTimeoutMs,
    params.logger,
    "OAuth 验证码输入",
    async () => {
      await fillFirstVisibleSelector(params.oauthPage, OAUTH_CODE_SELECTORS, code, params.oauthTimeoutMs);
      await submitPrimaryAction(params.oauthPage, params.oauthTimeoutMs);
    },
    { reloadOnFailure: false },
  );
  commitOAuthMailboxBinding(params.context, params.logger, "oauth_email_otp_submitted");
  await waitForOAuthOtpSubmissionTransition(
    params.oauthPage,
    params.consentPathFragment,
    params.oauthTimeoutMs,
  );
  const nextStepIndex = params.stepIndex + 1;
  await saveScreenshot(params.oauthPage, params.artifactsDir, `13-oauth-otp-${nextStepIndex}`);
  return { action: "continue", stepIndex: nextStepIndex };
}

async function handleOAuthConsentState(params: OAuthStateHandlerParams): Promise<OAuthStateHandleResult> {
  const attempts = 1;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await assertPageNotStopped(params.oauthPage);
    try {
      await submitPrimaryAction(params.oauthPage, params.oauthTimeoutMs);
      const nextStepIndex = params.stepIndex + 1;
      await saveScreenshot(params.oauthPage, params.artifactsDir, `14-oauth-consent-${nextStepIndex}`);
      params.logger?.info("OAuth 授权确认已提交，等待 callback", {
        stepIndex: nextStepIndex,
        url: params.oauthPage.url(),
      });
      const submissionState = await waitForOAuthConsentSubmissionTransition(
        params.oauthPage,
        params.callbackState,
        params.consentPathFragment,
        params.oauthTimeoutMs,
        params.logger,
      );
      if (submissionState === "callback") {
        return { action: "break", stepIndex: nextStepIndex };
      }
      if (submissionState === "advanced") {
        return { action: "continue", stepIndex: nextStepIndex };
      }
      throw new Error(`OAuth 授权确认后未捕获 callback，当前页面: ${params.oauthPage.url()}`);
    } catch (error) {
      lastError = error;
      if (await captureOAuthCallbackAfterActionError(params.oauthPage, params.callbackState, params.oauthTimeoutMs)) {
        return { action: "break", stepIndex: params.stepIndex + 1 };
      }
      const cloudflareCleared = await waitForCloudflareClear(
        params.oauthPage,
        params.oauthTimeoutMs,
        params.logger,
        "OAuth 授权确认",
      ).catch(() => false);
      if (cloudflareCleared) {
        continue;
      }
      params.logger?.warn("OAuth 授权确认失败，交由新浏览器恢复", {
        step: "OAuth 授权确认",
        attempt,
        message: errorMessage(error),
      });
    }
  }

  throw lastError ?? new Error("OAuth 操作失败: OAuth 授权确认");
}

async function waitForOAuthConsentSubmissionTransition(
  page: AutomationPage,
  callbackState: { callbackUrl: string },
  consentPathFragment: string,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<"callback" | "advanced" | "stalled"> {
  const waitMs = Math.min(timeoutMs, OAUTH_CONSENT_SUBMISSION_WAIT_MS);
  const startedAt = Date.now();
  const deadline = startedAt + waitMs;
  let lastProgressLogAt = startedAt;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    await assertOAuthSessionValid(page);
    const currentUrl = String(page.url?.() || "").trim();
    captureCallbackCandidate(callbackState, currentUrl);
    if (callbackState.callbackUrl) {
      return "callback";
    }

    const href = await page.evaluate(() => String(window.location.href || "")).catch(() => "");
    captureCallbackCandidate(callbackState, href);
    if (callbackState.callbackUrl) {
      return "callback";
    }

    if (currentUrl && !currentUrl.includes(consentPathFragment)) {
      return "advanced";
    }

    const now = Date.now();
    if (now - lastProgressLogAt >= OAUTH_CONSENT_SUBMISSION_PROGRESS_LOG_MS) {
      logger?.wait?.("OAuth 授权确认后仍在等待 callback", {
        elapsedMs: now - startedAt,
        timeoutMs: waitMs,
        url: currentUrl,
      });
      lastProgressLogAt = now;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  captureCallbackCandidate(callbackState, String(page.url?.() || "").trim());
  if (callbackState.callbackUrl) {
    return "callback";
  }

  return "stalled";
}

async function handleOAuthPasswordState(params: {
  oauthPage: AutomationPage;
  oauthTimeoutMs: number;
  artifactsDir: string;
  logger: RunLogger;
  stepIndex: number;
  runtimeBudget: OAuthRuntimeBudget;
  context?: AutomationIdentity;
  loginPreference?: OAuthLoginPreference;
  consentPathFragment?: string;
}): Promise<number> {
  const { oauthPage, oauthTimeoutMs, artifactsDir, logger } = params;
  const nextStepIndex = params.stepIndex + 1;

  if (params.loginPreference === "phone-password") {
    const password = String(params.context?.password || "").trim();
    if (!password) {
      throw new Error("OAuth 会话恢复缺少账号密码，无法完成手机号重新登录");
    }

    logger?.info("OAuth 会话恢复：手机号已确认，开始输入密码", {
      url: oauthPage.url(),
    });
    await retryAction(
      oauthPage,
      oauthTimeoutMs,
      logger,
      "OAuth 手机号密码登录",
      async () => {
        await fillFirstVisibleSelector(oauthPage, OAUTH_PASSWORD_SELECTORS, password, oauthTimeoutMs);
        await submitPrimaryAction(oauthPage, oauthTimeoutMs);
      },
      { reloadOnFailure: false },
    );
    await waitForOAuthPasswordSubmissionTransition(
      oauthPage,
      params.consentPathFragment || DEFAULT_OAUTH_CONSENT_URL_FRAGMENT,
      oauthTimeoutMs,
      logger,
    );
    await saveScreenshot(oauthPage, artifactsDir, `12-oauth-phone-password-${nextStepIndex}`);
    return nextStepIndex;
  }

  params.runtimeBudget.passwordOtpSwitchAttempts += 1;

  if (params.runtimeBudget.passwordOtpSwitchAttempts > OAUTH_PASSWORD_OTP_SWITCH_MAX_ATTEMPTS) {
    await recordPageSnapshot(oauthPage, {
      label: "oauth-password-otp-switch-exhausted",
      level: "error",
      emoji: "🔁",
      message: "OAuth 密码页切换验证码登录次数耗尽",
      bodyMaxLength: 1600,
      meta: {
        url: oauthPage.url(),
        attempts: params.runtimeBudget.passwordOtpSwitchAttempts - 1,
        maxAttempts: OAUTH_PASSWORD_OTP_SWITCH_MAX_ATTEMPTS,
      },
    }).catch(() => undefined);
    await saveScreenshot(oauthPage, artifactsDir, `12-oauth-otp-switch-exhausted-${nextStepIndex}`).catch(() => {});
    throw new Error(`OAuth 密码页无法切换到验证码登录，已重试 ${OAUTH_PASSWORD_OTP_SWITCH_MAX_ATTEMPTS} 次`);
  }

  logger?.info("OAuth 密码页已进入，直接切换一次性验证码登录", {
    url: oauthPage.url(),
    attempt: params.runtimeBudget.passwordOtpSwitchAttempts,
    maxAttempts: OAUTH_PASSWORD_OTP_SWITCH_MAX_ATTEMPTS,
  });
  await retryAction(oauthPage, oauthTimeoutMs, logger, "OAuth 切换验证码登录", async () => {
    const readiness = await waitForOAuthPasswordOtpSwitchReady(oauthPage, oauthTimeoutMs);
    if (readiness === "email_otp") {
      logger?.success("OAuth 已进入邮箱验证码页", {
        url: oauthPage.url(),
        source: "already-on-email-otp",
      });
      return;
    }
    await switchToEmailOtpLogin(oauthPage, oauthTimeoutMs, logger);
    logger?.success("OAuth 已进入邮箱验证码页", {
      url: oauthPage.url(),
      source: "switch-click",
    });
  });
  await saveScreenshot(oauthPage, artifactsDir, `12-oauth-otp-switch-${nextStepIndex}`);
  return nextStepIndex;
}

async function waitForOAuthPasswordSubmissionTransition(
  page: AutomationPage,
  consentPathFragment: string,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, OAUTH_PASSWORD_SUBMISSION_WAIT_MS);
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    await assertOAuthSessionValid(page);
    const currentUrl = String(page.url?.() || "").trim();
    if (currentUrl.includes("/create-account/password")) {
      throw new Error(`OAuth 手机号登录被导向创建账号密码页: ${currentUrl}`);
    }

    const pageText = await readOAuthPageText(page);
    if (isOAuthEmailBindingPage(currentUrl, pageText)) {
      return;
    }

    const passwordVisible = await hasVisibleSelector(page, OAUTH_PASSWORD_SELECTORS, probeTimeoutMs);
    if (
      containsCallbackResult(currentUrl)
      || currentUrl.includes(consentPathFragment)
      || currentUrl.includes("/about-you")
      || currentUrl.includes("/add-phone")
      || currentUrl.includes("/oauth/authorize")
      || currentUrl.includes("/api/accounts/authorize")
      || (!currentUrl.includes("/log-in/password") && !passwordVisible)
    ) {
      return;
    }

    if (OAUTH_PASSWORD_LOGIN_ERROR_PATTERNS.some(pattern => pageText.includes(pattern))) {
      throw new Error(`OAuth 手机号密码登录失败: ${summarizeDiagnosticText(pageText)}`);
    }

    if (await waitForOAuthTransientChallenge(page, deadline, logger, "OAuth 手机号密码登录")) {
      continue;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error(`OAuth 手机号密码提交后页面未推进: ${page.url()}`);
}

function configureOAuthPage(page: AutomationPage, timeoutMs: number): void {
  page.setDefaultTimeout(timeoutMs);
  page.setDefaultNavigationTimeout(timeoutMs);
}

function resolveOAuthConfig(oauth: AutomationConfig["oauth"]): AutomationConfig["oauth"] {
  return {
    issuer: String(oauth.issuer || DEFAULT_OAUTH_ISSUER).trim(),
    clientId: String(oauth.clientId || DEFAULT_OAUTH_CLIENT_ID).trim(),
    redirectUri: String(oauth.redirectUri || DEFAULT_OAUTH_REDIRECT_URI).trim(),
    scope: String(oauth.scope || DEFAULT_OAUTH_SCOPE).trim(),
    consentPathFragment: String(oauth.consentPathFragment || DEFAULT_OAUTH_CONSENT_URL_FRAGMENT).trim(),
  };
}

function summarizeDiagnosticText(value: string, maxLength = 160): string {
  const normalized = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) {
    return "";
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function captureAuthorizeObservation(
  state: OAuthAuthorizeObservation,
  response: AutomationResponse,
  oauth: AutomationConfig["oauth"],
): void {
  try {
    const url = String(response?.url?.() || "").trim();
    if (!isOAuthAuthorizeUrl(url, oauth)) {
      return;
    }
    state.url = url;
    state.status = Number(response?.status?.() || 0);
  } catch (error) {
    // Ignore response parsing failures.
  }
}

function isOAuthAuthorizeUrl(candidate: string, oauth: AutomationConfig["oauth"]): boolean {
  if (isCodexDesktopAuthUrl(candidate)) {
    return true;
  }

  const url = String(candidate || "").trim().toLowerCase();
  const issuer = String(oauth.issuer || "").trim().toLowerCase();
  if (!url || !issuer || !url.startsWith(issuer)) {
    return false;
  }
  return isOAuthAuthorizePath(url);
}

function isCodexDesktopAuthUrl(candidate: string): boolean {
  try {
    const url = new URL(String(candidate || "").trim());
    return url.origin === CODEX_DESKTOP_AUTH_ORIGIN && url.pathname === CODEX_DESKTOP_AUTH_PATH;
  } catch {
    return false;
  }
}

function isOAuthAuthorizePath(candidate: string): boolean {
  const url = String(candidate || "").trim().toLowerCase();
  return url.includes("/oauth/authorize") || url.includes("/api/accounts/authorize");
}

export function generateOAuthStart(oauth: AutomationConfig["oauth"]): { authUrl: string; state: string; codeVerifier: string } {
  const state = crypto.randomBytes(32).toString("base64url");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const stableId = deriveCodexDesktopSurfaceStableId(crypto.randomUUID());
  const authorizeParams = new URLSearchParams();
  authorizeParams.append("response_type", "code");
  authorizeParams.append("client_id", oauth.clientId);
  authorizeParams.append("redirect_uri", oauth.redirectUri);
  authorizeParams.append("scope", oauth.scope);
  authorizeParams.append("code_challenge", codeChallenge);
  authorizeParams.append("code_challenge_method", "S256");
  authorizeParams.append("id_token_add_organizations", "true");
  authorizeParams.append("codex_cli_simplified_flow", "true");
  authorizeParams.append("state", state);
  authorizeParams.append("originator", CODEX_DESKTOP_ORIGINATOR);
  authorizeParams.append("codex_app_version", CODEX_DESKTOP_VERSION);
  authorizeParams.append("source_surface_stable_id", stableId);
  authorizeParams.append("codex_origin_stable_id", stableId);
  authorizeParams.append(CODEX_DESKTOP_STREAMLINED_LOGIN_QUERY, "true");
  const authorizeUrl = `${oauth.issuer}/oauth/authorize?${authorizeParams.toString()}`;
  const desktopParams = new URLSearchParams();
  desktopParams.append("authorize_url", authorizeUrl);
  desktopParams.append(CODEX_DESKTOP_STREAMLINED_LOGIN_QUERY, "true");
  desktopParams.append("no_universal_links", "1");

  registerOAuthPkceSession({
    state,
    codeVerifier,
    oauth,
  });

  return {
    authUrl: `${CODEX_DESKTOP_AUTH_ENDPOINT}?${desktopParams.toString()}`,
    state,
    codeVerifier,
  };
}

function deriveCodexDesktopSurfaceStableId(installationId: string): string {
  const installationBytes = Buffer.from(String(installationId || "").replace(/-/g, ""), "hex");
  if (installationBytes.length !== 16) {
    throw new Error("Codex Desktop installation ID must be a UUID");
  }

  const bytes = crypto
    .createHash("sha256")
    .update(CODEX_DESKTOP_SURFACE_STABLE_ID_DOMAIN)
    .update(installationBytes)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function detectOAuthPageState(
  page: AutomationPage,
  oauth: AutomationConfig["oauth"],
  authorizeObservation?: OAuthAuthorizeObservation,
): Promise<OAuthPageState> {
  const url = page.url();
  const pageText = await readOAuthPageText(page);
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);
  const hasEmailOtp = await isOAuthEmailOtpPage(page, probeTimeoutMs);
  const hasEmailInput = await hasVisibleSelector(page, OAUTH_EMAIL_SELECTORS, probeTimeoutMs);
  const hasPasswordInput = await hasVisibleSelector(page, OAUTH_PASSWORD_SELECTORS, probeTimeoutMs);
  const hasSubmitControl = await hasVisibleSelector(page, SUBMIT_SELECTORS, probeTimeoutMs);
  const cloudflareActive = await isCloudflareChallengePage(page);
  const cloudflareUrl = isCloudflareChallengeUrl(url);

  if (containsCallbackResult(url)) {
    return "callback";
  }

  if (isOAuthSessionInvalidUrl(url) || isOAuthSessionInvalidText(pageText)) {
    return "session_invalid";
  }

  if (isOAuthEmailAlreadyInUseText(pageText)) {
    return "email_already_in_use";
  }

  if (
    cloudflareActive
    || (cloudflareUrl && !hasEmailOtp && !hasEmailInput && !hasPasswordInput && !hasSubmitControl)
  ) {
    return "cloudflare";
  }

  if (url.includes("/add-phone")) {
    return "add_phone";
  }

  if (url.includes("/phone-verification")) {
    return "phone_verification";
  }

  if (url.includes("/about-you")) {
    return "about_you";
  }

  if (url.includes(oauth.consentPathFragment)) {
    return "consent";
  }

  if (
    isOAuthAccountDeactivatedText(pageText)
  ) {
    return "account_deactivated";
  }

  if (
    pageText.includes("unsupported_country_region_territory")
    || pageText.includes("country, region, or territory not supported")
  ) {
    return "unsupported_country";
  }

  if (hasEmailOtp) {
    return "email_otp";
  }

  if (isOAuthEmailBindingPage(url, pageText)) {
    return "email_binding";
  }

  if (isOAuthAuthorizeUrl(url, oauth)) {
    if (
      Number(authorizeObservation?.status || 0) >= 400
      || pageText.includes("403")
      || pageText.includes("forbidden")
      || pageText.includes("access denied")
      || pageText.includes("operation timed out")
    ) {
      return "authorize_blocked";
    }
  }

  if (isOAuthAuthorizeUrl(url, oauth)) {
    return "authorize";
  }

  if (url.includes("/log-in/password")) {
    return "password";
  }

  if (hasEmailInput) {
    return "email";
  }

  if (hasPasswordInput) {
    return "password";
  }

  if (url.includes("/log-in") || url.includes("/log-in-or-create-account")) {
    return "email";
  }

  if (hasSubmitControl) {
    if (pageText.includes("codex") || pageText.includes("继续") || pageText.includes("continue")) {
      return "consent";
    }
  }

  return "unknown";
}

export async function waitForOAuthOtpSubmissionTransition(
  page: AutomationPage,
  consentPathFragment: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, 20000);
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    await assertOAuthSessionValid(page);
    if (isOAuthAccountDeactivatedText(await readOAuthPageText(page))) {
      throw new Error("OpenAI 账号已被停用（account_deactivated）");
    }
    const currentUrl = String(page.url?.() || "").trim();

    if (
      containsCallbackResult(currentUrl)
      || currentUrl.includes(consentPathFragment)
      || currentUrl.includes("/about-you")
      || currentUrl.includes("/add-phone")
      || (!currentUrl.includes("/email-verification") && !currentUrl.includes("/email-otp"))
    ) {
      return;
    }

    if (!(await isOAuthEmailOtpPage(page, probeTimeoutMs))) {
      return;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error(`OAuth 邮箱验证码提交未推进: ${String(page.url?.() || "").trim()}`);
}

export async function waitForOAuthPhoneCodeReady(page: AutomationPage, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, OAUTH_SMS_CODE_WAIT_TIMEOUT_MS);
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = String(page.url?.() || "").trim();
    if (!currentUrl.includes("/add-phone")) {
      return;
    }

    if (await hasVisibleSelector(page, OAUTH_PHONE_CODE_SELECTORS, probeTimeoutMs)) {
      return;
    }

    const phoneNumberUnavailable = await readOAuthPhoneNumberUnavailableError(page);
    if (phoneNumberUnavailable) {
      throw new Error(`OAuth 手机号不可继续使用: ${phoneNumberUnavailable}`);
    }

    await ensureOAuthSmsDeliveryChannel(page, probeTimeoutMs, undefined, {
      stage: "after-phone-submit",
      requireSmsWhenNonSmsVisible: true,
      clickSmsOption: false,
    });

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  const phoneNumberUnavailable = await readOAuthPhoneNumberUnavailableError(page);
  if (phoneNumberUnavailable) {
    throw new Error(`OAuth 手机号不可继续使用: ${phoneNumberUnavailable}`);
  }

  await ensureOAuthSmsDeliveryChannel(page, probeTimeoutMs, undefined, {
    stage: "after-phone-submit",
    requireSmsWhenNonSmsVisible: true,
    clickSmsOption: false,
  });

  throw new Error(`手机号验证码输入框未出现: ${page.url()}`);
}

async function waitForOAuthPhoneOtpSubmissionTransition(
  page: AutomationPage,
  consentPathFragment: string,
  timeoutMs: number,
): Promise<"advanced" | "invalid" | "phone_unavailable" | "stalled"> {
  const deadline = Date.now() + Math.min(timeoutMs, OAUTH_PHONE_CODE_SUBMISSION_TRANSITION_TIMEOUT_MS);
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = String(page.url?.() || "").trim();

    if (
      containsCallbackResult(currentUrl)
      || currentUrl.includes(consentPathFragment)
      || currentUrl.includes("/about-you")
      || (!currentUrl.includes("/add-phone") && !currentUrl.includes("/phone-verification"))
    ) {
      return "advanced";
    }

    if (await readOAuthPhoneNumberUnavailableError(page)) {
      return "phone_unavailable";
    }

    if (!(await hasVisibleSelector(page, OAUTH_PHONE_CODE_SELECTORS, probeTimeoutMs))) {
      return "advanced";
    }

    if (await hasOAuthPhoneCodeInvalidError(page)) {
      return "invalid";
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  if (await readOAuthPhoneNumberUnavailableError(page)) {
    return "phone_unavailable";
  }
  return await hasOAuthPhoneCodeInvalidError(page) ? "invalid" : "stalled";
}

async function hasOAuthPhoneCodeInvalidError(page: AutomationPage): Promise<boolean> {
  return page.evaluate((patterns: string[]) => {
    const normalize = (value: string) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
    const bodyText = normalize(document.body?.innerText || "");
    const invalidInput = document.querySelector("input[name='code'][aria-invalid='true'], input[autocomplete='one-time-code'][aria-invalid='true']");
    return Boolean(invalidInput) || patterns.some(pattern => bodyText.includes(normalize(pattern)));
  }, OAUTH_PHONE_CODE_INVALID_PATTERNS).catch(() => false);
}

async function readOAuthPhoneNumberUnavailableError(page: AutomationPage): Promise<string> {
  const text = await page.evaluate((patterns: string[]) => {
    const normalize = (value: string) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
    const bodyText = normalize(document.body?.innerText || "");
    const matched = patterns.some(pattern => bodyText.includes(normalize(pattern)));
    return matched ? String(document.body?.innerText || "").replace(/\s+/g, " ").trim() : "";
  }, OAUTH_PHONE_UNAVAILABLE_ERROR_CODES).catch(() => "");
  const normalizedText = String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalizedText) {
    return "";
  }
  const matched = OAUTH_PHONE_UNAVAILABLE_ERROR_CODES.some(pattern => normalizedText.includes(
    String(pattern || "").toLowerCase().replace(/\s+/g, " ").trim(),
  ));
  return matched ? String(text || "").replace(/\s+/g, " ").trim() : "";
}

async function collectOAuthPhoneInputEvidence(page: AutomationPage): Promise<Record<string, unknown>> {
  return page.evaluate(({ phoneSelectors, codeSelectors }: { phoneSelectors: string[]; codeSelectors: string[] }) => {
    const readControl = (element: Element | null) => {
      if (!element) {
        return null;
      }
      const input = element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      return {
        tag: element.tagName.toLowerCase(),
        name: element.getAttribute("name") || "",
        type: element.getAttribute("type") || "",
        value: "value" in input ? String(input.value || "") : String(element.textContent || ""),
        ariaInvalid: element.getAttribute("aria-invalid") || "",
        placeholder: element.getAttribute("placeholder") || "",
      };
    };

    const visibleText = String(document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 1200);
    return {
      url: window.location.href,
      title: document.title,
      phoneControls: phoneSelectors.map(selector => ({
        selector,
        control: readControl(document.querySelector(selector)),
      })),
      codeControls: codeSelectors.map(selector => ({
        selector,
        control: readControl(document.querySelector(selector)),
      })),
      visibleText,
    };
  }, {
    phoneSelectors: OAUTH_PHONE_SELECTORS,
    codeSelectors: OAUTH_PHONE_CODE_SELECTORS,
  }).catch(() => ({}));
}

export class OAuthPhoneMaxUsageExceededError extends Error {
  readonly code = OAUTH_PHONE_MAX_USAGE_EXCEEDED_CODE;
  readonly activationId: string;
  readonly phoneNumber: string;
  readonly round: number;

  constructor(message: string, options: { activationId: string; phoneNumber: string; round: number }) {
    super(message);
    this.name = "OAuthPhoneMaxUsageExceededError";
    this.activationId = options.activationId;
    this.phoneNumber = options.phoneNumber;
    this.round = options.round;
  }
}

export class OAuthPhoneNumberInUseAfterBindingError extends Error {
  readonly code = "phone_number_in_use_after_binding";
  readonly activationId: string;
  readonly phoneNumber: string;
  readonly successfulTokenBindings: number;

  constructor(message: string, options: { activationId: string; phoneNumber: string; successfulTokenBindings: number }) {
    super(message);
    this.name = "OAuthPhoneNumberInUseAfterBindingError";
    this.activationId = options.activationId;
    this.phoneNumber = options.phoneNumber;
    this.successfulTokenBindings = options.successfulTokenBindings;
  }
}

class OAuthNonSmsDeliveryChannelError extends Error {
  readonly code = "non_sms_delivery_channel";
  readonly details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown>) {
    super(message);
    this.name = "OAuthNonSmsDeliveryChannelError";
    this.details = details;
  }
}

type OAuthSmsDeliveryChannelCheck = {
  action: "" | "already-selected" | "clicked";
  hasSmsText: boolean;
  hasNonSmsText: boolean;
  hasActiveNonSmsChannel: boolean;
  visibleChannelTexts: string[];
  pageText: string;
};

export function isOAuthPhoneMaxUsageExceededError(error: unknown): boolean {
  if (error instanceof OAuthPhoneMaxUsageExceededError) {
    return true;
  }
  const message = errorMessage(error).toLowerCase();
  return OAUTH_PHONE_MAX_USAGE_EXCEEDED_PATTERNS.some(pattern => message.includes(pattern.toLowerCase()));
}

export function isOAuthPhoneNumberInUseAfterBindingError(error: unknown): boolean {
  return error instanceof OAuthPhoneNumberInUseAfterBindingError;
}

function isOAuthPhoneNumberInUseError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return OAUTH_PHONE_NUMBER_IN_USE_PATTERNS.some(pattern => message.includes(pattern.toLowerCase()));
}

function isOAuthPhoneInvalidError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return OAUTH_PHONE_INVALID_ERROR_PATTERNS.some(pattern => message.includes(pattern.toLowerCase()));
}

function isOAuthPhoneSendUnavailableError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return OAUTH_PHONE_SEND_UNAVAILABLE_ERROR_PATTERNS.some(pattern => message.includes(pattern.toLowerCase()));
}

function isOAuthPhoneRateLimitedError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return OAUTH_PHONE_RATE_LIMIT_ERROR_PATTERNS.some(pattern => message.includes(pattern.toLowerCase()));
}

function isOAuthNonSmsDeliveryChannelError(error: unknown): error is OAuthNonSmsDeliveryChannelError {
  return error instanceof OAuthNonSmsDeliveryChannelError;
}

function normalizeOAuthSmsDeliveryChannelCheck(value: unknown): OAuthSmsDeliveryChannelCheck {
  if (!value || typeof value !== "object") {
    return {
      action: "",
      hasSmsText: false,
      hasNonSmsText: false,
      hasActiveNonSmsChannel: false,
      visibleChannelTexts: [],
      pageText: String(value || ""),
    };
  }

  const record = value as Record<string, unknown>;
  const rawAction = String(record.action || "");
  const action: OAuthSmsDeliveryChannelCheck["action"] = rawAction === "already-selected" || rawAction === "clicked"
    ? rawAction
    : "";
  return {
    action,
    hasSmsText: Boolean(record.hasSmsText),
    hasNonSmsText: Boolean(record.hasNonSmsText),
    hasActiveNonSmsChannel: Boolean(record.hasActiveNonSmsChannel),
    visibleChannelTexts: Array.isArray(record.visibleChannelTexts)
      ? record.visibleChannelTexts.map(item => String(item || "")).filter(Boolean)
      : [],
    pageText: String(record.pageText || ""),
  };
}

function getOAuthPhoneReplacementReason(error: unknown): string {
  if (isOAuthPhoneMaxUsageExceededError(error)) {
    return "phone_max_usage_exceeded";
  }
  if (isOAuthPhoneInvalidError(error)) {
    return "phone_number_invalid";
  }
  if (isOAuthPhoneSendUnavailableError(error)) {
    return "phone_code_send_unavailable";
  }
  if (isOAuthPhoneRateLimitedError(error)) {
    return "phone_verification_rate_limited";
  }
  return "phone_number_unavailable";
}

function isOAuthPhoneCodeInputMissingError(error: unknown): boolean {
  return errorMessage(error).includes("手机号验证码输入框未出现");
}

function hasRemainingOAuthPhoneAttempts(phoneAttempt: number): boolean {
  return phoneAttempt < OAUTH_MAX_PHONE_NUMBER_ATTEMPTS;
}

function formatRejectedPhoneReplacementMessage(reason: string, canReplacePhone: boolean): string {
  if (reason === "phone_number_invalid") {
    return canReplacePhone
      ? "OAuth 判定手机号无效，取消当前号码并更换新号"
      : "OAuth 判定手机号无效，已到最大换号次数";
  }
  if (reason === "phone_code_send_unavailable") {
    return canReplacePhone
      ? "OAuth 判定手机号无法发送验证码，取消当前号码并更换新号"
      : "OAuth 判定手机号无法发送验证码，已到最大换号次数";
  }
  if (reason === "phone_verification_rate_limited") {
    return canReplacePhone
      ? "OAuth 判定手机号触发手机验证频率限制，取消当前号码并更换新号"
      : "OAuth 判定手机号触发手机验证频率限制，已到最大换号次数";
  }
  if (reason === "phone_code_input_missing") {
    return canReplacePhone
      ? "OAuth 手机号提交后验证码输入框未出现，取消当前号码并更换新号"
      : "OAuth 手机号提交后验证码输入框未出现，已到最大换号次数";
  }
  return canReplacePhone
    ? "OAuth 判定手机号已被使用，取消当前号码并更换新号"
    : "OAuth 判定手机号已被使用，已到最大换号次数";
}

async function reloadOAuthAddPhonePage(page: AutomationPage, timeoutMs: number, logger: RunLogger): Promise<void> {
  await page.goto("https://auth.openai.com/add-phone", {
    waitUntil: "domcontentloaded",
    timeout: timeoutMs,
  }).catch(async () => {
    await safeReload(page, timeoutMs, logger);
  });
  await waitForPageSettled(page, timeoutMs, {
    postIdleDelayMs: resolveFlowDelayMs(page),
  }).catch(() => undefined);
}

type OAuthEmailSubmissionState =
  | "email"
  | "email_binding"
  | "password"
  | "email_otp"
  | "consent"
  | "callback"
  | "about_you"
  | "add_phone"
  | "unknown";

export async function waitForOAuthEmailSubmissionTransition(
  page: AutomationPage,
  consentPathFragment: string,
  timeoutMs: number,
  logger?: RunLogger,
  options: { initialState?: "email" | "email_binding" } = {},
): Promise<OAuthEmailSubmissionState> {
  const deadline = Date.now() + Math.min(timeoutMs, OAUTH_EMAIL_SUBMISSION_TRANSITION_WAIT_MS);
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    await assertOAuthSessionValid(page);
    const currentUrl = String(page.url?.() || "").trim();

    if (containsCallbackResult(currentUrl)) {
      return "callback";
    }
    if (currentUrl.includes(consentPathFragment)) {
      return "consent";
    }
    if (currentUrl.includes("/about-you")) {
      return "about_you";
    }
    if (currentUrl.includes("/add-phone")) {
      return "add_phone";
    }
    const pageText = await readOAuthPageText(page);
    if (options.initialState !== "email_binding" && isOAuthEmailBindingPage(currentUrl, pageText)) {
      return "email_binding";
    }
    if (currentUrl.includes("/log-in/password")) {
      return "password";
    }
    if (currentUrl.includes("/email-verification") || currentUrl.includes("/email-otp")) {
      return "email_otp";
    }
    if (await hasVisibleSelector(page, OAUTH_PASSWORD_SELECTORS, probeTimeoutMs)) {
      return "password";
    }
    if (await isOAuthEmailOtpPage(page, probeTimeoutMs)) {
      return "email_otp";
    }

    if (await waitForOAuthTransientChallenge(page, deadline, logger, "OAuth 邮箱提交")) {
      continue;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  return "unknown";
}

export async function waitForOAuthPasswordOtpSwitchReady(
  page: AutomationPage,
  timeoutMs: number,
): Promise<"switch_ready" | "email_otp"> {
  const deadline = Date.now() + Math.min(timeoutMs, 10000);
  let stablePasses = 0;
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);

  await waitForPageSettled(page, timeoutMs, {
    timeoutMs: 1200,
    postIdleDelayMs: Math.max(60, resolveFlowDelayMs(page)),
  });

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    await assertOAuthSessionValid(page);

    if (await isOAuthEmailOtpPage(page, probeTimeoutMs)) {
      return "email_otp";
    }

    const passwordVisible = page.url().includes("/log-in/password")
      || await hasVisibleSelector(page, OAUTH_PASSWORD_SELECTORS, probeTimeoutMs);
    const switchReady = await hasReadyEmailOtpSwitch(page);

    if (passwordVisible && switchReady) {
      stablePasses += 1;
      if (stablePasses >= OAUTH_PASSWORD_SWITCH_STABLE_PASSES) {
        return "switch_ready";
      }
    } else {
      stablePasses = 0;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error("OAuth 验证码登录入口未稳定出现");
}

async function readOAuthPageText(page: AutomationPage): Promise<string> {
  if (typeof page.evaluate !== "function") {
    return "";
  }
  const value = await page
    .evaluate(() => String(document.body?.innerText || ""))
    .catch(() => "");
  return String(value || "").toLowerCase();
}

function isOAuthAccountDeactivatedText(pageText: string): boolean {
  return pageText.includes("account_deactivated")
    || pageText.includes("该账户已被删除或停用")
    || pageText.includes("账户已被删除或停用")
    || pageText.includes("account has been deleted or deactivated");
}

function isOAuthEmailAlreadyInUseText(pageText: string): boolean {
  return pageText.includes(OPENAI_EMAIL_ALREADY_IN_USE_CODE);
}

function isOAuthSessionInvalidUrl(url: string): boolean {
  return String(url || "").toLowerCase().includes("invalid_state");
}

function isOAuthSessionInvalidText(pageText: string): boolean {
  const text = String(pageText || "").toLowerCase();
  return text.includes("invalid_state")
    || text.includes("会话已失效")
    || text.includes("登录会话已失效")
    || text.includes("login session has expired")
    || text.includes("session has expired");
}

function createOAuthSessionInvalidError(): Error {
  return new Error("OAuth 登录会话已失效: invalid_state");
}

function isOAuthSessionInvalidError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes("invalid_state")
    || message.includes("会话已失效")
    || message.includes("login session has expired")
    || message.includes("session has expired");
}

async function assertOAuthSessionValid(page: AutomationPage): Promise<void> {
  if (isOAuthSessionInvalidUrl(page.url()) || isOAuthSessionInvalidText(await readOAuthPageText(page))) {
    throw createOAuthSessionInvalidError();
  }
}

async function ensureOAuthPhoneLoginInput(
  page: AutomationPage,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  const waitMs = Math.min(timeoutMs, OAUTH_EMAIL_SUBMISSION_TRANSITION_WAIT_MS);
  const deadline = Date.now() + waitMs;
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);
  let phoneLoginOptionClicked = false;
  let lastPhoneLoginOptionClickAt = 0;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    await assertOAuthSessionValid(page);
    if (await hasVisibleSelector(page, OAUTH_PHONE_SELECTORS, probeTimeoutMs)) {
      return;
    }
    if (await waitForOAuthTransientChallenge(page, deadline, logger, "OAuth 手机号登录入口")) {
      continue;
    }

    const now = Date.now();
    if (
      !phoneLoginOptionClicked
      || now - lastPhoneLoginOptionClickAt >= OAUTH_PHONE_LOGIN_OPTION_RECLICK_MS
    ) {
      const clicked = await clickOAuthPhoneLoginOption(page, logger);
      if (clicked) {
        phoneLoginOptionClicked = true;
        lastPhoneLoginOptionClickAt = Date.now();
      }
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error(phoneLoginOptionClicked
    ? "OAuth 点击使用电话号码继续后未出现手机号输入框"
    : `OAuth 登录页未在 ${waitMs}ms 内找到使用电话号码继续入口`);
}

async function clickOAuthPhoneLoginOption(page: AutomationPage, logger?: RunLogger): Promise<boolean> {
  const target = await page.evaluate((patterns: string[]): OAuthPhoneLoginTarget | null => {
    const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const normalizedPatterns = patterns.map(normalize).filter(Boolean);
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button']"));
    for (const element of candidates) {
      const htmlElement = element as HTMLElement;
      const style = window.getComputedStyle(htmlElement);
      const rect = htmlElement.getBoundingClientRect();
      const disabled = Boolean((element as HTMLButtonElement).disabled)
        || normalize(element.getAttribute("aria-disabled")) === "true";
      const text = normalize([
        element.textContent,
        element.getAttribute("aria-label"),
        element.getAttribute("title"),
      ].filter(Boolean).join(" "));
      if (
        disabled
        || style.display === "none"
        || style.visibility === "hidden"
        || rect.width <= 0
        || rect.height <= 0
        || !normalizedPatterns.some(pattern => text.includes(pattern))
      ) {
        continue;
      }
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        text,
      };
    }
    return null;
  }, OAUTH_PHONE_LOGIN_TEXTS).catch(() => null);

  if (!target) {
    return false;
  }

  if (typeof page.mouse?.click === "function") {
    await page.mouse.click(target.x, target.y, {
      delay: Math.max(20, Math.min(120, Math.round(resolveFlowDelayMs(page) / 2))),
    });
  } else {
    const clicked = await page.evaluate((patterns: string[]) => {
      const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
      const normalizedPatterns = patterns.map(normalize).filter(Boolean);
      const element = Array.from(document.querySelectorAll("button, a, [role='button']"))
        .find((candidate) => {
          const text = normalize([
            candidate.textContent,
            candidate.getAttribute("aria-label"),
            candidate.getAttribute("title"),
          ].filter(Boolean).join(" "));
          return normalizedPatterns.some(pattern => text.includes(pattern));
        }) as HTMLElement | undefined;
      element?.click();
      return Boolean(element);
    }, OAUTH_PHONE_LOGIN_TEXTS).catch(() => false);
    if (!clicked) {
      return false;
    }
  }

  logger?.action("OAuth 会话恢复：已选择使用电话号码继续", {
    text: target.text,
    url: page.url(),
  });
  await waitForPageSettled(page, 5000, {
    timeoutMs: 3000,
    postIdleDelayMs: resolveFlowDelayMs(page),
  }).catch(() => undefined);
  return true;
}

async function isOAuthEmailOtpPage(page: AutomationPage, probeTimeoutMs: number): Promise<boolean> {
  const currentUrl = String(page.url?.() || "").trim();
  if (currentUrl.includes("/email-verification") || currentUrl.includes("/email-otp")) {
    return true;
  }
  if (await hasVisibleSelector(page, OAUTH_CODE_SELECTORS, probeTimeoutMs)) {
    return true;
  }

  const pageText = await readOAuthPageText(page);
  return (
    (pageText.includes("检查您的收件箱") || pageText.includes("check your inbox"))
    && (pageText.includes("验证码") || pageText.includes("code"))
  );
}

function isOAuthEmailBindingPage(url: string, pageText: string): boolean {
  const normalizedUrl = String(url || "").trim().toLowerCase();
  if (OAUTH_EMAIL_BINDING_URL_MARKERS.some(marker => normalizedUrl.includes(marker))) {
    return true;
  }

  const normalizedText = String(pageText || "").replace(/\s+/g, " ").trim().toLowerCase();
  return OAUTH_EMAIL_BINDING_TEXT_MARKERS.some(marker => normalizedText.includes(marker));
}

async function hasReadyEmailOtpSwitch(page: AutomationPage): Promise<boolean> {
  return Boolean(await page.evaluate((patterns: string[]) => {
    const candidates = Array.from(document.querySelectorAll("button, a"));
    return candidates.some((node) => {
      const element = node as HTMLElement;
      const text = String(element.textContent || element.getAttribute("aria-label") || "").toLowerCase();
      if (!text || !patterns.some((pattern) => text.includes(pattern.toLowerCase()))) {
        return false;
      }
      const ariaDisabled = String(element.getAttribute("aria-disabled") || "").toLowerCase();
      const disabled = "disabled" in element && Boolean((element as HTMLButtonElement).disabled);
      const style = window.getComputedStyle(element);
      return !disabled
        && ariaDisabled !== "true"
        && style.visibility !== "hidden"
        && style.display !== "none"
        && element.getBoundingClientRect().width > 0
        && element.getBoundingClientRect().height > 0;
    });
  }, OAUTH_OTP_LOGIN_TEXTS).catch(() => false));
}

async function switchToEmailOtpLogin(
  page: AutomationPage,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  const switched = await page.evaluate((patterns: string[]) => {
    const candidates = Array.from(document.querySelectorAll("button, a"));
    for (const element of candidates) {
      const text = String((element.textContent || element.getAttribute("aria-label") || "")).toLowerCase();
      if (!text) {
        continue;
      }
      if (patterns.some((pattern) => text.includes(pattern.toLowerCase()))) {
        (element as HTMLElement).click();
        return true;
      }
    }
    return false;
  }, OAUTH_OTP_LOGIN_TEXTS).catch(() => false);

  if (!switched) {
    throw new Error("OAuth 无法切到一次性验证码登录");
  }
  logger?.action("OAuth 已点击一次性验证码登录", {
    url: page.url(),
  });

  const deadline = Date.now() + Math.min(timeoutMs, OAUTH_OTP_SWITCH_TRANSITION_WAIT_MS);
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    await assertOAuthSessionValid(page);
    if (await isOAuthEmailOtpPage(page, probeTimeoutMs)) {
      return;
    }
    if (await waitForOAuthTransientChallenge(page, deadline, logger, "OAuth 切换验证码登录")) {
      continue;
    }
    if (isOAuthAuthorizePath(page.url())) {
      await waitForPageSettled(page, Math.min(5000, Math.max(1000, deadline - Date.now())), {
        timeoutMs: 1500,
        postIdleDelayMs: resolveFlowDelayMs(page),
      }).catch(() => undefined);
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error("OAuth 切换一次性验证码登录后页面未进入验证码页");
}

async function waitForOAuthTransientChallenge(
  page: AutomationPage,
  deadline: number,
  logger: RunLogger | undefined,
  label: string,
): Promise<boolean> {
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    return false;
  }

  if (isCloudflareChallengeUrl(String(page.url?.() || ""))) {
    logger?.warn(`${label} 触发 Cloudflare 验证`, {
      url: String(page.url?.() || ""),
    });
    await waitForCloudflareClear(
      page,
      Math.min(OAUTH_CLOUDFLARE_WAIT_MS, Math.max(1000, remainingMs)),
      logger,
      label,
    ).catch(() => false);
    return true;
  }

  return waitForCloudflareClear(
    page,
    Math.min(OAUTH_CLOUDFLARE_WAIT_MS, Math.max(1000, remainingMs)),
    logger,
    label,
  ).catch(() => false);
}

async function fillAboutYouExtraFields(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
): Promise<AboutYouExtraFieldResult> {
  if (await hasVisibleSelector(page, AGE_SELECTORS, timeoutMs)) {
    await fillFirstVisibleSelector(page, AGE_SELECTORS, context.age, timeoutMs);
    await syncHiddenBirthdayInputIfPresent(page, context.birthdate);
    return { filled: true, submitted: false, kind: "age" };
  }

  if (await fillBirthdayDateSegments(page, context.birthdate, timeoutMs)) {
    return { filled: true, submitted: false, kind: "birthday-segments" };
  }

  const birthdateSelector = await findFirstVisibleSelector(page, BIRTHDATE_SELECTORS, timeoutMs);
  if (birthdateSelector) {
    await fillVisibleBirthdateSelector(page, birthdateSelector, context.birthdate, timeoutMs);
    return { filled: true, submitted: false, kind: "birthdate" };
  }

  if (await setHiddenBirthdayInput(page, context.birthdate)) {
    return { filled: true, submitted: false, kind: "hidden-birthday" };
  }

  return { filled: false, submitted: false };
}

async function ensureAboutYouBirthdateBeforeSubmit(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  const hasVisibleBirthdateControl = await hasVisibleAboutYouBirthdateControl(page, Math.min(timeoutMs, 3000));
  if (!hasVisibleBirthdateControl) {
    return;
  }

  const ensured = await ensureAboutYouBirthdate(page, context.birthdate, timeoutMs);
  if (!(await isStillOnAboutYou(page))) {
    return;
  }
  const state = await readAboutYouBirthdayState(page);
  const birthdayMatched = isAboutYouBirthdayStateMatched(state, context.birthdate);
  const visibleSegmentsMatched = areBirthdayDateSegmentsMatched(state.visibleSegments, context.birthdate);
  logger?.action("AboutYou 生日提交前校验", {
    targetBirthdate: context.birthdate,
    targetAge: context.age,
    ensured,
    birthdayMatched,
    visibleSegmentsMatched,
    ...state,
  });

  if (!ensured || !birthdayMatched) {
    throw new Error(`AboutYou 生日控件未写入目标值: target=${context.birthdate}, actual=${formatAboutYouBirthdayActual(state)}`);
  }
}

async function submitAboutYouForm(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  await ensureAboutYouFieldsBeforeSubmit(page, context, timeoutMs, logger);
  await acceptAboutYouRequiredCheckboxes(page, logger);
  await ensureAboutYouFieldsBeforeSubmit(page, context, timeoutMs, logger);
  await clickPrimaryActionNow(page, timeoutMs);
}

async function ensureAboutYouFieldsBeforeSubmit(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  await ensureAboutYouNameBeforeSubmit(page, context, timeoutMs, logger);
  await ensureAboutYouBirthdateBeforeSubmit(page, context, timeoutMs, logger);
}

async function ensureAboutYouNameBeforeSubmit(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  if (!(await isStillOnAboutYou(page))) {
    return;
  }

  const currentName = await readFirstInputValue(page, NAME_SELECTORS);
  if (currentName.trim() === context.name.trim()) {
    return;
  }

  logger?.warn("AboutYou 姓名提交前丢失，重新填写", {
    url: page.url(),
    currentName,
    targetName: context.name,
  });
  await fillFirstVisibleSelector(page, NAME_SELECTORS, context.name, timeoutMs);
}

async function hasVisibleAboutYouBirthdateControl(page: AutomationPage, timeoutMs: number): Promise<boolean> {
  if (await findFirstVisibleSelector(page, BIRTHDATE_SELECTORS, timeoutMs)) {
    return true;
  }
  return hasVisibleSelector(page, BIRTHDAY_DATE_FIELD_SEGMENT_SELECTORS, timeoutMs);
}

async function ensureAboutYouBirthdate(page: AutomationPage, birthdate: string, timeoutMs: number): Promise<boolean> {
  if (!(await isStillOnAboutYou(page))) {
    return true;
  }

  const state = await readAboutYouBirthdayState(page);
  if (isAboutYouBirthdayStateMatched(state, birthdate)) {
    return true;
  }

  if (await fillBirthdayDateSegments(page, birthdate, timeoutMs)) {
    return true;
  }

  if (!(await isStillOnAboutYou(page))) {
    return true;
  }

  if (await fillBirthdayDateField(page, birthdate, timeoutMs)) {
    return true;
  }

  if (!(await isStillOnAboutYou(page))) {
    return true;
  }

  if (!(await setHiddenBirthdayInput(page, birthdate))) {
    return false;
  }

  return waitForStableBirthdayDateFieldValue(page, birthdate, Math.min(timeoutMs, 3000));
}

async function fillBirthdayDateField(page: AutomationPage, birthdate: string, timeoutMs: number): Promise<boolean> {
  if (await fillBirthdayDateSegments(page, birthdate, timeoutMs)) {
    return true;
  }

  const visibleSelector = await findFirstVisibleSelector(page, BIRTHDATE_SELECTORS, Math.min(timeoutMs, 1500));
  if (visibleSelector) {
    if (await fillVisibleBirthdateWithFormats(page, visibleSelector, birthdate, timeoutMs)) {
      return true;
    }
  }

  if (await setHiddenBirthdayInput(page, birthdate)
    && await waitForStableBirthdayDateFieldValue(page, birthdate, Math.min(timeoutMs, 3000))) {
    return true;
  }

  return false;
}

async function waitForStableBirthdayDateFieldValue(page: AutomationPage, birthdate: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  const stableMs = Math.min(800, Math.max(0, timeoutMs - resolveFlowDelayMs(page) * 2), Math.max(200, resolveFlowDelayMs(page) * 3));
  let matchedSince = 0;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    if (isAboutYouBirthdayStateMatched(await readAboutYouBirthdayState(page), birthdate)) {
      matchedSince ||= Date.now();
      if (stableMs === 0 || Date.now() - matchedSince >= stableMs) {
        return true;
      }
    } else {
      matchedSince = 0;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  return false;
}

async function fillVisibleBirthdateWithFormats(
  page: AutomationPage,
  selector: string,
  birthdate: string,
  timeoutMs: number,
): Promise<boolean> {
  const targetValues = await resolveVisibleBirthdateInputValues(page, selector, birthdate);

  for (const targetValue of targetValues) {
    await fillFirstVisibleSelector(page, [selector], targetValue, timeoutMs);
    if (await waitForStableBirthdayDateFieldValue(page, birthdate, Math.min(timeoutMs, 3000))) {
      return true;
    }
  }

  return false;
}

async function resolveVisibleBirthdateInputValues(
  page: AutomationPage,
  selector: string,
  birthdate: string,
): Promise<string[]> {
  const primaryValue = await resolveVisibleBirthdateInputValue(page, selector, birthdate);
  const parts = parseBirthdateParts(birthdate);
  if (!parts) {
    return [primaryValue];
  }

  return Array.from(new Set([
    primaryValue,
    birthdate,
    `${parts.year}/${parts.month}/${parts.day}`,
    `${parts.year}${parts.month}${parts.day}`,
  ]));
}

async function syncHiddenBirthdayInputIfPresent(page: AutomationPage, birthdate: string): Promise<boolean> {
  const current = await readHiddenBirthdayInputValue(page);
  if (!current) {
    return false;
  }
  if (current === birthdate) {
    return true;
  }
  return setHiddenBirthdayInput(page, birthdate);
}

async function fillBirthdayDateSegments(page: AutomationPage, birthdate: string, timeoutMs: number): Promise<boolean> {
  const parts = parseBirthdateParts(birthdate);
  if (!parts) {
    return false;
  }

  if (await hasVisibleSelector(page, BIRTHDAY_DATE_FIELD_SEGMENT_SELECTORS, Math.min(timeoutMs, 3000))) {
    const segmentTimeoutMs = Math.min(timeoutMs, 10000);
    await fillBirthdayDateSegment(page, "year", parts.year, segmentTimeoutMs);
    await fillBirthdayDateSegment(page, "month", parts.month, segmentTimeoutMs);
    await fillBirthdayDateSegment(page, "day", parts.day, segmentTimeoutMs);

    const verified = await waitForStableBirthdayDateFieldValue(page, birthdate, timeoutMs);
    if (verified) {
      return true;
    }

    const hiddenWritten = await setHiddenBirthdayInput(page, birthdate);
    const currentSegments = await readBirthdayDateSegments(page);
    if (hiddenWritten
      && !hasBirthdayDateSegmentEvidence(currentSegments)
      && await waitForStableBirthdayDateFieldValue(page, birthdate, Math.min(timeoutMs, 3000))) {
      return true;
    }
  }

  return false;
}

async function fillBirthdayDateSegment(
  page: AutomationPage,
  segmentKey: BirthdayDateFieldSegmentKey,
  value: string,
  timeoutMs: number,
): Promise<void> {
  const selector = BIRTHDAY_DATE_FIELD_SEGMENT_BY_TYPE[segmentKey];
  if (await setDateSegmentValueWithDom(page, segmentKey, value)) {
    const domDeadline = Date.now() + Math.min(timeoutMs, 3000);
    while (Date.now() < domDeadline) {
      await assertPageNotStopped(page);
      if (isSingleDateSegmentMatched(await readDateSegmentValue(page, segmentKey), value)) {
        return;
      }
      await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
    }
  }

  const locator = page.locator(selector);
  await locator.click({ timeout: timeoutMs });
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace").catch(() => undefined);
  await page.keyboard.type(value);

  const deadline = Date.now() + Math.min(timeoutMs, 3000);
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    if (isSingleDateSegmentMatched(await readDateSegmentValue(page, segmentKey), value)) {
      return;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  await locator.fill(value, { timeout: timeoutMs });
  const fillDeadline = Date.now() + Math.min(timeoutMs, 3000);
  while (Date.now() < fillDeadline) {
    await assertPageNotStopped(page);
    if (isSingleDateSegmentMatched(await readDateSegmentValue(page, segmentKey), value)) {
      return;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  await setDateSegmentValueWithDom(page, segmentKey, value);
  const domDeadline = Date.now() + Math.min(timeoutMs, 3000);
  while (Date.now() < domDeadline) {
    await assertPageNotStopped(page);
    if (isSingleDateSegmentMatched(await readDateSegmentValue(page, segmentKey), value)) {
      return;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
}

async function setDateSegmentValueWithDom(
  page: AutomationPage,
  segmentKey: BirthdayDateFieldSegmentKey,
  value: string,
): Promise<boolean> {
  return Boolean(await page.evaluate(({ targetKey, targetValue, selectors }) => {
    const read = (element: Element | null) => String(
      (element as HTMLInputElement | null)?.value
      || (typeof element?.getAttribute === "function" ? element.getAttribute("aria-valuetext") : "")
      || (typeof element?.getAttribute === "function" ? element.getAttribute("aria-valuenow") : "")
      || element?.textContent
      || "",
    ).trim();
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const rect = typeof target.getBoundingClientRect === "function"
        ? target.getBoundingClientRect()
        : { width: 1, height: 1 };
      const style = typeof window !== "undefined" && typeof window.getComputedStyle === "function"
        ? window.getComputedStyle(target)
        : { display: "block", visibility: "visible" };
      return rect.width > 0
        && rect.height > 0
        && style.display !== "none"
        && style.visibility !== "hidden";
    };
    const findSegment = () => {
      const byDataType = document.querySelector(`[role='spinbutton'][data-type='${targetKey}']`);
      if (byDataType && isVisible(byDataType)) {
        return byDataType;
      }

      const visibleSegments = Array.from(typeof document.querySelectorAll === "function" ? document.querySelectorAll("[role='spinbutton']") : [])
        .filter(isVisible);
      const index = targetKey === "year" ? 0 : targetKey === "month" ? 1 : 2;
      if (visibleSegments[index]) {
        return visibleSegments[index];
      }

      const direct = document.querySelector(selectors[targetKey as keyof typeof selectors]);
      return direct && isVisible(direct) ? direct : null;
    };
    const element = findSegment() as (HTMLElement & { value?: string }) | null;
    if (!element) {
      return false;
    }

    if ("value" in element) {
      element.value = targetValue;
    } else {
      element.textContent = targetValue;
    }
    if (typeof element.setAttribute === "function") {
      element.setAttribute("data-value", targetValue);
      element.setAttribute("aria-valuetext", targetValue);
      element.setAttribute("aria-valuenow", targetValue);
    }
    const buildInputEvent = (type: string) => {
      if (typeof InputEvent === "function") {
        return new InputEvent(type, {
          bubbles: true,
          cancelable: type === "beforeinput",
          data: targetValue,
          inputType: "insertText",
        });
      }
      return new Event(type, { bubbles: true, cancelable: type === "beforeinput" });
    };
    if (typeof element.dispatchEvent === "function") {
      element.dispatchEvent(buildInputEvent("beforeinput"));
      element.dispatchEvent(buildInputEvent("input"));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      element.dispatchEvent(new Event("blur", { bubbles: true }));
    }
    return read(element).replace(/\D+/g, "") === targetValue.replace(/\D+/g, "");
  }, { targetKey: segmentKey, targetValue: value, selectors: BIRTHDAY_DATE_FIELD_SEGMENT_BY_TYPE }).catch(() => false));
}

async function fillVisibleBirthdateSelector(
  page: AutomationPage,
  selector: string,
  birthdate: string,
  timeoutMs: number,
): Promise<void> {
  await fillVisibleBirthdateWithFormats(page, selector, birthdate, timeoutMs);
}

async function resolveVisibleBirthdateInputValue(
  page: AutomationPage,
  selector: string,
  birthdate: string,
): Promise<string> {
  const parts = parseBirthdateParts(birthdate);
  if (!parts) {
    return birthdate;
  }

  const inputType = await page.$eval(selector, (element: HTMLElement & { type?: string }) => {
    return String(element.type || "").toLowerCase();
  }).catch(() => "");

  if (inputType === "date") {
    return birthdate;
  }

  return `${parts.year}/${parts.month}/${parts.day}`;
}

async function acceptAboutYouRequiredCheckboxes(page: AutomationPage, logger?: RunLogger): Promise<number> {
  if (!(await isStillOnAboutYou(page))) {
    return 0;
  }

  const checked = await page.evaluate((agreeAllPatterns: string[]) => {
    const normalize = (value: string) => String(value || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const rect = target.getBoundingClientRect();
      const style = window.getComputedStyle(target);
      return rect.width > 0
        && rect.height > 0
        && style.display !== "none"
        && style.visibility !== "hidden";
    };
    const clickCheckbox = (input: HTMLInputElement | null) => {
      if (!input || input.disabled || input.checked || !isVisible(input)) {
        return false;
      }
      input.click();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return input.checked;
    };

    const labels = Array.from(document.querySelectorAll("label"));
    for (const label of labels) {
      const text = normalize(label.textContent || "");
      if (!agreeAllPatterns.some((pattern) => text.includes(normalize(pattern)))) {
        continue;
      }
      const input = label.querySelector("input[type='checkbox']") as HTMLInputElement | null
        || (label.getAttribute("for")
          ? document.getElementById(label.getAttribute("for") || "") as HTMLInputElement | null
          : null);
      if (clickCheckbox(input)) {
        return 1;
      }
    }

    let checkedCount = 0;
    const checkboxes = Array.from(document.querySelectorAll("input[type='checkbox']")) as HTMLInputElement[];
    for (const input of checkboxes) {
      if (clickCheckbox(input)) {
        checkedCount += 1;
      }
    }
    return checkedCount;
  }, ABOUT_YOU_AGREE_ALL_PATTERNS).catch(() => 0);

  if (checked > 0) {
    logger?.action("AboutYou 已勾选必选复选框", {
      url: page.url(),
      checked,
    });
  }

  return checked;
}

async function waitForAboutYouCompletion(
  page: AutomationPage,
  createAccountState: { status: number; continueUrl: string; responsePageType: string; error: string },
  timeoutMs: number,
  logger: RunLogger,
): Promise<Record<string, unknown>> {
  let deadline = Date.now() + timeoutMs;
  let extendedForCreateAccount = false;
  let extendedForSubmitting = false;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = page.url();
    const pageType = inferPageTypeFromUrl(currentUrl);
    if (pageType && pageType !== "about_you") {
      return {
        success: true,
        skipped: true,
        reason: "about-you-already-completed",
        currentUrl,
        continueUrl: currentUrl,
        pageType,
      };
    }
    await assertAboutYouPageHealthy(page, logger);

    if (!extendedForCreateAccount && createAccountState.status === 200) {
      deadline = Math.max(deadline, Date.now() + 45000);
      extendedForCreateAccount = true;
    }

    if (!extendedForSubmitting && (await isAboutYouSubmitting(page))) {
      deadline = Math.max(deadline, Date.now() + 45000);
      extendedForSubmitting = true;
    }

    if (createAccountState.status === 200) {
      return {
        success: true,
        currentUrl,
        continueUrl: createAccountState.continueUrl || currentUrl,
        pageType: createAccountState.responsePageType || inferPageTypeFromUrl(currentUrl),
      };
    }

    if (isOpenAIUserAlreadyExistsError(createAccountState.error)) {
      logger?.warn("AboutYou 返回邮箱已存在，按已有账号继续 OAuth", {
        url: currentUrl,
        createStatus: createAccountState.status,
      });
      return {
        success: true,
        currentUrl,
        continueUrl: currentUrl,
        pageType: "existing_account",
        existingAccount: true,
      };
    }

    if (createAccountState.error) {
      throw new Error(createAccountState.error);
    }

    const pageText = await readPageInnerText(page, 1000);
    if (isOpenAIUserAlreadyExistsError(pageText)) {
      logger?.warn("AboutYou 页面提示邮箱已存在，按已有账号继续 OAuth", {
        url: currentUrl,
      });
      return {
        success: true,
        currentUrl,
        continueUrl: currentUrl,
        pageType: "existing_account",
        existingAccount: true,
      };
    }

    if (containsCallbackResult(currentUrl) || currentUrl.includes(DEFAULT_OAUTH_CONSENT_URL_FRAGMENT)) {
      return {
        success: true,
        currentUrl,
        continueUrl: currentUrl,
        pageType: inferPageTypeFromUrl(currentUrl),
      };
    }

    if (currentUrl.includes("/add-phone")) {
      return {
        success: true,
        currentUrl,
        continueUrl: currentUrl,
        pageType: "add_phone",
      };
    }

    if (!(await isStillOnAboutYou(page))) {
      return {
        success: true,
        currentUrl,
        continueUrl: currentUrl,
        pageType: inferPageTypeFromUrl(currentUrl),
      };
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  logger?.warn("AboutYou 提交后页面仍未跳转", {
    url: page.url(),
    createStatus: createAccountState.status,
    continueUrl: createAccountState.continueUrl,
  });

  throw new Error(
    createAccountState.error
      || `AboutYou 提交后未进入下一步页面: ${page.url()}`,
  );
}

function isOpenAIUserAlreadyExistsError(value: string): boolean {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return false;
  }
  if (
    normalized.includes(OPENAI_USER_ALREADY_EXISTS_CODE)
    || normalized.toLowerCase().includes("an account already exists for this email address")
  ) {
    return true;
  }
  try {
    const payload = JSON.parse(normalized) as { error?: { code?: unknown; message?: unknown } };
    const code = String(payload?.error?.code || "").trim();
    const message = String(payload?.error?.message || "").trim().toLowerCase();
    return code === OPENAI_USER_ALREADY_EXISTS_CODE
      || message.includes("an account already exists for this email address");
  } catch {
    return false;
  }
}

async function readPageInnerText(page: AutomationPage, maxLength: number): Promise<string> {
  return page.evaluate((limit: number) => String(document.body?.innerText || "").slice(0, limit), maxLength)
    .catch(() => "");
}

async function assertAboutYouPageHealthy(page: AutomationPage, logger?: RunLogger): Promise<void> {
  const currentUrl = String(page.url?.() || "").trim();
  const title = String(await page.title?.().catch(() => "") || "").replace(/\s+/g, " ").trim().toLowerCase();
  const pageText = await readOAuthPageText(page);
  const diagnosticText = `${title}\n${pageText}`;
  const explicitErrorPage = [
    "route error",
    "invalid content type",
    "oops, an error occurred",
    "gateway time-out",
    "gateway timeout",
    "the web server reported a gateway time-out error",
  ].some(marker => diagnosticText.includes(marker));
  if (!explicitErrorPage) {
    return;
  }

  const diagnostic = summarizeDiagnosticText(pageText, 260);
  logger?.warn?.("AboutYou 检测到 OpenAI 错误页，立即交由新浏览器恢复", {
    url: currentUrl,
    body: diagnostic,
  });
  throw new Error(`OpenAI 页面异常: ${diagnostic || currentUrl}`);
}

async function exchangeCodeForTokens({
  page,
  callbackUrl,
  expectedState,
  codeVerifier,
  oauth,
  logger,
  onPreviewPage,
}: {
  page: AutomationPage;
  callbackUrl: string;
  expectedState: string;
  codeVerifier: string;
  oauth: AutomationConfig["oauth"];
  logger: RunLogger;
  onPreviewPage?: (page: AutomationPage) => void;
}): Promise<OAuthTokenPayload> {
  const parsed = parseCallbackUrl(callbackUrl);
  if (parsed.error) {
    throw new Error(`OAuth callback 返回错误: ${parsed.error}: ${parsed.errorDescription}`);
  }
  if (!parsed.code) {
    throw new Error("OAuth callback 缺少 code");
  }
  if (!parsed.state) {
    throw new Error("OAuth callback 缺少 state");
  }
  if (parsed.state !== expectedState) {
    throw new Error("OAuth callback state 不匹配");
  }

  const existingSession = getOAuthPkceSession(parsed.state);
  if (existingSession?.tokens) {
    return existingSession.tokens;
  }

  const payload = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: oauth.clientId,
    code: parsed.code,
    redirect_uri: oauth.redirectUri,
    code_verifier: codeVerifier,
  });

  try {
    const response = await fetch(`${oauth.issuer}/oauth/token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: oauth.issuer,
        Referer: `${oauth.issuer}${oauth.consentPathFragment}`,
      },
      body: payload.toString(),
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${text.slice(0, 200)}`);
    }

    const tokens = normalizeTokenPayload(asObject(JSON.parse(text)));
    setOAuthPkceSessionTokens(parsed.state, tokens);
    return tokens;
  } catch (error) {
    logger?.warn("Node 侧 token 交换失败，改用浏览器上下文重试", {
      message: errorMessage(error),
    });
  }

  const browserResult = await exchangeCodeForTokensViaBrowser({
    page,
    payload: payload.toString(),
    oauth,
    onPreviewPage,
  });

  if (!browserResult.ok) {
    const error = browserResult.error || "浏览器上下文 token 交换失败";
    setOAuthPkceSessionTokenError(parsed.state, error);
    throw new Error(error);
  }

  const tokens = normalizeTokenPayload(browserResult.data ?? {});
  setOAuthPkceSessionTokens(parsed.state, tokens);
  return tokens;
}

async function exchangeCodeForTokensViaBrowser({
  page,
  payload,
  oauth,
  onPreviewPage,
}: {
  page: AutomationPage;
  payload: string;
  oauth: AutomationConfig["oauth"];
  onPreviewPage?: (page: AutomationPage) => void;
}): Promise<{ ok: boolean; data?: JsonObject; error?: string }> {
  let tokenPage = page;
  let ownsPage = false;

  if (!String(page.url() || "").startsWith(oauth.issuer)) {
    tokenPage = await page.context().newPage();
    setPageFlowDelay(tokenPage, resolveFlowDelayMs(page));
    configureOAuthPage(tokenPage, 30000);
    await tokenPage.bringToFront().catch(() => {});
    onPreviewPage?.(tokenPage);
    await tokenPage.goto(`${oauth.issuer}/`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await waitForPageSettled(tokenPage, 30000, {
      timeoutMs: 4000,
      postIdleDelayMs: resolveFlowDelayMs(tokenPage),
    });
    ownsPage = true;
  }

  try {
    const result = await tokenPage.evaluate(async ({
      payload,
      issuer,
      consentPath,
    }: {
      payload: string;
      issuer: string;
      consentPath: string;
    }) => {
      const response = await fetch(`${issuer}/oauth/token`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: issuer,
          Referer: `${issuer}${consentPath}`,
        },
        body: payload,
      });

      const text = await response.text();
      if (!response.ok) {
        return {
          ok: false,
          error: `HTTP ${response.status} ${text.slice(0, 200)}`,
        };
      }

      return {
        ok: true,
        data: JSON.parse(text),
      };
    }, {
      payload,
      issuer: oauth.issuer,
      consentPath: oauth.consentPathFragment,
    });

    return result;
  } finally {
    if (ownsPage) {
      await tokenPage.close().catch(() => {});
    }
  }
}

function normalizeTokenPayload(payload: JsonObject): OAuthTokenPayload {
  const idToken = String(payload.id_token || "").trim();
  const claims = parseJwtPayload(idToken);
  const authClaims = asObject(claims["https://api.openai.com/auth"]);

  return {
    accessToken: String(payload.access_token || "").trim(),
    refreshToken: String(payload.refresh_token || "").trim(),
    idToken,
    expiresIn: Number(payload.expires_in || 0) || 0,
    email: String(claims.email || "").trim(),
    accountId: String(authClaims.chatgpt_account_id || "").trim(),
    raw: payload,
  };
}

function captureCallbackCandidate(state: { callbackUrl: string }, candidate: string): void {
  const value = String(candidate || "").trim();
  if (!value || state.callbackUrl) {
    return;
  }

  if (containsCallbackResult(value)) {
    state.callbackUrl = value;
  }
}

function commitOAuthMailboxBinding(
  context: AutomationIdentity,
  logger: RunLogger,
  stage: "oauth_email_otp_submitted" | "oauth_callback",
): void {
  if (context.mailboxBindingCommitted) {
    return;
  }

  context.mailboxBindingCommitted = true;
  logger?.warn("邮箱绑定已进入不可逆阶段，后续失败不再复用该邮箱", {
    stage,
    email: context.mailboxAccount?.email || context.email || "",
  });
}

export async function captureOAuthCallbackAfterActionError(
  page: AutomationPage,
  state: { callbackUrl: string },
  timeoutMs: number,
): Promise<boolean> {
  const captureFromPage = async (): Promise<boolean> => {
    const currentUrl = (() => {
      try {
        return String(page.url() || "");
      } catch (error) {
        return "";
      }
    })();
    captureCallbackCandidate(state, currentUrl);
    const href = await page.evaluate(() => String(window.location.href || "")).catch(() => "");
    captureCallbackCandidate(state, href);
    return Boolean(state.callbackUrl);
  };

  if (await captureFromPage()) {
    return true;
  }

  await waitForPageSettled(page, timeoutMs, {
    timeoutMs: 5000,
    postIdleDelayMs: resolveFlowDelayMs(page),
  }).catch(() => {});

  if (await captureFromPage()) {
    return true;
  }

  await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  return captureFromPage();
}

function parseCallbackUrl(callbackUrl: string): {
  code: string;
  state: string;
  error: string;
  errorDescription: string;
} {
  const raw = String(callbackUrl || "").trim();
  if (!raw) {
    return {
      code: "",
      state: "",
      error: "",
      errorDescription: "",
    };
  }

  let url = raw;
  if (!raw.includes("://")) {
    if (raw.startsWith("?")) {
      url = `http://localhost${raw}`;
    } else if (raw.includes("=")) {
      url = `http://localhost/?${raw}`;
    }
  }

  const parsed = new URL(url);
  const query = parsed.searchParams;
  const fragment = new URLSearchParams(parsed.hash.replace(/^#/, ""));

  const code = query.get("code") || fragment.get("code") || "";
  const state = query.get("state") || fragment.get("state") || "";
  const error = query.get("error") || fragment.get("error") || "";
  const errorDescription = query.get("error_description") || fragment.get("error_description") || "";

  return {
    code: code.trim(),
    state: state.trim(),
    error: error.trim(),
    errorDescription: errorDescription.trim(),
  };
}

function parseJwtPayload(token: string): JsonObject {
  const parts = String(token || "").split(".");
  if (parts.length < 2) {
    return {};
  }

  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch (error) {
    return {};
  }
}

function containsCallbackResult(value: string): boolean {
  const text = String(value || "").trim();
  if (!text) {
    return false;
  }

  try {
    const parsed = parseCallbackUrl(text);
    const normalizedText = text.toLowerCase();
    const callbackLocation = normalizedText.includes("/auth/callback")
      || text.startsWith("?")
      || (!text.includes("://") && (normalizedText.includes("state=") || normalizedText.includes("error=") || normalizedText.includes("code=")));
    return callbackLocation
      && Boolean(parsed.code || parsed.error);
  } catch (error) {
    return false;
  }
}

function inferPageTypeFromUrl(url: string): string {
  const value = String(url || "");
  if (value.includes(DEFAULT_OAUTH_CONSENT_URL_FRAGMENT)) {
    return "sign_in_with_chatgpt_codex_consent";
  }
  if (value.includes("/about-you")) {
    return "about_you";
  }
  if (value.includes("/add-phone")) {
    return "add_phone";
  }
  if (OAUTH_EMAIL_BINDING_URL_MARKERS.some(marker => value.toLowerCase().includes(marker))) {
    return "email_binding";
  }
  if (containsCallbackResult(value)) {
    return "oauth_callback";
  }
  if (isChatGptAppCompletionUrl(value)) {
    return "chatgpt";
  }
  return "";
}

type AboutYouNameInputReadiness =
  | { status: "input"; selector: string }
  | { status: "completion-action"; target: AboutYouCompletionActionTarget }
  | { status: "completed"; url: string; pageType: string };

async function resolveAboutYouCompletionAction(
  page: AutomationPage,
): Promise<AboutYouCompletionActionTarget | null> {
  return page.evaluate(({
    completionTexts,
    actionTexts,
  }: {
    completionTexts: string[];
    actionTexts: string[];
  }): AboutYouCompletionActionTarget | null => {
    const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const bodyText = normalize(document.body?.innerText);
    const normalizedCompletionTexts = completionTexts.map(normalize).filter(Boolean);
    if (!normalizedCompletionTexts.some(pattern => bodyText.includes(pattern))) {
      return null;
    }

    const normalizedActionTexts = actionTexts.map(normalize).filter(Boolean);
    const isVisibleAndEnabled = (element: Element) => {
      const target = element as HTMLButtonElement | HTMLInputElement;
      const style = window.getComputedStyle(target);
      const rect = target.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && style.opacity !== "0"
        && rect.width > 0
        && rect.height > 0
        && !target.disabled
        && normalize(element.getAttribute("aria-disabled")) !== "true";
    };
    const controls = Array.from(document.querySelectorAll("button, a, [role='button'], input[type='submit']"));
    for (const control of controls) {
      if (!isVisibleAndEnabled(control)) {
        continue;
      }
      const input = control as HTMLInputElement;
      const text = normalize([
        control.textContent,
        control.getAttribute("aria-label"),
        input.value,
      ].filter(Boolean).join(" "));
      if (!normalizedActionTexts.some(pattern => text === pattern || text.startsWith(`${pattern} `))) {
        continue;
      }
      const rect = control.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        width: rect.width,
        height: rect.height,
        text,
      };
    }
    return null;
  }, {
    completionTexts: ABOUT_YOU_COMPLETION_TEXTS,
    actionTexts: ABOUT_YOU_COMPLETION_ACTION_TEXTS,
  }).catch(() => null);
}

async function clickAboutYouCompletionAction(
  page: AutomationPage,
  target: AboutYouCompletionActionTarget,
): Promise<boolean> {
  if (typeof page.mouse?.click === "function") {
    try {
      await page.mouse.click(target.x, target.y, {
        delay: Math.max(20, Math.min(120, Math.round(resolveFlowDelayMs(page) / 2))),
      });
      return true;
    } catch {
      // Fall through to a narrowly targeted DOM click.
    }
  }

  return page.evaluate((target: AboutYouCompletionActionTarget) => {
    const isVisible = (element: Element) => {
      const htmlElement = element as HTMLElement;
      const style = window.getComputedStyle(htmlElement);
      const rect = htmlElement.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const controls = Array.from(document.querySelectorAll("button, a, [role='button'], input[type='submit']"));
    const control = controls.find((candidate) => {
      if (!isVisible(candidate)) {
        return false;
      }
      const rect = candidate.getBoundingClientRect();
      return Math.abs((rect.left + rect.width / 2) - target.x) < 3
        && Math.abs((rect.top + rect.height / 2) - target.y) < 3;
    }) as HTMLElement | undefined;
    if (!control) {
      return false;
    }
    control.click();
    return true;
  }, target).catch(() => false);
}

async function waitForAboutYouCompletionActionTransition(
  page: AutomationPage,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + Math.min(
    ABOUT_YOU_COMPLETION_ACTION_TRANSITION_WAIT_MS,
    Math.max(40, timeoutMs),
  );
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = page.url();
    const pageType = inferPageTypeFromUrl(currentUrl);
    if (pageType && pageType !== "about_you") {
      return true;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  const finalPageType = inferPageTypeFromUrl(page.url());
  return Boolean(finalPageType && finalPageType !== "about_you");
}

async function continueFromAboutYouCompletionPage(
  page: AutomationPage,
  initialTarget: AboutYouCompletionActionTarget,
  timeoutMs: number,
  logger: RunLogger,
): Promise<boolean> {
  let target: AboutYouCompletionActionTarget | null = initialTarget;
  for (let attempt = 1; attempt <= ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS; attempt += 1) {
    await assertPageNotStopped(page);
    target = target ?? await resolveAboutYouCompletionAction(page);
    if (!target) {
      const pageType = inferPageTypeFromUrl(page.url());
      if (pageType && pageType !== "about_you") {
        return true;
      }
      if (attempt === ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS - 1 && typeof page.reload === "function") {
        logger?.warn("AboutYou 完成页点击后停在加载状态，刷新页面后重试", {
          attempt,
          url: page.url(),
        });
        await page.reload({
          waitUntil: "domcontentloaded",
          timeout: Math.max(1000, timeoutMs),
        }).catch(() => null);
        await waitForPageSettled(page, timeoutMs, {
          timeoutMs: Math.min(5000, Math.max(1000, timeoutMs)),
          postIdleDelayMs: resolveFlowDelayMs(page),
        }).catch(() => undefined);
        target = await resolveAboutYouCompletionAction(page);
        const refreshedPageType = inferPageTypeFromUrl(page.url());
        if (refreshedPageType && refreshedPageType !== "about_you") {
          return true;
        }
        if (target) {
          continue;
        }
      }
      if (attempt < ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS) {
        await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
        continue;
      }
      break;
    }

    logger?.action("AboutYou 已进入完成页，点击继续", {
      attempt,
      maxAttempts: ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS,
      text: target.text,
      url: page.url(),
    });
    const clicked = await clickAboutYouCompletionAction(page, target);
    if (clicked && await waitForAboutYouCompletionActionTransition(page, timeoutMs)) {
      return true;
    }

    if (attempt < ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS) {
      logger?.warn("AboutYou 完成页点击继续后仍未跳转，准备重试", {
        attempt,
        maxAttempts: ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS,
        clicked,
        url: page.url(),
      });
      if (attempt === ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS - 1 && typeof page.reload === "function") {
        await page.reload({
          waitUntil: "domcontentloaded",
          timeout: Math.max(1000, timeoutMs),
        }).catch(() => null);
        await waitForPageSettled(page, timeoutMs, {
          timeoutMs: Math.min(5000, Math.max(1000, timeoutMs)),
          postIdleDelayMs: resolveFlowDelayMs(page),
        }).catch(() => undefined);
      }
      target = await resolveAboutYouCompletionAction(page);
    }
  }

  logger?.warn("AboutYou 已确认完成，但继续按钮重试后仍未跳转；继续后续 OAuth", {
    attempts: ABOUT_YOU_COMPLETION_ACTION_MAX_ATTEMPTS,
    url: page.url(),
  });
  return false;
}

async function waitForAboutYouNameInputOrCompletion(
  page: AutomationPage,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<AboutYouNameInputReadiness> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = page.url();
    await assertAboutYouPageHealthy(page, logger);
    const pageType = inferPageTypeFromUrl(currentUrl);
    if (pageType && pageType !== "about_you") {
      return { status: "completed", url: currentUrl, pageType };
    }

    const completionTarget = await resolveAboutYouCompletionAction(page);
    if (completionTarget) {
      return { status: "completion-action", target: completionTarget };
    }

    for (const selector of NAME_SELECTORS) {
      if (await isSelectorVisibleAndEnabled(page, selector)) {
        return { status: "input", selector };
      }
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  const currentUrl = page.url();
  await assertAboutYouPageHealthy(page, logger);
  const pageType = inferPageTypeFromUrl(currentUrl);
  if (pageType && pageType !== "about_you") {
    return { status: "completed", url: currentUrl, pageType };
  }

  const completionTarget = await resolveAboutYouCompletionAction(page);
  if (completionTarget) {
    return { status: "completion-action", target: completionTarget };
  }

  throw new Error(`未找到可输入的元素: ${NAME_SELECTORS.join(" | ")}`);
}

async function fillFirstVisibleSelector(page: AutomationPage, selectors: string[], value: string, timeoutMs: number): Promise<string> {
  const selector = await findFirstVisibleSelector(page, selectors, timeoutMs);
  if (!selector) {
    throw new Error(`未找到可输入的元素: ${selectors.join(" | ")}`);
  }

  return fillVisibleSelector(page, selector, value, timeoutMs);
}

async function fillVisibleSelector(page: AutomationPage, selector: string, value: string, timeoutMs: number): Promise<string> {
  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await typeLikeHuman(page, selector, String(value || ""), timeoutMs, {
        charDelayMs: Math.max(25, Math.round(resolveFlowDelayMs(page) / 3)),
        postTypeDelayMs: resolveFlowDelayMs(page),
      });
    },
    {
      label: "OAuth",
      preSettleMs: 4000,
      postSettleMs: 0,
    },
  );
  return selector;
}

async function fillOAuthPhoneVerificationCode(page: AutomationPage, code: string, timeoutMs: number): Promise<string> {
  const expected = String(code || "").trim();
  if (!expected) {
    throw new Error("手机验证码为空，无法填写");
  }

  const selector = await findFirstVisibleSelector(page, OAUTH_PHONE_CODE_SELECTORS, timeoutMs);
  if (!selector) {
    throw new Error(`未找到手机验证码输入框: ${OAUTH_PHONE_CODE_SELECTORS.join(" | ")}`);
  }

  await typeLikeHuman(page, selector, expected, timeoutMs, {
    charDelayMs: Math.max(25, Math.round(resolveFlowDelayMs(page) / 3)),
    postTypeDelayMs: resolveFlowDelayMs(page),
  });
  if (await readPhoneVerificationCodeValue(page, selector) === expected) {
    return selector;
  }

  const written = await page.evaluate(({ selector: targetSelector, value }: { selector: string; value: string }) => {
    const input = document.querySelector<HTMLInputElement>(targetSelector);
    if (!input) {
      return "";
    }

    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (descriptor?.set) {
      descriptor.set.call(input, value);
    } else {
      input.value = value;
    }
    input.setAttribute("value", value);
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    return input.value;
  }, {
    selector,
    value: expected,
  }).catch(() => "");

  if (String(written || "").trim() !== expected) {
    await fillFirstVisibleSelector(page, [selector], expected, timeoutMs);
  }

  const actual = await readPhoneVerificationCodeValue(page, selector);
  if (actual && actual !== expected) {
    throw new Error(`手机验证码未写入目标值: targetLength=${expected.length}, actualLength=${actual.length}`);
  }

  return selector;
}

function isChatGptAppCompletionUrl(rawUrl: string): boolean {
  const value = String(rawUrl || "").trim();
  if (!value) {
    return false;
  }

  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    if (hostname !== "chatgpt.com" && !hostname.endsWith(".chatgpt.com")) {
      return false;
    }
    const pathname = url.pathname.toLowerCase();
    return !pathname.startsWith("/auth") && !pathname.startsWith("/api/auth");
  } catch {
    const normalized = value.toLowerCase();
    return normalized.includes("chatgpt.com")
      && !normalized.includes("/auth/")
      && !normalized.includes("/api/auth");
  }
}

async function readPhoneVerificationCodeValue(page: AutomationPage, selector: string): Promise<string> {
  const readValue = (page as { $eval?: (selector: string, callback: (element: HTMLInputElement) => string) => Promise<string> }).$eval;
  if (typeof readValue !== "function") {
    return "";
  }
  return readValue.call(page, selector, element => String(element.value || "").trim()).catch(() => "");
}

type OAuthPhoneInput = {
  countryCode: string;
  fullNumber: string;
  localNumber: string;
};

export function resolveOAuthPhoneInput(
  phoneNumber: string,
  countryMeta: { countryIso?: string | null; countryDialCode?: string | null } = {},
): OAuthPhoneInput {
  const fullNumber = String(phoneNumber || "").replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  const digits = fullNumber.replace(/^\+/, "");
  const countryCode = normalizeOAuthCountryCode(countryMeta.countryIso);
  const countryDialCode = normalizeOAuthDialCode(countryMeta.countryDialCode);
  if (countryCode && countryDialCode && digits.startsWith(countryDialCode)) {
    return {
      countryCode,
      fullNumber: digits ? `+${digits}` : "",
      localNumber: digits.slice(countryDialCode.length),
    };
  }
  for (const candidate of OAUTH_DIALING_COUNTRY_BY_PREFIX) {
    if (!digits.startsWith(candidate.prefix)) {
      continue;
    }
    const localNumber = digits.slice(candidate.prefix.length);
    if (candidate.localLength != null && localNumber.length !== candidate.localLength) {
      continue;
    }
    return {
      countryCode: candidate.countryCode,
      fullNumber: `+${digits}`,
      localNumber,
    };
  }
  return {
    countryCode: "",
    fullNumber: digits ? `+${digits}` : "",
    localNumber: digits,
  };
}

function normalizeOAuthCountryCode(countryCode: string | null | undefined): string {
  return String(countryCode ?? "").trim().toUpperCase().replace(/_V$/, "");
}

function normalizeOAuthDialCode(countryDialCode: string | null | undefined): string {
  return String(countryDialCode ?? "").replace(/\D/g, "");
}

export async function fillOAuthPhoneNumber(
  page: AutomationPage,
  phoneInput: OAuthPhoneInput,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  const selectedCountry = phoneInput.countryCode
    ? await selectOAuthPhoneCountry(page, phoneInput.countryCode)
    : false;
  const value = selectedCountry ? phoneInput.localNumber : phoneInput.fullNumber;
  logger?.info("OAuth 手机号填写参数已解析", {
    countryCode: phoneInput.countryCode || null,
    selectedCountry,
    valueLength: value.length,
  });
  await fillFirstVisibleSelector(page, OAUTH_PHONE_SELECTORS, value, timeoutMs);
  const synced = await syncOAuthHiddenPhoneNumber(page, phoneInput);
  logger?.info("OAuth 手机号隐藏字段同步完成", {
    expected: phoneInput.fullNumber,
    synced,
  });
}

async function ensureOAuthSmsDeliveryChannel(
  page: AutomationPage,
  timeoutMs: number,
  logger?: RunLogger,
  options: {
    stage?: string;
    requireSmsWhenNonSmsVisible?: boolean;
    clickSmsOption?: boolean;
  } = {},
): Promise<boolean> {
  await assertPageNotStopped(page);
  const rawCheck = await page.evaluate((options: {
    smsTexts: string[];
    nonSmsTexts: string[];
    clickSmsOption: boolean;
  }) => {
    const normalizeText = (value: unknown) => String(value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const asElementWithGeometry = (element: Element) => element as Element & {
      disabled?: boolean;
      click?: () => void;
      getBoundingClientRect?: () => { width: number; height: number };
    };
    const isVisible = (element: Element) => {
      const target = asElementWithGeometry(element);
      if (typeof target.getBoundingClientRect !== "function") {
        return false;
      }
      const style = window.getComputedStyle(element);
      const rect = target.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && rect.width > 0
        && rect.height > 0;
    };
    const isEnabled = (element: Element) => {
      const target = asElementWithGeometry(element);
      const ariaDisabled = normalizeText(element.getAttribute("aria-disabled"));
      return !Boolean(target.disabled) && ariaDisabled !== "true";
    };
    const isSelected = (element: Element) => {
      const ariaPressed = normalizeText(element.getAttribute("aria-pressed"));
      const ariaSelected = normalizeText(element.getAttribute("aria-selected"));
      const checked = normalizeText(element.getAttribute("aria-checked"));
      const elementWithQueries = element as Element & {
        matches?: (selector: string) => boolean;
        querySelector?: (selector: string) => Element | null;
      };
      const input = (typeof elementWithQueries.matches === "function" && elementWithQueries.matches("input")
        ? element
        : (
          typeof elementWithQueries.querySelector === "function"
            ? elementWithQueries.querySelector("input[type='radio'], input[type='checkbox']")
            : null
        )) as HTMLInputElement | null;
      return ariaPressed === "true"
        || ariaSelected === "true"
        || checked === "true"
        || Boolean(input?.checked);
    };
    const hasSmsText = (text: string) => options.smsTexts.some(pattern => text.includes(pattern));
    const hasNonSmsText = (text: string) => options.nonSmsTexts.some(pattern => text.includes(pattern));
    const pageSaysNonSmsWasSent = (text: string) => {
      if (!hasNonSmsText(text)) {
        return false;
      }
      return text.includes("通过 whatsapp 发送")
        || text.includes("继续通过 whatsapp 发送验证码")
        || text.includes("切换到 whatsapp")
        || text.includes("改用 whatsapp")
        || text.includes("发送到 whatsapp")
        || text.includes("重新发送 whatsapp")
        || text.includes("switched to whatsapp")
        || text.includes("switch to whatsapp")
        || text.includes("verification code on whatsapp")
        || text.includes("continue to send a verification code on whatsapp")
        || text.includes("sent through whatsapp")
        || text.includes("sent via whatsapp")
        || text.includes("resend whatsapp");
    };
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], [role='tab'], [role='radio'], label"));
    const bodyText = normalizeText(document.body?.innerText || "");
    const visibleChannelTexts: string[] = [];
    let hasActiveNonSmsChannel = pageSaysNonSmsWasSent(bodyText);

    for (const element of candidates) {
      const text = normalizeText([
        element.textContent,
        element.getAttribute("aria-label"),
        element.getAttribute("title"),
        element.getAttribute("value"),
      ].filter(Boolean).join(" "));
      if (text && isVisible(element) && (hasSmsText(text) || hasNonSmsText(text))) {
        visibleChannelTexts.push(text);
      }
      if (text && hasNonSmsText(text) && isVisible(element) && isSelected(element)) {
        hasActiveNonSmsChannel = true;
      }
      if (!text || !hasSmsText(text) || hasNonSmsText(text) || !isVisible(element) || !isEnabled(element)) {
        continue;
      }
      if (isSelected(element)) {
        return {
          action: "already-selected",
          hasSmsText: true,
          hasNonSmsText: hasNonSmsText(bodyText) || visibleChannelTexts.some(hasNonSmsText),
          hasActiveNonSmsChannel: false,
          visibleChannelTexts,
          pageText: bodyText,
        };
      }
      if (!options.clickSmsOption) {
        return {
          action: "",
          hasSmsText: hasSmsText(bodyText) || visibleChannelTexts.some(hasSmsText),
          hasNonSmsText: hasNonSmsText(bodyText) || visibleChannelTexts.some(hasNonSmsText),
          hasActiveNonSmsChannel,
          visibleChannelTexts,
          pageText: bodyText,
        };
      }
      const target = asElementWithGeometry(element);
      if (typeof target.click !== "function") {
        return {
          action: "",
          hasSmsText: hasSmsText(bodyText) || visibleChannelTexts.some(hasSmsText),
          hasNonSmsText: hasNonSmsText(bodyText) || visibleChannelTexts.some(hasNonSmsText),
          hasActiveNonSmsChannel,
          visibleChannelTexts,
          pageText: bodyText,
        };
      }
      target.click();
      return {
        action: "clicked",
        hasSmsText: true,
        hasNonSmsText: hasNonSmsText(bodyText) || visibleChannelTexts.some(hasNonSmsText),
        hasActiveNonSmsChannel: false,
        visibleChannelTexts,
        pageText: bodyText,
      };
    }

    return {
      action: "",
      hasSmsText: hasSmsText(bodyText) || visibleChannelTexts.some(hasSmsText),
      hasNonSmsText: hasNonSmsText(bodyText) || visibleChannelTexts.some(hasNonSmsText),
      hasActiveNonSmsChannel,
      visibleChannelTexts,
      pageText: bodyText,
    };
  }, {
    smsTexts: OAUTH_SMS_DELIVERY_CHANNEL_TEXTS,
    nonSmsTexts: OAUTH_NON_SMS_DELIVERY_CHANNEL_TEXTS,
    clickSmsOption: options.clickSmsOption ?? true,
  }).catch(() => ({
    action: "",
    hasSmsText: false,
    hasNonSmsText: false,
    hasActiveNonSmsChannel: false,
    visibleChannelTexts: [],
    pageText: "",
  }));
  const check = normalizeOAuthSmsDeliveryChannelCheck(rawCheck);

  logger?.info("OAuth 手机验证码发送方式校验", {
    stage: options.stage ?? "unknown",
    action: check.action || "none",
    hasSmsText: check.hasSmsText,
    hasNonSmsText: check.hasNonSmsText,
    hasActiveNonSmsChannel: check.hasActiveNonSmsChannel,
    visibleChannelTexts: check.visibleChannelTexts.slice(0, 8),
    pageText: summarizeDiagnosticText(check.pageText, 240),
  });

  if (check.action === "already-selected") {
    logger?.info("OAuth 手机验证码发送方式已是短信", {
      stage: options.stage ?? "unknown",
    });
    return false;
  }
  if (check.action === "clicked") {
    logger?.info("OAuth 已选择短信验证码发送方式", {
      stage: options.stage ?? "unknown",
    });
    await delayWithPageStopCheck(page, Math.min(resolveFlowDelayMs(page), timeoutMs));
    return true;
  }

  if (options.requireSmsWhenNonSmsVisible && check.hasActiveNonSmsChannel) {
    throw new OAuthNonSmsDeliveryChannelError(
      "OAuth 手机验证码发送方式不是短信",
      {
        stage: options.stage ?? "unknown",
        action: check.action || "none",
        hasSmsText: check.hasSmsText,
        hasNonSmsText: check.hasNonSmsText,
        hasActiveNonSmsChannel: check.hasActiveNonSmsChannel,
        visibleChannelTexts: check.visibleChannelTexts.slice(0, 8),
        pageText: summarizeDiagnosticText(check.pageText, 240),
      },
    );
  }

  return false;
}

async function syncOAuthHiddenPhoneNumber(page: AutomationPage, phoneInput: OAuthPhoneInput): Promise<boolean> {
  return page.evaluate(({ fullNumber, localNumber, countryCode }: OAuthPhoneInput) => {
    const buildInputEvent = (type: string) => {
      try {
        return new InputEvent(type, {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: fullNumber,
        });
      } catch {
        return new Event(type, { bubbles: true, cancelable: true });
      }
    };
    const setNativeValue = (input: HTMLInputElement, value: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      if (descriptor?.set) {
        descriptor.set.call(input, value);
      } else {
        input.value = value;
      }
      input.setAttribute("value", value);
      input.dispatchEvent(buildInputEvent("beforeinput"));
      input.dispatchEvent(buildInputEvent("input"));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new Event("blur", { bubbles: true }));
    };

    const hidden = document.querySelector<HTMLInputElement>("input[name='phoneNumber'][type='hidden']");
    if (hidden) {
      setNativeValue(hidden, fullNumber);
    }

    const candidates = Array.from(document.querySelectorAll<HTMLInputElement>("input[type='tel'], input[autocomplete='tel'], input[name='phone_number'], input[name='phone'], input#phone"));
    for (const input of candidates) {
      const nextValue = countryCode ? localNumber : fullNumber;
      setNativeValue(input, nextValue);
    }

    return String(document.querySelector<HTMLInputElement>("input[name='phoneNumber'][type='hidden']")?.value || "") === fullNumber;
  }, phoneInput).catch(() => false);
}

async function selectOAuthPhoneCountry(page: AutomationPage, countryCode: string): Promise<boolean> {
  const normalizedCountryCode = String(countryCode || "").trim().toUpperCase();
  if (!normalizedCountryCode) {
    return false;
  }

  return page.evaluate(({ selectors, countryCode: nextCountryCode }: { selectors: string[]; countryCode: string }) => {
    const select = selectors
      .flatMap(selector => Array.from(document.querySelectorAll(selector)))
      .find((element): element is HTMLSelectElement => {
        if (!(element instanceof HTMLSelectElement)) {
          return false;
        }
        return Array.from(element.options).some(option => option.value.toUpperCase() === nextCountryCode);
      });
    if (!select) {
      return false;
    }
    const option = Array.from(select.options).find(item => item.value.toUpperCase() === nextCountryCode);
    if (!option) {
      return false;
    }

    const prototype = Object.getPrototypeOf(select);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    if (descriptor?.set) {
      descriptor.set.call(select, option.value);
    } else {
      select.value = option.value;
    }
    option.selected = true;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return select.value.toUpperCase() === nextCountryCode;
  }, {
    selectors: OAUTH_PHONE_COUNTRY_SELECTORS,
    countryCode: normalizedCountryCode,
  }).catch(() => false);
}

export async function submitPrimaryAction(page: AutomationPage, timeoutMs: number): Promise<void> {
  const selector = await findFirstEnabledSelector(page, SUBMIT_SELECTORS, timeoutMs);
  if (!selector) {
    throw new Error(`未找到可提交按钮: ${SUBMIT_SELECTORS.join(" | ")}`);
  }

  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await page.click(selector);
    },
    {
      label: "OAuth",
      preSettleMs: 4000,
      postSettleMs: 5000,
    },
  );
}

async function clickPrimaryActionNow(page: AutomationPage, timeoutMs: number): Promise<void> {
  const selector = await findFirstEnabledSelector(page, SUBMIT_SELECTORS, timeoutMs);
  if (!selector) {
    throw new Error(`未找到可提交按钮: ${SUBMIT_SELECTORS.join(" | ")}`);
  }

  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await page.click(selector);
    },
    {
      label: "OAuth",
      preSettleMs: 0,
      postSettleMs: 5000,
    },
  );
}

async function findFirstVisibleSelector(page: AutomationPage, selectors: string[], timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    for (const selector of selectors) {
      if (await isSelectorVisible(page, selector)) {
        return selector;
      }
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  return "";
}

async function findFirstEnabledSelector(page: AutomationPage, selectors: string[], timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    for (const selector of selectors) {
      if (await isSelectorVisibleAndEnabled(page, selector)) {
        return selector;
      }
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  return "";
}

async function hasVisibleSelector(page: AutomationPage, selectors: string[], timeoutMs: number): Promise<boolean> {
  return Boolean(await findFirstVisibleSelector(page, selectors, timeoutMs));
}

async function readFirstInputValue(page: AutomationPage, selectors: string[]): Promise<string> {
  return page.evaluate((candidates: string[]) => {
    for (const selector of candidates) {
      const element = document.querySelector(selector) as HTMLInputElement | HTMLElement | null;
      const value = String((element as HTMLInputElement | null)?.value || element?.textContent || "").trim();
      if (value) {
        return value;
      }
    }
    return "";
  }, selectors).catch(() => "");
}

async function waitForAboutYouPresence(
  page: AutomationPage,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<boolean> {
  const waitMs = timeoutMs >= 5000
    ? Math.min(Math.max(timeoutMs, ABOUT_YOU_PRESENCE_WAIT_MS), ABOUT_YOU_PRESENCE_WAIT_MS)
    : timeoutMs;
  const deadline = Date.now() + waitMs;
  const probeTimeoutMs = resolveStateProbeTimeoutMs(page);
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = page.url();
    const pageType = inferPageTypeFromUrl(currentUrl);
    if (pageType && pageType !== "about_you") {
      return false;
    }
    await assertAboutYouPageHealthy(page, logger);
    if (currentUrl.includes("/about-you")) {
      return true;
    }
    if (await hasVisibleSelector(page, NAME_SELECTORS, probeTimeoutMs)) {
      return true;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  return false;
}

async function isStillOnAboutYou(page: AutomationPage): Promise<boolean> {
  const currentUrl = page.url();
  await assertAboutYouPageHealthy(page);
  if (currentUrl.includes("/about-you")) {
    return true;
  }
  return hasVisibleSelector(page, NAME_SELECTORS, resolveStateProbeTimeoutMs(page));
}

function resolveStateProbeTimeoutMs(page: AutomationPage): number {
  return Math.min(1500, Math.max(200, resolveFlowDelayMs(page) * 6));
}

async function isSelectorVisible(page: AutomationPage, selector: string): Promise<boolean> {
  const handle = await page.$(selector).catch(() => null);
  if (!handle) {
    return false;
  }

  try {
    const box = await handle.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) {
      return false;
    }
    return await handle.isVisible();
  } catch (error) {
    return false;
  } finally {
    await handle.dispose().catch(() => {});
  }
}

async function isSelectorVisibleAndEnabled(page: AutomationPage, selector: string): Promise<boolean> {
  const handle = await page.$(selector).catch(() => null);
  if (!handle) {
    return false;
  }

  try {
    const box = await handle.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) {
      return false;
    }
    const visible = await handle.isVisible();
    if (!visible) {
      return false;
    }
    if (typeof handle.isEnabled === "function") {
      return await handle.isEnabled();
    }
    return true;
  } catch (error) {
    return false;
  } finally {
    await handle.dispose().catch(() => {});
  }
}

export async function setHiddenBirthdayInput(page: AutomationPage, birthdate: string): Promise<boolean> {
  const value = String(birthdate || "").trim();
  if (!value) {
    return false;
  }

  return page.evaluate(({ dateValue, selector }: { dateValue: string; selector: string }) => {
    const input = document.querySelector(selector) as HTMLInputElement | null;
    if (!input) {
      return false;
    }

    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (descriptor?.set) {
      descriptor.set.call(input, dateValue);
    } else {
      input.value = dateValue;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return input.value === dateValue;
  }, { dateValue: value, selector: BIRTHDAY_HIDDEN_SELECTOR });
}

async function readHiddenBirthdayInputValue(page: AutomationPage): Promise<string> {
  return page.evaluate((selector: string) => {
    const input = document.querySelector(selector) as HTMLInputElement | null;
    return String(input?.value || "").trim();
  }, BIRTHDAY_HIDDEN_SELECTOR).catch(() => "");
}

async function readAboutYouBirthdayState(page: AutomationPage): Promise<AboutYouBirthdayState> {
  const [hiddenBirthday, visibleBirthdateValue, visibleSegments] = await Promise.all([
    readHiddenBirthdayInputValue(page),
    readVisibleBirthdateInputValue(page),
    readBirthdayDateSegments(page),
  ]);

  return { hiddenBirthday, visibleBirthdateValue, visibleSegments };
}

async function readVisibleBirthdateInputValue(page: AutomationPage): Promise<string> {
  return page.evaluate((selectors: string[]) => {
    for (const selector of selectors) {
      const element = document.querySelector(selector) as HTMLInputElement | HTMLElement | null;
      const value = String((element as HTMLInputElement | null)?.value || element?.textContent || "").trim();
      if (value) {
        return value;
      }
    }
    return "";
  }, BIRTHDATE_SELECTORS).catch(() => "");
}

async function readBirthdayDateSegments(page: AutomationPage): Promise<Record<string, string>> {
  return page.evaluate((selectors: typeof BIRTHDAY_DATE_FIELD_SEGMENT_BY_TYPE) => {
    const read = (element: Element | null) => String(
      (element as HTMLInputElement | null)?.value
      || (typeof element?.getAttribute === "function" ? element.getAttribute("aria-valuetext") : "")
      || (typeof element?.getAttribute === "function" ? element.getAttribute("aria-valuenow") : "")
      || element?.textContent
      || "",
    ).trim();
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const rect = typeof target.getBoundingClientRect === "function"
        ? target.getBoundingClientRect()
        : { width: 1, height: 1 };
      const style = typeof window !== "undefined" && typeof window.getComputedStyle === "function"
        ? window.getComputedStyle(target)
        : { display: "block", visibility: "visible" };
      return rect.width > 0
        && rect.height > 0
        && style.display !== "none"
        && style.visibility !== "hidden";
    };
    const visibleSegments = Array.from(typeof document.querySelectorAll === "function" ? document.querySelectorAll("[role='spinbutton']") : []).filter(isVisible);
    return Object.fromEntries(
      Object.entries(selectors).map(([key, selector], index) => {
        const byDataType = document.querySelector(`[role='spinbutton'][data-type='${key}']`);
        const direct = document.querySelector(selector);
        const element = (byDataType && isVisible(byDataType) ? byDataType : null)
          || visibleSegments[index]
          || (direct && isVisible(direct) ? direct : null)
          || null;
        return [key, read(element)];
      }),
    );
  }, BIRTHDAY_DATE_FIELD_SEGMENT_BY_TYPE).catch(() => ({} as Record<string, string>));
}

async function readDateSegmentValue(page: AutomationPage, segmentKey: BirthdayDateFieldSegmentKey): Promise<string> {
  const segments = await readBirthdayDateSegments(page);
  return segments[segmentKey] || "";
}

function areBirthdayDateSegmentsMatched(segments: Record<string, string>, birthdate: string): boolean {
  const parts = parseBirthdateParts(birthdate);
  if (!parts || !hasBirthdayDateSegmentEvidence(segments)) {
    return true;
  }

  return normalizeDateSegmentValue(segments.year, 4) === parts.year
    && normalizeDateSegmentValue(segments.month, 2) === parts.month
    && normalizeDateSegmentValue(segments.day, 2) === parts.day;
}

function isAboutYouBirthdayStateMatched(state: AboutYouBirthdayState, birthdate: string): boolean {
  return state.hiddenBirthday === birthdate
    || isBirthdateValueMatched(state.visibleBirthdateValue, birthdate)
    || (hasBirthdayDateSegmentEvidence(state.visibleSegments) && areBirthdayDateSegmentsMatched(state.visibleSegments, birthdate));
}

function hasBirthdayDateSegmentEvidence(segments: Record<string, string>): boolean {
  return Object.values(segments).some(value => /\d/.test(String(value || "")));
}

function isBirthdateValueMatched(value: string, birthdate: string): boolean {
  const parts = parseBirthdateParts(birthdate);
  if (!parts) {
    return String(value || "").trim() === birthdate;
  }

  const digits = String(value || "").replace(/\D+/g, "");
  return digits === `${parts.year}${parts.month}${parts.day}`;
}

function formatAboutYouBirthdayActual(state: AboutYouBirthdayState): string {
  if (state.hiddenBirthday) {
    return state.hiddenBirthday;
  }
  if (state.visibleBirthdateValue) {
    return state.visibleBirthdateValue;
  }
  if (hasBirthdayDateSegmentEvidence(state.visibleSegments)) {
    return JSON.stringify(state.visibleSegments);
  }
  return "empty";
}

function isSingleDateSegmentMatched(actual: string, expected: string): boolean {
  return normalizeDateSegmentValue(actual, expected.length) === expected;
}

function normalizeDateSegmentValue(value: string | undefined, size: number): string {
  const digits = String(value || "").replace(/\D+/g, "");
  if (!digits) {
    return "";
  }
  return digits.padStart(size, "0").slice(-size);
}

function parseBirthdateParts(birthdate: string): { year: string; month: string; day: string } | null {
  const match = String(birthdate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return null;
  }
  return {
    year: match[1],
    month: match[2],
    day: match[3],
  };
}

export async function submitHiddenBirthdayInput(page: AutomationPage, birthdate: string, timeoutMs: number): Promise<boolean> {
  const value = String(birthdate || "").trim();
  if (!value) {
    return false;
  }

  const ready = await waitForHiddenBirthdayInput(page, timeoutMs);
  if (!ready) {
    return false;
  }

  return page.evaluate(({ dateValue, selector }: { dateValue: string; selector: string }) => {
    const input = document.querySelector(selector) as HTMLInputElement | null;
    const form = document.querySelector("form") as HTMLFormElement | null;
    if (!input || !form) {
      return false;
    }

    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (descriptor?.set) {
      descriptor.set.call(input, dateValue);
    } else {
      input.value = dateValue;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    form.requestSubmit();
    return input.value === dateValue;
  }, { dateValue: value, selector: BIRTHDAY_HIDDEN_SELECTOR });
}

async function waitForHiddenBirthdayInput(page: AutomationPage, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const ready = await page.evaluate((selector: string) => {
      const input = document.querySelector(selector);
      const form = document.querySelector("form");
      return Boolean(input && form);
    }, BIRTHDAY_HIDDEN_SELECTOR).catch(() => false);
    if (ready) {
      return true;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  return false;
}

async function isAboutYouSubmitting(page: AutomationPage): Promise<boolean> {
  return page.evaluate(() => {
    const submit = document.querySelector("button[type='submit']") as HTMLButtonElement | null;
    const nameInput = document.querySelector("input[name='name']") as HTMLInputElement | null;
    return Boolean(
      submit?.hasAttribute("disabled")
      || submit?.getAttribute("aria-disabled") === "true"
      || nameInput?.hasAttribute("disabled"),
    );
  }).catch(() => false);
}

async function retryAction(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
  label: string,
  execute: () => Promise<void>,
  options: { reloadOnFailure?: boolean } = {},
): Promise<void> {
  const attempts = 3;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await assertPageNotStopped(page);
    try {
      await execute();
      return;
    } catch (error) {
      lastError = error;
      if (isOAuthSessionInvalidError(error)) {
        throw error;
      }
      const cloudflareCleared = await waitForCloudflareClear(page, timeoutMs, logger, label).catch(() => false);
      if (cloudflareCleared) {
        continue;
      }
      logger?.warn("OAuth 操作失败，准备重试", {
        step: label,
        attempt,
        message: errorMessage(error),
      });
      await recordPageSnapshot(page, {
        label: "oauth-action-retry-failed",
        level: "warn",
        emoji: "🧾",
        message: "OAuth 操作重试前页面快照",
        bodyMaxLength: 1200,
        meta: {
          step: label,
          attempt,
          error: errorMessage(error),
        },
      }).catch(() => undefined);
      if (attempt < attempts && options.reloadOnFailure !== false) {
        await safeReload(page, timeoutMs, logger);
      }
    }
  }
  throw lastError ?? new Error(`OAuth 操作失败: ${label}`);
}

async function navigateWithRetry(
  page: AutomationPage,
  url: string,
  timeoutMs: number,
  logger: RunLogger,
  label: string,
): Promise<void> {
  const attempts = 3;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await assertPageNotStopped(page);
    try {
      await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: timeoutMs,
      });
      await waitForPageSettled(page, timeoutMs, {
        timeoutMs: 5000,
        postIdleDelayMs: resolveFlowDelayMs(page),
      });
      return;
    } catch (error) {
      lastError = error;
      logger?.warn("页面打开失败，准备重试", {
        step: label,
        url,
        attempt,
        message: errorMessage(error),
      });
      if (attempt < attempts) {
        if (await recoverNavigationWithFreshPage(page, error, logger, label)) {
          continue;
        }
        await safeReload(page, timeoutMs, logger);
      }
    }
  }
  throw lastError ?? new Error(`页面打开失败: ${label}`);
}

async function safeReload(page: AutomationPage, timeoutMs: number, logger: RunLogger): Promise<void> {
  await assertPageNotStopped(page);
  try {
    await page.reload({
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
    });
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: resolveFlowDelayMs(page),
    });
  } catch (error) {
    logger?.warn("页面刷新失败，继续重试", {
      message: errorMessage(error),
    });
  }
}

async function assertPageNotStopped(page: AutomationPage): Promise<void> {
  const assertNotStopped = page?.__assertNotStopped;
  if (typeof assertNotStopped === "function") {
    await assertNotStopped();
  }
}

async function delayWithPageStopCheck(page: AutomationPage, timeoutMs: number): Promise<void> {
  const totalMs = Math.max(0, Number(timeoutMs) || 0);
  const chunkMs = Math.min(250, Math.max(50, totalMs || 50));
  let remainingMs = totalMs;

  await assertPageNotStopped(page);
  while (remainingMs > 0) {
    const sleepMs = Math.min(chunkMs, remainingMs);
    await delay(sleepMs);
    remainingMs -= sleepMs;
    await assertPageNotStopped(page);
  }
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || "")
    : String(error || "");
}
