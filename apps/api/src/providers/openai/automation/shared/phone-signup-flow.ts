import {
  isCloudflareChallengePage,
  recordPageSnapshot,
  resolveFlowDelayMs,
  runGuardedPageAction,
  saveHtmlSnapshot,
  saveScreenshot,
  typeLikeHuman,
  waitForCloudflareClear,
  waitForPageSettled,
} from "../../../../registration/automation/browser.utils";
import { completeAboutYou, resolveOAuthPhoneInput, submitPrimaryAction, waitForOAuthPhoneCodeReady } from "./oauth-flow";
import { clickVerificationResendButton } from "../../../../registration/automation/verification-code";
import type { ActivationLease, SmsVerificationCode } from "../../../../registration/automation/sms/provider";
import {
  SmsCodeSendNotStartedError,
  SmsResendCooldownError,
  SmsVerificationCodeTimeoutError,
} from "../../../../registration/automation/sms/provider";
import type { AutomationIdentity, AutomationPage, RunLogger } from "../../../../registration/automation/automation.types";

const PHONE_SIGNUP_MAX_PHONE_ATTEMPTS = 3;
const PHONE_SIGNUP_BROWSER_RESTART_CODE = "phone_signup_browser_restart";
const PHONE_SIGNUP_PHONE_REPLACEMENT_RESTART_CODE = "phone_signup_phone_replacement_restart";
const PHONE_SIGNUP_FIRST_SMS_CODE_WAIT_TIMEOUT_MS = 180000;
const PHONE_SIGNUP_SMS_CODE_WAIT_TIMEOUT_MS = 240000;
const PHONE_SIGNUP_SMS_CODE_RESEND_INTERVAL_MS = 60000;
const PHONE_SIGNUP_SMS_CODE_MAX_RESEND_ATTEMPTS = 4;
const PHONE_SIGNUP_PASSWORD_TRANSITION_WAIT_MS = 90000;
const PHONE_SIGNUP_CODE_TRANSITION_WAIT_MS = 90000;
const PHONE_SIGNUP_COMPLETION_WAIT_MS = 90000;
const PHONE_SIGNUP_CLOUDFLARE_WAIT_MS = 60000;
const PHONE_SIGNUP_ENTRY_WAIT_MS = 90000;
const PHONE_SIGNUP_HOMEPAGE_READY_WAIT_MS = 90000;
const PHONE_SIGNUP_HOMEPAGE_LOAD_WAIT_SLICE_MS = 3000;
const PHONE_SIGNUP_HOMEPAGE_READY_STABLE_PASSES = 3;
const PHONE_SIGNUP_HOMEPAGE_READY_CHECK_INTERVAL_MS = 500;
const PHONE_SIGNUP_HOMEPAGE_CLOUDFLARE_OBSERVATION_MS = 5000;
const PHONE_SIGNUP_ENTRY_CHECK_INTERVAL_MS = 1000;
const PHONE_SIGNUP_ENTRY_RETRY_CLICK_INTERVAL_MS = 5000;
const PHONE_SIGNUP_PHONE_OPTION_WAIT_MS = 30000;
const PHONE_SIGNUP_BLANK_DIALOG_STABLE_MS = 2000;
const PHONE_SIGNUP_BLANK_DIALOG_REFRESH_THRESHOLD = 2;
const PHONE_SIGNUP_SUBMIT_RETRY_INTERVAL_MS = 5000;
const PHONE_SIGNUP_SUBMIT_MAX_RECLICK_ATTEMPTS = 3;
const PHONE_SIGNUP_LOGIN_PASSWORD_STABLE_PASSES = 3;
const PHONE_SIGNUP_LOGIN_PASSWORD_STABLE_MS = 10000;
const PHONE_SIGNUP_LOGIN_PASSWORD_CHECK_INTERVAL_MS = 500;
const PHONE_SIGNUP_CREATE_PASSWORD_STABLE_PASSES = 5;
const PHONE_SIGNUP_PASSWORD_RESPONSE_WAIT_MS = 10000;

const PHONE_ENTRY_TEXTS = [
  "使用电话号码继续",
  "使用手机号继续",
  "用电话号码继续",
  "用手机号继续",
  "continue with phone",
  "continue with phone number",
  "use phone number",
  "phone number",
  "电话号码继续",
  "手机号继续",
  "phone",
  "继续使用手机",
  "继续使用手机号",
  "继续使用电话号码",
  "手机",
  "手机号",
  "电话号码",
  "電話",
  "手機",
];
const PHONE_SUBMIT_TEXTS = [
  "continue with phone",
  "continue with phone number",
  "use phone number",
  "使用电话号码继续",
  "使用手机号继续",
  "用电话号码继续",
  "用手机号继续",
  "电话号码继续",
  "手机号继续",
  "继续使用手机",
  "继续使用手机号",
  "继续使用电话号码",
  "使用電話號碼繼續",
  "使用手機號碼繼續",
  "繼續使用電話號碼",
];
const MORE_OPTIONS_TEXTS = [
  "more options",
  "更多选项",
  "更多方式",
  "其他方式",
];
const SIGNUP_TEXTS = [
  "sign up",
  "create account",
  "log in or sign up",
  "免费注册",
  "注册",
  "登录或注册",
];
const COOKIE_BANNER_TEXTS = [
  "拒绝非必需",
  "全部接受",
  "Reject non-essential",
  "Accept all",
];
const PHONE_INPUT_SELECTORS = [
  "input#phoneNumberInput",
  "input[name='phoneNumberInput']",
  "input[name='phone_number']",
  "input[name='phoneNumber']",
  "input[name='phone']",
  "input[type='tel']",
  "input[autocomplete='tel']",
  "input#phone",
];
const PHONE_COUNTRY_SELECTORS = [
  "select[autocomplete='tel-country-code']",
  "select[aria-label*='国家']",
  "select[aria-label*='country' i]",
  "select",
];
const PASSWORD_INPUT_SELECTORS = [
  "input[name='new-password']",
  "input[name='password']",
  "input[type='password']",
];
const LOGIN_PASSWORD_INPUT_SELECTORS = [
  "input[name='current-password']",
  "input[autocomplete*='current-password']",
];
const PHONE_CODE_INPUT_SELECTORS = [
  "input[name='code']",
  "input[autocomplete='one-time-code']",
  "input[inputmode='numeric']",
  "input[aria-label*='验证码']",
  "input[aria-label*='code' i]",
  "input[placeholder*='验证码']",
  "input[placeholder*='code' i]",
];
const PHONE_ACCOUNT_EXISTS_PATTERNS = [
  "phone_account_already_exists",
  "an account associated with this phone number already exists",
  "an account linked to this phone number already exists",
  "an account already exists for this phone number",
  "incorrect phone number or password",
  "we've found a passkey or security key for your account",
  "continue with passkey",
  "you can't log in or sign up with this phone number",
  "use your email address or another method",
  "与此电话号码相关联的账户已存在",
  "与此手机号相关联的账户已存在",
  "与该电话号码相关联的账户已存在",
  "与该手机号相关联的账户已存在",
];
const PHONE_UNAVAILABLE_PATTERNS = [
  "phone_max_usage_exceeded",
  "phone_number_in_use",
  "already linked to the maximum number of accounts",
  "phone number is already in use",
  "phone number is already linked",
  "phone number is already registered",
  "phone number has already been used",
  "already associated with another account",
  "not eligible to be used",
  "cannot be used for verification",
  "此电话号码近期已被使用",
  "电话号码近期已被使用",
  "手机号近期已被使用",
  "该手机号已被使用",
  "号码已被使用",
  "手机号已注册",
  "已关联到可关联的最多账户",
  "最多账户",
];
const PHONE_INVALID_PATTERNS = [
  "phone number is not valid",
  "invalid phone number",
  "invalid phone",
  "not a valid phone",
  "phone_number_invalid",
  "电话号码无效",
  "手机号无效",
  "号码无效",
];
const PHONE_SEND_UNAVAILABLE_PATTERNS = [
  "无法向此电话号码发送文本消息",
  "无法向此手机号发送文本消息",
  "无法向此电话号码发送验证码",
  "请稍后重试或使用其他号码",
  "unable to send a text message to this phone number",
  "unable to send text message to this phone number",
  "cannot send a code to this phone number",
  "try again later or use a different phone number",
  "sms delivery failed",
  "sms delivery refused",
];
const PHONE_RATE_LIMIT_PATTERNS = [
  "你请求手机验证的次数过多",
  "请求手机验证的次数过多",
  "too many phone verification requests",
  "too many requests for phone verification",
  "too many verification requests",
  "rate limited",
];
const PHONE_CODE_INVALID_PATTERNS = [
  "验证码错误",
  "验证码无效",
  "代码错误",
  "invalid code",
  "incorrect code",
  "wrong code",
];
const PHONE_SIGNUP_ROUTE_ERROR_PATTERNS = [
  "oops, an error occurred",
  "route error",
  "invalid content type: text/html",
];

type SignupStepResult = {
  name: string;
  action: string;
  url: string;
  skipped: boolean;
};

type PhoneSignupPageErrorReason =
  | "phone_signup_route_error"
  | "phone_account_already_exists"
  | "phone_max_usage_exceeded"
  | "phone_number_used"
  | "phone_number_invalid"
  | "phone_code_send_unavailable"
  | "phone_verification_rate_limited"
  | "phone_code_invalid"
  | "";

type PhoneSignupPageError = {
  reason: PhoneSignupPageErrorReason;
  text: string;
};

type PhoneSignupRetryAction =
  | "restart-reuse-current-phone"
  | "restart-with-new-phone"
  | "retry-with-new-phone";

type PhoneSignupSubmitTarget = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  value: string;
  name: string;
  type: string;
  tagName: string;
  isExplicitSubmit: boolean;
  matchesFieldScope: boolean;
  reason: string;
};

type PhoneSignupBlankDialogCloseTarget = {
  x: number;
  y: number;
  width: number;
  height: number;
  ariaLabel: string;
  dialogWidth: number;
  dialogHeight: number;
};

type PhoneSignupEntryWaitResult = "ready" | "blank-dialog-recovered" | "not-ready";

type PhoneSignupHomepageControl =
  | "phone-input"
  | "phone-entry"
  | "more-options"
  | "signup-entry"
  | "none";

type PhoneSignupHomepageReadiness = {
  url: string;
  readyState: string;
  fontsLoaded: boolean;
  pendingStylesheetCount: number;
  pendingImageCount: number;
  resourcesReady: boolean;
  control: PhoneSignupHomepageControl;
  controlText: string;
  signature: string;
};

type PhoneSignupTextClickTarget = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  action: string;
  tagName: string;
};

export async function runChatgptPhoneSignupFlow({
  page,
  context,
  artifactsDir,
  timeoutMs,
  logger,
  stepResults,
}: {
  page: AutomationPage;
  context: AutomationIdentity;
  artifactsDir: string;
  timeoutMs: number;
  logger: RunLogger;
  stepResults: SignupStepResult[];
}): Promise<void> {
  const broker = context.smsActivationBroker;
  if (!broker) {
    throw new Error("ChatGPT 手机号优先注册需要启用 SMS provider");
  }
  if (!String(context.password || "").trim()) {
    throw new Error("ChatGPT 手机号优先注册需要可用密码");
  }

  let lastError: unknown = null;
  for (let phoneAttempt = 1; phoneAttempt <= PHONE_SIGNUP_MAX_PHONE_ATTEMPTS; phoneAttempt += 1) {
    const effectivePhoneAttempt = Math.max(
      1,
      Math.floor(Number(context.phoneSignupReplacementReplayCount || 0)) + phoneAttempt,
    );
    await ensurePhoneSignupEntry(page, timeoutMs, logger);
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: Math.min(1500, timeoutMs),
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
    await ensurePhoneSignupCloudflareCheckpoint(
      page,
      Date.now() + Math.max(timeoutMs, PHONE_SIGNUP_CLOUDFLARE_WAIT_MS),
      logger,
      "PhoneSignup 入口页提交前",
    );
    stepResults.push(createStepResult(page, `open-phone-signup-entry-${effectivePhoneAttempt}`, "navigate", false));
    await saveScreenshot(page, artifactsDir, effectivePhoneAttempt === 1
      ? "02-phone-signup-entry"
      : `02-phone-signup-entry-retry-${effectivePhoneAttempt}`);

    const lease = await acquirePhoneSignupLease(context);
    if (context.runId && context.email) {
      await broker.recordAttempt?.({
        runId: context.runId,
        email: context.email,
        activationId: lease.activationId,
        phoneNumber: lease.phoneNumber,
        round: lease.round,
      });
    }

    let smsCodeReceived = false;
    let phoneCodeAccepted = false;
    let attemptReleasedForOAuth = false;
    const phoneNumber = `+${String(lease.phoneNumber || "").replace(/^\+/, "")}`;

    try {
      logger?.action("手机号优先注册：开始提交手机号", {
        activationId: lease.activationId,
        phoneNumber: phoneNumber,
        isNewActivation: lease.isNewActivation,
        requestedAnotherSms: lease.requestedAnotherSms,
        round: lease.round,
        phoneAttempt: effectivePhoneAttempt,
        maxPhoneAttempts: PHONE_SIGNUP_MAX_PHONE_ATTEMPTS,
      });

      await fillSignupPhoneNumber(page, lease, timeoutMs, logger);
      stepResults.push(createStepResult(page, "fill-phone", "type", false));
      await clickSubmitExact(
        page,
        ["phone_number"],
        timeoutMs,
        logger,
        "Signup 手机号提交",
        PHONE_INPUT_SELECTORS,
      );
      stepResults.push(createStepResult(page, "submit-phone", "click", false));
      await waitForPhonePasswordStep(page, timeoutMs, logger, async () => {
        await clickSubmitExact(
          page,
          ["phone_number"],
          timeoutMs,
          logger,
          "Signup 手机号提交重试",
          PHONE_INPUT_SELECTORS,
        );
      });
      await saveScreenshot(page, artifactsDir, `03-phone-submitted-${effectivePhoneAttempt}`);

      await fillPasswordAndSubmit(page, context.password, timeoutMs, logger);
      stepResults.push(createStepResult(page, "fill-password", "type", false));
      stepResults.push(createStepResult(page, "submit-password-step", "click", false));
      await waitForPhoneCodeReadyAfterPassword(page, timeoutMs, logger);
      await saveScreenshot(page, artifactsDir, `04-phone-password-${effectivePhoneAttempt}`);

      const verification = await waitForPhoneSignupSmsCode({
        page,
        context,
        lease,
        timeoutMs,
        logger,
      });
      smsCodeReceived = true;
      context.verificationCode = verification.code;
      rememberPhoneSignupCredential(context, lease);
      await broker.releaseAttempt().catch(() => undefined);
      attemptReleasedForOAuth = true;
      logger?.mail("手机号优先注册：短信验证码已获取", {
        activationId: lease.activationId,
        phoneNumber: phoneNumber,
        source: verification.source,
        code: verification.code,
      });

      await fillPhoneVerificationCode(page, verification.code, timeoutMs, logger);
      stepResults.push(createStepResult(page, "fill-phone-code", "type", false));
      await clickSubmitExact(
        page,
        ["validate"],
        timeoutMs,
        logger,
        "Signup 手机验证码提交",
        PHONE_CODE_INPUT_SELECTORS,
      );
      stepResults.push(createStepResult(page, "submit-phone-code", "click", false));
      const transition = await waitForPhoneCodeSubmissionTransition(page, timeoutMs, logger);
      if (transition === "invalid") {
        throw new Error("手机号优先注册手机验证码提交未通过: invalid");
      }
      if (transition === "phone_unavailable") {
        const pageError = await readPhoneSignupPageError(page);
        throw new Error(`手机号优先注册手机号不可继续使用: ${pageError.text || page.url()}`);
      }

      phoneCodeAccepted = true;
      await saveScreenshot(page, artifactsDir, `05-phone-code-${effectivePhoneAttempt}`);

      await completeAboutYou({
        page,
        context,
        artifactsDir,
        timeoutMs,
        logger,
      });
      await waitForPhoneSignupCompletion(page, timeoutMs, logger);
      await saveScreenshot(page, artifactsDir, `06-phone-signup-complete-${effectivePhoneAttempt}`);
      logger?.success("手机号优先注册阶段已完成", {
        url: page.url(),
        activationId: lease.activationId,
        phoneNumber: phoneNumber,
      });
      return;
    } catch (error) {
      lastError = error;
      if (attemptReleasedForOAuth || phoneCodeAccepted) {
        throw error;
      }

      await recordPhoneSignupFailureEvidence(page, artifactsDir, effectivePhoneAttempt, error).catch(() => undefined);

      const retryAction = await handleRetryablePhoneSignupError({
        page,
        context,
        lease,
        error,
        smsCodeReceived,
        allowPhoneReplacementRetry: !smsCodeReceived && effectivePhoneAttempt < PHONE_SIGNUP_MAX_PHONE_ATTEMPTS,
        logger,
      });
      if (retryAction === "retry-with-new-phone") {
        const recovered = await recoverPhoneSignupEntryForReplacement(page, timeoutMs, logger);
        if (recovered) {
          continue;
        }
        throw createPhoneSignupBrowserRestartError(error, "restart-with-new-phone");
      }
      if (retryAction) {
        // 仅页面本身不可恢复时重启浏览器；换号优先保留当前会话。
        throw createPhoneSignupBrowserRestartError(error, retryAction);
      }

      throw error;
    }
  }

  throw lastError ?? new Error("手机号优先注册失败");
}

async function recoverPhoneSignupEntryForReplacement(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
): Promise<boolean> {
  const entryUrl = "https://chatgpt.com/";
  logger?.info("手机号优先注册：当前浏览器回到入口后换号", {
    fromUrl: page.url(),
    entryUrl,
  });

  try {
    await assertPageNotStopped(page);
    await page.goto(entryUrl, {
      waitUntil: "domcontentloaded",
      timeout: Math.max(timeoutMs, PHONE_SIGNUP_ENTRY_WAIT_MS),
    });
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: Math.min(1500, timeoutMs),
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
    await ensurePhoneSignupEntry(page, timeoutMs, logger);
    logger?.success("手机号优先注册：当前浏览器入口已恢复，继续换号", {
      url: page.url(),
    });
    return true;
  } catch (recoveryError) {
    logger?.warn("手机号优先注册：当前浏览器入口恢复失败，改为重启浏览器换号", {
      fromUrl: page.url(),
      entryUrl,
      message: errorMessage(recoveryError),
    });
    return false;
  }
}

async function acquirePhoneSignupLease(context: AutomationIdentity): Promise<ActivationLease> {
  const broker = context.smsActivationBroker;
  if (!broker) {
    throw new Error("ChatGPT 手机号优先注册需要启用 SMS provider");
  }
  const reservedLease = context.reservedSmsActivation ?? null;
  if (reservedLease) {
    context.reservedSmsActivation = null;
    return reservedLease;
  }
  return broker.getActivation();
}

async function ensurePhoneSignupEntry(page: AutomationPage, timeoutMs: number, logger: RunLogger): Promise<void> {
  const initialDeadline = Date.now() + Math.max(timeoutMs, PHONE_SIGNUP_ENTRY_WAIT_MS);
  const maximumDeadline = initialDeadline + PHONE_SIGNUP_PHONE_OPTION_WAIT_MS * PHONE_SIGNUP_BLANK_DIALOG_REFRESH_THRESHOLD;
  let deadline = initialDeadline;
  let lastEntryOpenAttemptAt = 0;
  let blankDialogRecoveryCount = 0;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const homepageReadiness = await waitForPhoneSignupHomepageReady(page, deadline, logger);
    if (!homepageReadiness) {
      break;
    }

    // readiness 返回后再次检查，防止 CF 在最后一轮资源探测与点击之间重新出现。
    if (await ensurePhoneSignupCloudflareCheckpoint(page, deadline, logger, "PhoneSignup 入口页")) {
      continue;
    }

    if (
      homepageReadiness.control === "phone-input"
      && await hasVisibleSelector(page, PHONE_INPUT_SELECTORS)
    ) {
      return;
    }

    if (await dismissCookieBanner(page).catch(() => false)) {
      // Cookie banner 会改变弹窗位置，重新做一轮稳定性确认后再点击注册入口。
      await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
      continue;
    }

    let waitResult: PhoneSignupEntryWaitResult | null = null;
    if (homepageReadiness.control === "phone-entry") {
      waitResult = await waitForPhoneEntryOption(page, deadline, logger);
    }

    if (homepageReadiness.control === "more-options") {
      const clickedMoreOptions = await clickByTextPatterns(page, MORE_OPTIONS_TEXTS, logger).catch(() => false);
      if (clickedMoreOptions) {
        waitResult = await waitForPhoneEntryOption(page, deadline, logger);
      }
    }

    const canRetryEntryClick = lastEntryOpenAttemptAt <= 0
      || Date.now() - lastEntryOpenAttemptAt >= Math.min(timeoutMs, PHONE_SIGNUP_ENTRY_RETRY_CLICK_INTERVAL_MS);
    if (!waitResult && homepageReadiness.control === "signup-entry" && canRetryEntryClick) {
      const clickedSignupEntry = await clickByTextPatterns(page, SIGNUP_TEXTS, logger).catch(() => false);
      if (clickedSignupEntry) {
        lastEntryOpenAttemptAt = Date.now();
        waitResult = await waitForPhoneEntryOption(page, deadline, logger);
      }
    }

    if (waitResult === "ready") {
      return;
    }
    if (waitResult === "blank-dialog-recovered") {
      blankDialogRecoveryCount += 1;
      lastEntryOpenAttemptAt = 0;
      deadline = Math.min(
        maximumDeadline,
        Math.max(deadline, Date.now() + PHONE_SIGNUP_PHONE_OPTION_WAIT_MS),
      );
      if (blankDialogRecoveryCount >= PHONE_SIGNUP_BLANK_DIALOG_REFRESH_THRESHOLD) {
        await reloadPhoneSignupEntryPage(page, deadline, logger);
        blankDialogRecoveryCount = 0;
      }
      continue;
    }

    await delayWithPageStopCheck(
      page,
      Math.min(
        PHONE_SIGNUP_ENTRY_CHECK_INTERVAL_MS,
        Math.max(40, deadline - Date.now()),
      ),
    );
  }

  const body = await readPageText(page, 500).catch(() => "");
  await recordPageSnapshot(page, {
    label: "phone-signup-entry-missing",
    level: "error",
    emoji: "📵",
    message: "手机号优先注册入口不可达",
    meta: {
      url: page.url(),
      body,
    },
  }).catch(() => undefined);
  throw new Error(`手机号优先注册入口不可达: ${page.url()}`);
}

async function waitForPhoneSignupHomepageReady(
  page: AutomationPage,
  deadline: number,
  logger: RunLogger,
): Promise<PhoneSignupHomepageReadiness | null> {
  const readyDeadline = Math.min(
    deadline,
    Date.now() + PHONE_SIGNUP_HOMEPAGE_READY_WAIT_MS,
  );
  let stablePasses = 0;
  let lastSignature = "";
  let lastSnapshot: PhoneSignupHomepageReadiness | null = null;
  let lastDiagnosticKey = "";
  let loadStateUrl = "";
  let loadStateConfirmed = false;
  let stableSince = 0;
  let cloudflareObservationLogged = false;

  logger?.wait("手机号优先注册：等待首页资源与表单入口稳定", {
    timeoutMs: Math.max(0, readyDeadline - Date.now()),
    url: page.url(),
    requiredStablePasses: PHONE_SIGNUP_HOMEPAGE_READY_STABLE_PASSES,
    cloudflareObservationMs: PHONE_SIGNUP_HOMEPAGE_CLOUDFLARE_OBSERVATION_MS,
  });

  while (Date.now() < readyDeadline) {
    await assertPageNotStopped(page);
    const currentUrl = page.url();
    if (currentUrl !== loadStateUrl) {
      loadStateUrl = currentUrl;
      loadStateConfirmed = false;
      stablePasses = 0;
      lastSignature = "";
      stableSince = 0;
      cloudflareObservationLogged = false;
    }

    if (await ensurePhoneSignupCloudflareCheckpoint(page, readyDeadline, logger, "PhoneSignup 首页资源")) {
      // CF 放行可能会替换整棵 DOM；之前的可见控件不能沿用。
      stablePasses = 0;
      lastSignature = "";
      loadStateUrl = "";
      loadStateConfirmed = false;
      stableSince = 0;
      cloudflareObservationLogged = false;
      continue;
    }

    if (!loadStateConfirmed && typeof page.waitForLoadState === "function") {
      const loadWaitMs = Math.min(
        PHONE_SIGNUP_HOMEPAGE_LOAD_WAIT_SLICE_MS,
        Math.max(40, readyDeadline - Date.now()),
      );
      if (loadWaitMs > 0) {
        loadStateConfirmed = await page.waitForLoadState("load", {
          timeout: loadWaitMs,
        }).then(() => true).catch(() => false);
      }
    }

    const snapshot = await readPhoneSignupHomepageReadiness(page);
    lastSnapshot = snapshot;
    const signature = snapshot.signature;
    if (snapshot.resourcesReady && snapshot.control !== "none" && signature) {
      if (signature === lastSignature) {
        stablePasses += 1;
      } else {
        stablePasses = 1;
        stableSince = Date.now();
        cloudflareObservationLogged = false;
      }
      lastSignature = signature;
      const stableForMs = stableSince > 0 ? Date.now() - stableSince : 0;
      const cloudflareObservationComplete = stableForMs >= PHONE_SIGNUP_HOMEPAGE_CLOUDFLARE_OBSERVATION_MS;
      if (
        stablePasses >= PHONE_SIGNUP_HOMEPAGE_READY_STABLE_PASSES
        && cloudflareObservationComplete
      ) {
        logger?.success("手机号优先注册：首页资源与表单入口已稳定", {
          url: snapshot.url,
          control: snapshot.control,
          controlText: snapshot.controlText,
          readyState: snapshot.readyState,
          pendingStylesheetCount: snapshot.pendingStylesheetCount,
          pendingImageCount: snapshot.pendingImageCount,
          stablePasses,
          stableForMs,
          cloudflareObservationMs: PHONE_SIGNUP_HOMEPAGE_CLOUDFLARE_OBSERVATION_MS,
        });
        return snapshot;
      }
      if (
        stablePasses >= PHONE_SIGNUP_HOMEPAGE_READY_STABLE_PASSES
        && !cloudflareObservationComplete
        && !cloudflareObservationLogged
      ) {
        cloudflareObservationLogged = true;
        logger?.wait("手机号优先注册：首页表单已稳定，继续观察迟到的 Cloudflare 验证", {
          url: snapshot.url,
          stablePasses,
          stableForMs,
          remainingMs: Math.max(0, PHONE_SIGNUP_HOMEPAGE_CLOUDFLARE_OBSERVATION_MS - stableForMs),
        });
      }
    } else {
      stablePasses = 0;
      lastSignature = "";
      stableSince = 0;
      cloudflareObservationLogged = false;
    }

    const diagnosticKey = [
      snapshot.readyState,
      snapshot.fontsLoaded ? "fonts-loaded" : "fonts-loading",
      snapshot.pendingStylesheetCount,
      snapshot.pendingImageCount,
      snapshot.control,
      snapshot.controlText,
    ].join("|");
    if (diagnosticKey !== lastDiagnosticKey) {
      lastDiagnosticKey = diagnosticKey;
      logger?.wait("手机号优先注册：首页仍在加载或入口仍在抖动", {
        url: snapshot.url,
        readyState: snapshot.readyState,
        fontsLoaded: snapshot.fontsLoaded,
        pendingStylesheetCount: snapshot.pendingStylesheetCount,
        pendingImageCount: snapshot.pendingImageCount,
        control: snapshot.control,
        controlText: snapshot.controlText,
        stablePasses,
      });
    }

    await delayWithPageStopCheck(
      page,
      Math.min(
        resolvePhoneSignupHomepageCheckIntervalMs(page),
        Math.max(40, readyDeadline - Date.now()),
      ),
    );
  }

  logger?.warn("手机号优先注册：首页资源或表单入口未在独立等待窗口内稳定", {
    url: page.url(),
    timeoutMs: PHONE_SIGNUP_HOMEPAGE_READY_WAIT_MS,
    lastSnapshot,
  });
  return null;
}

async function readPhoneSignupHomepageReadiness(
  page: AutomationPage,
): Promise<PhoneSignupHomepageReadiness> {
  return page.evaluate((payload: {
    phoneInputSelectors: string[];
    phoneEntryPatterns: string[];
    moreOptionsPatterns: string[];
    signupPatterns: string[];
  }): PhoneSignupHomepageReadiness => {
    const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const style = window.getComputedStyle(target);
      const rect = target.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && style.opacity !== "0"
        && rect.width > 0
        && rect.height > 0;
    };
    const isEnabled = (element: Element) => {
      const target = element as HTMLButtonElement | HTMLInputElement | HTMLSelectElement;
      return !target.disabled && normalize(target.getAttribute("aria-disabled")) !== "true";
    };
    const controlDescription = (element: Element, control: PhoneSignupHomepageControl) => {
      const rect = element.getBoundingClientRect();
      const text = normalize([
        element.textContent,
        element.getAttribute("aria-label"),
        element.getAttribute("title"),
      ].filter(Boolean).join(" "));
      return {
        control,
        text,
        signature: [
          window.location.href,
          control,
          text,
          Math.round(rect.left),
          Math.round(rect.top),
          Math.round(rect.width),
          Math.round(rect.height),
        ].join("|"),
      };
    };
    const findInput = () => {
      for (const selector of payload.phoneInputSelectors) {
        const element = document.querySelector(selector);
        if (element && isVisible(element) && isEnabled(element)) {
          return controlDescription(element, "phone-input");
        }
      }
      return null;
    };
    const findTextControl = (patterns: string[], control: Exclude<PhoneSignupHomepageControl, "phone-input" | "none">) => {
      const normalizedPatterns = patterns.map(normalize).filter(Boolean);
      const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], [role='link'], label"))
        .filter(element => isVisible(element) && isEnabled(element))
        .map((element) => {
          const text = normalize([
            element.textContent,
            element.getAttribute("aria-label"),
            element.getAttribute("title"),
          ].filter(Boolean).join(" "));
          const matchedPattern = normalizedPatterns.find(pattern => text === pattern)
            || normalizedPatterns.find(pattern => text.startsWith(`${pattern} `))
            || normalizedPatterns.find(pattern => text.includes(pattern))
            || "";
          const action = normalize(element.getAttribute("data-mobile-auth-entry-action"));
          const score = action === "signup" && normalizedPatterns.some(pattern => pattern.includes("sign up") || pattern.includes("注册"))
            ? -100
            : text === matchedPattern
              ? 0
              : text.startsWith(`${matchedPattern} `)
                ? 10
                : 20;
          return { element, text, matchedPattern, score };
        })
        .filter(candidate => Boolean(candidate.matchedPattern))
        .sort((left, right) => left.score - right.score);
      return candidates[0] ? controlDescription(candidates[0].element, control) : null;
    };

    const input = findInput();
    const phoneEntry = findTextControl(payload.phoneEntryPatterns, "phone-entry");
    const moreOptions = findTextControl(payload.moreOptionsPatterns, "more-options");
    const signupEntry = findTextControl(payload.signupPatterns, "signup-entry");
    const selected = input || phoneEntry || moreOptions || signupEntry;
    const readyState = String(document.readyState || "");
    const fontsLoaded = !document.fonts || document.fonts.status === "loaded";
    const pendingStylesheetCount = Array.from(document.querySelectorAll("link[rel~='stylesheet']"))
      .filter((element) => {
        const link = element as HTMLLinkElement;
        if (link.disabled || (link.media && !window.matchMedia(link.media).matches)) {
          return false;
        }
        return !link.sheet;
      }).length;
    const pendingImageCount = Array.from(document.images)
      .filter((image) => image.getAttribute("loading")?.toLowerCase() !== "lazy" && !image.complete)
      .length;
    const resourcesReady = readyState === "complete"
      && fontsLoaded
      && pendingStylesheetCount === 0
      && pendingImageCount === 0;
    return {
      url: window.location.href,
      readyState,
      fontsLoaded,
      pendingStylesheetCount,
      pendingImageCount,
      resourcesReady,
      control: selected?.control || "none",
      controlText: selected?.text || "",
      signature: selected?.signature || "",
    };
  }, {
    phoneInputSelectors: PHONE_INPUT_SELECTORS,
    phoneEntryPatterns: PHONE_ENTRY_TEXTS,
    moreOptionsPatterns: MORE_OPTIONS_TEXTS,
    signupPatterns: SIGNUP_TEXTS,
  }).catch(() => ({
    url: page.url(),
    readyState: "",
    fontsLoaded: false,
    pendingStylesheetCount: Number.MAX_SAFE_INTEGER,
    pendingImageCount: Number.MAX_SAFE_INTEGER,
    resourcesReady: false,
    control: "none" as const,
    controlText: "",
    signature: "",
  }));
}

async function waitForPhoneEntryOption(
  page: AutomationPage,
  deadline: number,
  logger: RunLogger,
): Promise<PhoneSignupEntryWaitResult> {
  const transitionDeadline = Math.min(deadline, Date.now() + PHONE_SIGNUP_PHONE_OPTION_WAIT_MS);
  let blankDialogObservedAt = 0;
  let stablePhoneInputPasses = 0;
  let stablePhoneEntryPasses = 0;
  let lastPhoneEntrySignature = "";
  while (Date.now() < transitionDeadline) {
    await assertPageNotStopped(page);
    if (await ensurePhoneSignupCloudflareCheckpoint(page, transitionDeadline, logger, "PhoneSignup 手机号入口选项")) {
      stablePhoneInputPasses = 0;
      stablePhoneEntryPasses = 0;
      lastPhoneEntrySignature = "";
      continue;
    }
    if (await hasVisibleSelector(page, PHONE_INPUT_SELECTORS)) {
      stablePhoneInputPasses += 1;
      if (stablePhoneInputPasses >= PHONE_SIGNUP_HOMEPAGE_READY_STABLE_PASSES) {
        return "ready";
      }
    } else {
      stablePhoneInputPasses = 0;
    }

    const phoneEntryTarget = await resolvePhoneSignupTextClickTarget(page, PHONE_ENTRY_TEXTS);
    if (phoneEntryTarget) {
      const signature = [
        phoneEntryTarget.text,
        Math.round(phoneEntryTarget.x),
        Math.round(phoneEntryTarget.y),
        Math.round(phoneEntryTarget.width),
        Math.round(phoneEntryTarget.height),
      ].join("|");
      stablePhoneEntryPasses = signature === lastPhoneEntrySignature
        ? stablePhoneEntryPasses + 1
        : 1;
      lastPhoneEntrySignature = signature;
      if (stablePhoneEntryPasses >= PHONE_SIGNUP_HOMEPAGE_READY_STABLE_PASSES) {
        if (await clickPhoneEntryOption(page, transitionDeadline, logger)) {
          stablePhoneInputPasses = 1;
          stablePhoneEntryPasses = 0;
          lastPhoneEntrySignature = "";
          blankDialogObservedAt = 0;
          await delayWithPageStopCheck(page, resolvePhoneSignupHomepageCheckIntervalMs(page));
          continue;
        }
        stablePhoneEntryPasses = 0;
        lastPhoneEntrySignature = "";
      }
    } else {
      stablePhoneEntryPasses = 0;
      lastPhoneEntrySignature = "";
    }

    const blankDialogTarget = await resolveBlankPhoneSignupDialogCloseTarget(page);
    if (blankDialogTarget) {
      if (blankDialogObservedAt <= 0) {
        blankDialogObservedAt = Date.now();
        logger?.warn("手机号优先注册：登录弹窗内容为空，等待页面短暂渲染", {
          dialogWidth: Math.round(blankDialogTarget.dialogWidth),
          dialogHeight: Math.round(blankDialogTarget.dialogHeight),
          url: page.url(),
        });
      } else if (Date.now() - blankDialogObservedAt >= PHONE_SIGNUP_BLANK_DIALOG_STABLE_MS) {
        if (await closeBlankPhoneSignupDialog(page, logger, blankDialogTarget)) {
          return "blank-dialog-recovered";
        }
        blankDialogObservedAt = Date.now();
      }
    } else {
      blankDialogObservedAt = 0;
    }
    await delayWithPageStopCheck(
      page,
      Math.min(
        PHONE_SIGNUP_ENTRY_CHECK_INTERVAL_MS,
        resolvePhoneSignupHomepageCheckIntervalMs(page),
        Math.max(40, transitionDeadline - Date.now()),
      ),
    );
  }
  return "not-ready";
}

async function resolveBlankPhoneSignupDialogCloseTarget(
  page: AutomationPage,
): Promise<PhoneSignupBlankDialogCloseTarget | null> {
  return page.evaluate((): PhoneSignupBlankDialogCloseTarget | null => {
    const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const style = window.getComputedStyle(target);
      const rect = target.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && style.opacity !== "0"
        && rect.width > 0
        && rect.height > 0;
    };
    const readControlText = (element: Element) => normalize([
      element.textContent,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
    ].filter(Boolean).join(" "));
    const isCloseControl = (element: Element) => {
      const text = readControlText(element);
      return ["close", "dismiss", "关闭", "關閉", "×", "✕", "✖", "x"].some(pattern => (
        text === pattern || text.startsWith(`${pattern} `)
      ));
    };

    const viewportWidth = Math.max(window.innerWidth, document.documentElement.clientWidth);
    const viewportHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
    const dialogs = Array.from(document.querySelectorAll("dialog, [role='dialog'], [aria-modal='true']"));
    for (const dialog of dialogs) {
      if (!isVisible(dialog)) {
        continue;
      }

      const dialogRect = dialog.getBoundingClientRect();
      const dialogCenterX = dialogRect.left + dialogRect.width / 2;
      const dialogCenterY = dialogRect.top + dialogRect.height / 2;
      const isCenteredDialog = Math.abs(dialogCenterX - viewportWidth / 2) <= viewportWidth * 0.35
        && Math.abs(dialogCenterY - viewportHeight / 2) <= viewportHeight * 0.35;
      if (!isCenteredDialog || dialogRect.width < 180 || dialogRect.height < 32) {
        continue;
      }

      const controls = Array.from(dialog.querySelectorAll("button, a, [role='button'], [role='link']"))
        .filter(isVisible);
      const explicitCloseControl = controls.find(isCloseControl);
      const closeControl = explicitCloseControl ?? (controls.length === 1 ? controls[0] : null);
      if (!closeControl) {
        continue;
      }

      const visibleFields = Array.from(dialog.querySelectorAll("input, textarea, select"))
        .filter(isVisible);
      const nonCloseControls = controls.filter(control => control !== closeControl);
      const dialogText = normalize((dialog as HTMLElement).innerText);
      const closeOnlyText = !dialogText
        || ["close", "dismiss", "关闭", "關閉", "×", "✕", "✖", "x"].includes(dialogText);
      if (!closeOnlyText || visibleFields.length > 0 || nonCloseControls.length > 0) {
        continue;
      }

      const closeRect = closeControl.getBoundingClientRect();
      return {
        x: closeRect.left + closeRect.width / 2,
        y: closeRect.top + closeRect.height / 2,
        width: closeRect.width,
        height: closeRect.height,
        ariaLabel: String(closeControl.getAttribute("aria-label") || closeControl.textContent || "").trim(),
        dialogWidth: dialogRect.width,
        dialogHeight: dialogRect.height,
      };
    }
    return null;
  }).catch(() => null);
}

async function closeBlankPhoneSignupDialog(
  page: AutomationPage,
  logger: RunLogger,
  resolvedTarget?: PhoneSignupBlankDialogCloseTarget,
): Promise<boolean> {
  await assertPageNotStopped(page);
  const target = resolvedTarget ?? await resolveBlankPhoneSignupDialogCloseTarget(page);
  if (!target) {
    return false;
  }

  let clicked = false;
  if (typeof page.mouse?.click === "function") {
    try {
      await page.mouse.click(target.x, target.y, {
        delay: Math.max(20, Math.min(120, Math.round(resolveFlowDelayMs(page) / 2))),
      });
      clicked = true;
    } catch (error) {
      logger?.warn("手机号优先注册：空白登录弹窗关闭按钮鼠标点击失败，回退到 DOM click", {
        message: errorMessage(error),
        url: page.url(),
      });
    }
  }

  if (!clicked) {
    clicked = await page.evaluate((target: PhoneSignupBlankDialogCloseTarget) => {
      const isVisible = (element: Element) => {
        const htmlElement = element as HTMLElement;
        const style = window.getComputedStyle(htmlElement);
        const rect = htmlElement.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
      };
      const controls = Array.from(document.querySelectorAll(
        "dialog button, dialog [role='button'], [role='dialog'] button, [role='dialog'] [role='button'], [aria-modal='true'] button, [aria-modal='true'] [role='button']",
      ));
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

  if (!clicked) {
    return false;
  }

  logger?.warn("手机号优先注册：空白登录弹窗已关闭，准备重新打开注册入口", {
    closeLabel: target.ariaLabel,
    dialogWidth: Math.round(target.dialogWidth),
    dialogHeight: Math.round(target.dialogHeight),
    url: page.url(),
  });
  await waitForPageSettled(page, 3000, {
    timeoutMs: 3000,
    postIdleDelayMs: resolveFlowDelayMs(page),
  }).catch(() => undefined);
  return true;
}

async function reloadPhoneSignupEntryPage(
  page: AutomationPage,
  deadline: number,
  logger: RunLogger,
): Promise<void> {
  await assertPageNotStopped(page);
  const timeoutMs = Math.min(
    PHONE_SIGNUP_PHONE_OPTION_WAIT_MS,
    Math.max(1000, deadline - Date.now()),
  );
  logger?.warn("手机号优先注册：登录弹窗连续空白，刷新首页后重试", {
    url: page.url(),
  });
  try {
    await page.reload({
      waitUntil: "load",
      timeout: timeoutMs,
    });
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: Math.min(5000, timeoutMs),
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
  } catch (error) {
    logger?.warn("手机号优先注册：首页刷新失败，继续尝试重新打开入口", {
      message: errorMessage(error),
      url: page.url(),
    });
  }
}

async function clickPhoneEntryOption(page: AutomationPage, deadline: number, logger: RunLogger): Promise<boolean> {
  if (await hasVisibleSelector(page, PHONE_INPUT_SELECTORS)) {
    return true;
  }
  const clicked = await clickByTextPatterns(page, PHONE_ENTRY_TEXTS, logger).catch(() => false);
  if (!clicked) {
    return false;
  }
  return waitForPhoneInput(
    page,
    Math.min(PHONE_SIGNUP_PHONE_OPTION_WAIT_MS, Math.max(40, deadline - Date.now())),
    logger,
    "PhoneSignup 手机号输入页",
  );
}

async function fillSignupPhoneNumber(
  page: AutomationPage,
  lease: ActivationLease,
  timeoutMs: number,
  logger: RunLogger,
): Promise<void> {
  const phoneNumber = `+${String(lease.phoneNumber || "").replace(/^\+/, "")}`;
  const phoneInput = resolveOAuthPhoneInput(phoneNumber, {
    countryIso: lease.countryIso,
    countryDialCode: lease.countryDialCode,
  });
  const selectedCountry = phoneInput.countryCode
    ? await selectPhoneSignupCountry(page, phoneInput.countryCode)
    : false;
  const value = selectedCountry ? phoneInput.localNumber : phoneInput.fullNumber;
  logger?.info("手机号优先注册手机号填写参数已解析", {
    countryCode: phoneInput.countryCode || null,
    selectedCountry,
    valueLength: value.length,
  });
  await fillPhoneSignupInput(page, value, timeoutMs, logger);
  const synced = await syncPhoneSignupPhoneNumber(page, phoneInput);
  logger?.info("手机号优先注册隐藏手机号同步完成", {
    expected: phoneInput.fullNumber,
    synced,
  });
}

async function fillPhoneSignupInput(
  page: AutomationPage,
  value: string,
  timeoutMs: number,
  logger: RunLogger,
): Promise<string> {
  const selector = await findFirstVisibleSelector(page, PHONE_INPUT_SELECTORS, timeoutMs, logger, "PhoneSignup 手机号输入框");
  if (!selector) {
    throw new Error(`手机号优先注册未找到手机号输入框: ${PHONE_INPUT_SELECTORS.join(" | ")}`);
  }
  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await typeLikeHuman(page, selector, value, timeoutMs, {
        charDelayMs: Math.max(20, Math.round(resolveFlowDelayMs(page) / 4)),
        postTypeDelayMs: resolveFlowDelayMs(page),
      });
    },
    {
      logger,
      label: "PhoneSignup 手机号输入",
      preSettleMs: 300,
      postSettleMs: 500,
    },
  );
  return selector;
}

async function selectPhoneSignupCountry(page: AutomationPage, countryCode: string): Promise<boolean> {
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

    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select), "value");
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
    selectors: PHONE_COUNTRY_SELECTORS,
    countryCode: normalizedCountryCode,
  }).catch(() => false);
}

async function syncPhoneSignupPhoneNumber(
  page: AutomationPage,
  phoneInput: ReturnType<typeof resolveOAuthPhoneInput>,
): Promise<boolean> {
  return page.evaluate((input: ReturnType<typeof resolveOAuthPhoneInput>) => {
    const setNativeValue = (element: HTMLInputElement, value: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      if (descriptor?.set) {
        descriptor.set.call(element, value);
      } else {
        element.value = value;
      }
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const { countryCode, fullNumber, localNumber } = input;
    const hidden = document.querySelector<HTMLInputElement>("input[name='phoneNumber'][type='hidden']");
    if (hidden) {
      setNativeValue(hidden, fullNumber);
    }

    const visibleValue = countryCode ? localNumber : fullNumber;
    const candidates = Array.from(document.querySelectorAll<HTMLInputElement>([
      "input#phoneNumberInput",
      "input[name='phoneNumberInput']",
      "input[type='tel']",
      "input[autocomplete='tel']",
      "input[name='phone_number']",
      "input[name='phoneNumber']",
      "input[name='phone']",
      "input#phone",
    ].join(",")));
    for (const candidate of candidates) {
      setNativeValue(candidate, visibleValue);
    }

    return !hidden || String(hidden.value || "") === fullNumber;
  }, phoneInput).catch(() => false);
}

async function waitForPhonePasswordStep(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
  retrySubmit?: () => Promise<void>,
): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, PHONE_SIGNUP_PASSWORD_TRANSITION_WAIT_MS);
  let nextSubmitRetryAt = Date.now() + PHONE_SIGNUP_SUBMIT_RETRY_INTERVAL_MS;
  let submitRetryAttempts = 0;
  let loginPasswordStablePasses = 0;
  let loginPasswordStableSince = 0;
  let createPasswordStablePasses = 0;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const pageError = await readPhoneSignupPageError(page);
    if (pageError.reason) {
      throw new Error(`手机号优先注册手机号提交失败: ${pageError.reason}: ${pageError.text}`);
    }
    const currentUrl = page.url();
    if (currentUrl.includes("/log-in/password")) {
      createPasswordStablePasses = 0;
      const currentPasswordVisible = await hasVisibleSelector(page, LOGIN_PASSWORD_INPUT_SELECTORS)
        || await hasVisibleSelector(page, PASSWORD_INPUT_SELECTORS);
      if (loginPasswordStableSince === 0) {
        loginPasswordStableSince = Date.now();
      }
      loginPasswordStablePasses += 1;
      if (loginPasswordStablePasses === 1) {
        logger?.wait("Cloudflare 放行后进入手机号登录密码页，等待稳定确认", {
          requiredStablePasses: PHONE_SIGNUP_LOGIN_PASSWORD_STABLE_PASSES,
          requiredStableMs: PHONE_SIGNUP_LOGIN_PASSWORD_STABLE_MS,
          passwordVisible: currentPasswordVisible,
          url: currentUrl,
        });
      }
      if (
        loginPasswordStablePasses >= PHONE_SIGNUP_LOGIN_PASSWORD_STABLE_PASSES
        && Date.now() - loginPasswordStableSince >= PHONE_SIGNUP_LOGIN_PASSWORD_STABLE_MS
      ) {
        await waitForPageSettled(page, timeoutMs, {
          timeoutMs: Math.min(5000, timeoutMs),
          postIdleDelayMs: Math.max(500, resolveFlowDelayMs(page)),
        }).catch(() => undefined);
        const confirmedUrl = page.url();
        if (
          confirmedUrl.includes("/log-in/password")
          && await hasVisibleSelector(page, LOGIN_PASSWORD_INPUT_SELECTORS)
        ) {
          throw new Error(`手机号优先注册手机号提交失败: phone_account_already_exists: ${confirmedUrl}`);
        }
        loginPasswordStablePasses = 0;
        loginPasswordStableSince = 0;
      }
      await delayWithPageStopCheck(page, Math.max(
        PHONE_SIGNUP_LOGIN_PASSWORD_CHECK_INTERVAL_MS,
        resolveFlowDelayMs(page),
      ));
      continue;
    }
    loginPasswordStablePasses = 0;
    loginPasswordStableSince = 0;
    const createPasswordVisible = await hasVisibleSelector(page, PASSWORD_INPUT_SELECTORS);
    if (currentUrl.includes("/create-account/password") && createPasswordVisible) {
      createPasswordStablePasses += 1;
      if (createPasswordStablePasses === 1) {
        logger?.wait("手机号优先注册已进入创建密码页，等待路由与表单稳定", {
          requiredStablePasses: PHONE_SIGNUP_CREATE_PASSWORD_STABLE_PASSES,
          url: currentUrl,
        });
      }
      if (createPasswordStablePasses >= PHONE_SIGNUP_CREATE_PASSWORD_STABLE_PASSES) {
        await waitForPageSettled(page, timeoutMs, {
          timeoutMs: Math.min(5000, timeoutMs),
          postIdleDelayMs: Math.max(500, resolveFlowDelayMs(page)),
        }).catch(() => undefined);
        const confirmedUrl = page.url();
        if (
          confirmedUrl.includes("/create-account/password")
          && await hasVisibleSelector(page, PASSWORD_INPUT_SELECTORS)
        ) {
          logger?.success("手机号优先注册创建密码页已稳定", {
            stablePasses: createPasswordStablePasses,
            url: confirmedUrl,
          });
          return;
        }
        createPasswordStablePasses = 0;
      }
      await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
      continue;
    }
    createPasswordStablePasses = 0;
    if (await ensurePhoneSignupCloudflareCheckpoint(page, deadline, logger, "PhoneSignup 创建密码页")) {
      continue;
    }
    if (
      retrySubmit
      && submitRetryAttempts < PHONE_SIGNUP_SUBMIT_MAX_RECLICK_ATTEMPTS
      && Date.now() >= nextSubmitRetryAt
      && await hasVisibleSelector(page, PHONE_INPUT_SELECTORS)
    ) {
      submitRetryAttempts += 1;
      logger?.warn("手机号提交后仍停留在手机号页，重试点击继续", {
        retryAttempt: submitRetryAttempts,
        maxRetryAttempts: PHONE_SIGNUP_SUBMIT_MAX_RECLICK_ATTEMPTS,
        url: page.url(),
      });
      await retrySubmit().catch((error) => {
        logger?.warn("手机号提交重试点击失败，继续等待页面状态", {
          retryAttempt: submitRetryAttempts,
          message: errorMessage(error),
          url: page.url(),
        });
      });
      nextSubmitRetryAt = Date.now() + PHONE_SIGNUP_SUBMIT_RETRY_INTERVAL_MS;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  const finalPageError = await readPhoneSignupPageError(page);
  if (finalPageError.reason) {
    throw new Error(`手机号优先注册手机号提交失败: ${finalPageError.reason}: ${finalPageError.text}`);
  }
  if (page.url().includes("/log-in/password")) {
    throw new Error(`手机号优先注册登录密码页未稳定确认，需重启浏览器重试: ${page.url()}`);
  }
  throw new Error(`手机号提交后未进入创建密码页: ${page.url()}`);
}

async function fillPasswordAndSubmit(
  page: AutomationPage,
  password: string,
  timeoutMs: number,
  logger: RunLogger,
): Promise<void> {
  const selector = await findFirstVisibleSelector(page, PASSWORD_INPUT_SELECTORS, timeoutMs, logger, "PhoneSignup 密码输入框");
  if (!selector) {
    throw new Error("手机号优先注册未找到密码输入框");
  }
  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await typeLikeHuman(page, selector, password, timeoutMs, {
        charDelayMs: Math.max(20, Math.round(resolveFlowDelayMs(page) / 4)),
        postTypeDelayMs: resolveFlowDelayMs(page),
      });
    },
    {
      logger,
      label: "PhoneSignup 密码输入",
      preSettleMs: 300,
      postSettleMs: 500,
    },
  );
  const passwordResponsePromise = waitForPhonePasswordSubmissionResponse(
    page,
    Math.min(timeoutMs, PHONE_SIGNUP_PASSWORD_RESPONSE_WAIT_MS),
  );
  await clickSubmitExact(
    page,
    ["validate"],
    timeoutMs,
    logger,
    "PhoneSignup 密码提交",
    PASSWORD_INPUT_SELECTORS,
  );
  const passwordResponse = await passwordResponsePromise;
  if (passwordResponse && passwordResponse.status >= 400) {
    throw new Error([
      "OpenAI 密码提交 Route Error",
      `${passwordResponse.status}`,
      passwordResponse.path,
      passwordResponse.contentType,
    ].filter(Boolean).join(": "));
  }
}

async function waitForPhonePasswordSubmissionResponse(
  page: AutomationPage,
  timeoutMs: number,
): Promise<{ status: number; path: string; contentType: string } | null> {
  if (typeof page.waitForResponse !== "function") {
    return null;
  }

  return page.waitForResponse((response) => isPhonePasswordSubmissionEndpoint(response.url()), {
    timeout: Math.max(1000, timeoutMs),
  }).then((response) => {
    const rawUrl = String(response.url() || "");
    let path = rawUrl;
    try {
      path = new URL(rawUrl).pathname;
    } catch (error) {
      // 保留无法解析的原始值用于诊断。
    }
    const headers = response.headers();
    return {
      status: Number(response.status() || 0),
      path,
      contentType: String(headers["content-type"] || ""),
    };
  }).catch(() => null);
}

function isPhonePasswordSubmissionEndpoint(value: string): boolean {
  const url = String(value || "").toLowerCase();
  return url.includes("/api/accounts/user/register")
    || url.includes("/api/accounts/password/verify");
}

async function waitForPhoneCodeReadyAfterPassword(page: AutomationPage, timeoutMs: number, logger: RunLogger): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, PHONE_SIGNUP_PASSWORD_TRANSITION_WAIT_MS);
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const pageError = await readPhoneSignupPageError(page);
    if (pageError.reason) {
      throw new Error(`手机号优先注册密码提交失败: ${pageError.reason}: ${pageError.text}`);
    }
    if (await hasVisibleSelector(page, PHONE_CODE_INPUT_SELECTORS)) {
      return;
    }
    if (!page.url().includes("/create-account/password") && !page.url().includes("/password")) {
      await waitForOAuthPhoneCodeReady(page, Math.min(15000, timeoutMs)).catch(() => undefined);
      if (await hasVisibleSelector(page, PHONE_CODE_INPUT_SELECTORS)) {
        return;
      }
    }
    if (await ensurePhoneSignupCloudflareCheckpoint(page, deadline, logger, "PhoneSignup 手机验证码页")) {
      continue;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  const finalPageError = await readPhoneSignupPageError(page);
  if (finalPageError.reason) {
    throw new Error(`手机号优先注册密码提交失败: ${finalPageError.reason}: ${finalPageError.text}`);
  }
  throw new Error(`密码提交后未进入手机验证码页: ${page.url()}`);
}

async function waitForPhoneSignupSmsCode({
  page,
  context,
  lease,
  timeoutMs,
  logger,
}: {
  page: AutomationPage;
  context: AutomationIdentity;
  lease: ActivationLease;
  timeoutMs: number;
  logger: RunLogger;
}): Promise<SmsVerificationCode> {
  const smsWaitOptions = lease.round <= 1 && !lease.requestedAnotherSms
    ? {
      waitTimeoutMs: PHONE_SIGNUP_FIRST_SMS_CODE_WAIT_TIMEOUT_MS,
      resendIntervalMs: PHONE_SIGNUP_SMS_CODE_RESEND_INTERVAL_MS,
      maxResendAttempts: 1,
    }
    : {
      waitTimeoutMs: PHONE_SIGNUP_SMS_CODE_WAIT_TIMEOUT_MS,
      resendIntervalMs: PHONE_SIGNUP_SMS_CODE_RESEND_INTERVAL_MS,
      maxResendAttempts: PHONE_SIGNUP_SMS_CODE_MAX_RESEND_ATTEMPTS,
    };

  logger?.wait("手机号优先注册：等待短信验证码", {
    activationId: lease.activationId,
    phoneNumber: lease.phoneNumber,
    round: lease.round,
    waitTimeoutMs: smsWaitOptions.waitTimeoutMs,
  });

  return lease.waitForVerificationCode({
    keepAttemptOpenOnFailure: true,
    ...smsWaitOptions,
    assertNotStopped: async () => assertPhoneSignupSmsWaitActive(page, context),
    resendAction: async () => {
      const resendTimeoutMs = Math.min(timeoutMs, 15000);
      await ensurePhoneSignupCloudflareCheckpoint(
        page,
        Date.now() + resendTimeoutMs,
        logger,
        "PhoneSignup 验证码重发",
      );
      return clickVerificationResendButton(page, resendTimeoutMs);
    },
  });
}

async function assertPhoneSignupSmsWaitActive(page: AutomationPage, context: AutomationIdentity): Promise<void> {
  await context.assertNotStopped?.();
  const pageError = await readPhoneSignupPageError(page).catch(() => ({ reason: "", text: "" }) as PhoneSignupPageError);
  if (!pageError.reason) {
    return;
  }
  throw new Error(`手机号优先注册短信等待期间页面失败: ${pageError.reason}: ${pageError.text}`);
}

async function fillPhoneVerificationCode(
  page: AutomationPage,
  code: string,
  timeoutMs: number,
  logger: RunLogger,
): Promise<void> {
  const selector = await findFirstVisibleSelector(page, PHONE_CODE_INPUT_SELECTORS, timeoutMs, logger, "PhoneSignup 验证码输入框");
  if (!selector) {
    throw new Error("手机号优先注册未找到手机验证码输入框");
  }
  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await typeLikeHuman(page, selector, code, timeoutMs, {
        charDelayMs: Math.max(20, Math.round(resolveFlowDelayMs(page) / 4)),
        postTypeDelayMs: resolveFlowDelayMs(page),
      });
    },
    {
      logger,
      label: "PhoneSignup 验证码输入",
      preSettleMs: 300,
      postSettleMs: 500,
    },
  );
}

async function waitForPhoneCodeSubmissionTransition(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
): Promise<"advanced" | "invalid" | "phone_unavailable" | "stalled"> {
  const deadline = Date.now() + Math.min(timeoutMs, PHONE_SIGNUP_CODE_TRANSITION_WAIT_MS);
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    if (await ensurePhoneSignupCloudflareCheckpoint(page, deadline, logger, "PhoneSignup 验证码提交后")) {
      continue;
    }
    const pageError = await readPhoneSignupPageError(page);
    if (pageError.reason === "phone_code_invalid") {
      return "invalid";
    }
    if (pageError.reason) {
      return "phone_unavailable";
    }

    const currentUrl = page.url();
    if (
      isPhoneSignupCompletionUrl(currentUrl)
      || isPhoneSignupOAuthContinuationUrl(currentUrl)
      || currentUrl.includes("/about-you")
      || currentUrl.includes("/signup/profile")
      || currentUrl.includes("/create-account/profile")
    ) {
      return "advanced";
    }
    if (!(await hasVisibleSelector(page, PHONE_CODE_INPUT_SELECTORS))) {
      return "advanced";
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  return "stalled";
}

async function waitForPhoneSignupCompletion(page: AutomationPage, timeoutMs: number, logger: RunLogger): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, PHONE_SIGNUP_COMPLETION_WAIT_MS);
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = page.url();
    if (
      isPhoneSignupCompletionUrl(currentUrl)
      || isPhoneSignupOAuthContinuationUrl(currentUrl)
      || currentUrl.includes("/about-you")
      || currentUrl.includes("/signup/profile")
      || currentUrl.includes("/create-account/profile")
    ) {
      return;
    }
    if (await ensurePhoneSignupCloudflareCheckpoint(page, deadline, logger, "PhoneSignup 完成页")) {
      continue;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error(`手机号优先注册完成页长时间未就绪: ${page.url()}`);
}

async function ensurePhoneSignupCloudflareCheckpoint(
  page: AutomationPage,
  deadline: number,
  logger: RunLogger | undefined,
  label: string,
): Promise<boolean> {
  await assertPageNotStopped(page);
  const remainingMs = Math.max(0, deadline - Date.now());
  const waitMs = Math.min(PHONE_SIGNUP_CLOUDFLARE_WAIT_MS, remainingMs);
  if (waitMs <= 0) {
    return false;
  }

  const cleared = await waitForCloudflareClear(page, waitMs, logger, label).catch(() => false);
  if (cleared) {
    return true;
  }
  if (await isCloudflareChallengePage(page)) {
    throw new Error(`${label} Cloudflare 人机验证未在 ${waitMs}ms 内通过`);
  }
  return false;
}

async function handleRetryablePhoneSignupError({
  page,
  context,
  lease,
  error,
  smsCodeReceived,
  allowPhoneReplacementRetry = false,
  logger,
}: {
  page: AutomationPage;
  context: AutomationIdentity;
  lease: ActivationLease;
  error: unknown;
  smsCodeReceived: boolean;
  allowPhoneReplacementRetry?: boolean;
  logger: RunLogger;
}): Promise<PhoneSignupRetryAction | null> {
  const broker = context.smsActivationBroker;
  if (!broker) {
    return null;
  }
  if (isPhoneSignupStopError(error)) {
    reservePhoneSignupActivation(context, lease);
    return null;
  }

  const pageError = await readPhoneSignupPageError(page).catch(() => ({ reason: "", text: "" }) as PhoneSignupPageError);
  const reason = pageError.reason || classifyPhoneSignupError(error);
  const phoneNumber = `+${String(lease.phoneNumber || "").replace(/^\+/, "")}`;
  if (smsCodeReceived) {
    logger?.warn("手机号优先注册已收到短信验证码，保留手机号凭据并交由新浏览器登录恢复", {
      activationId: lease.activationId,
      phoneNumber,
      message: errorMessage(error),
      url: page.url(),
    });
    await broker.releaseAttempt().catch(() => undefined);
    return null;
  }
  const canRetryWithReplacement = allowPhoneReplacementRetry && !smsCodeReceived;
  const retryOrStopText = canRetryWithReplacement
    ? "准备换号重试"
    : `已达到 ${PHONE_SIGNUP_MAX_PHONE_ATTEMPTS} 个号码尝试上限，终止任务`;
  const logReplacementRetry = (fallbackReason: string) => {
    if (!canRetryWithReplacement) {
      return;
    }
    logger?.warn("手机号优先注册验证码获取前失败，准备在当前浏览器换号重试", {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      reason: reason || fallbackReason,
      message: errorMessage(error),
      url: page.url(),
    });
  };

  if (error instanceof SmsResendCooldownError) {
    logger?.warn("手机号优先注册短信 resend 冷却中，保留当前号码并重启浏览器", {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      retryAfterSeconds: error.retryAfterSeconds,
    });
    preservePhoneSignupActivationForBrowserReplay(context, lease, "sms_resend_cooldown", logger);
    return "restart-reuse-current-phone";
  }

  if (error instanceof SmsCodeSendNotStartedError) {
    logger?.warn("手机号优先注册判定短信发送未成立，保留当前号码并重启浏览器重试", {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      message: errorMessage(error),
    });
    preservePhoneSignupActivationForBrowserReplay(context, lease, "sms_code_send_not_started", logger);
    return "restart-reuse-current-phone";
  }

  if (!smsCodeReceived && isSmsWaitTimeoutError(error)) {
    logger?.warn(`手机号优先注册等待短信超时，取消当前号码并${retryOrStopText}`, {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      message: errorMessage(error),
    });
    await broker.discardAndCancelCurrentActivation("phone_signup_sms_timeout").catch(() => undefined);
    logReplacementRetry("phone_signup_sms_timeout");
    return canRetryWithReplacement ? "retry-with-new-phone" : null;
  }

  if (reason === "phone_account_already_exists") {
    logger?.warn(`手机号优先注册判定该手机号已有账号，${retryOrStopText}`, {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      reason,
      pageText: summarizeText(pageError.text),
      message: errorMessage(error),
    });
    if (broker.blockCurrentActivation) {
      await broker.blockCurrentActivation(reason).catch(() => undefined);
    } else {
      await broker.discardAndCancelCurrentActivation(reason).catch(() => undefined);
    }
    logReplacementRetry(reason);
    return canRetryWithReplacement ? "retry-with-new-phone" : null;
  }

  if (reason === "phone_signup_route_error") {
    logger?.warn("手机号优先注册遇到 OpenAI Route Error，保留当前号码并重启浏览器", {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      reason,
      pageText: summarizeText(pageError.text),
      message: errorMessage(error),
      url: page.url(),
    });
    preservePhoneSignupActivationForBrowserReplay(context, lease, reason, logger);
    return "restart-reuse-current-phone";
  }

  if (isReplacementReason(reason)) {
    logger?.warn(`手机号优先注册当前号码不可用，取消当前号码并${retryOrStopText}`, {
      activationId: lease.activationId,
      phoneNumber: phoneNumber,
      reason,
      pageText: summarizeText(pageError.text),
      message: errorMessage(error),
    });
    await discardPhoneSignupActivationForReason(broker, reason);
    logReplacementRetry(reason);
    return canRetryWithReplacement ? "retry-with-new-phone" : null;
  }

  logger?.warn("手机号优先注册遇到非短信超时页面错误，保留当前号码并重启浏览器", {
    activationId: lease.activationId,
    phoneNumber,
    reason: reason || "phone_signup_failed",
    message: errorMessage(error),
    url: page.url(),
  });
  preservePhoneSignupActivationForBrowserReplay(
    context,
    lease,
    reason || "phone_signup_failed",
    logger,
  );
  return "restart-reuse-current-phone";
}

function reservePhoneSignupActivation(
  context: AutomationIdentity,
  lease: ActivationLease,
): void {
  context.reservedSmsActivation = {
    ...lease,
    isNewActivation: false,
    reusedExisting: true,
  };
}

function preservePhoneSignupActivationForBrowserReplay(
  context: AutomationIdentity,
  lease: ActivationLease,
  reason: string,
  logger: RunLogger,
): void {
  reservePhoneSignupActivation(context, lease);
  logger?.info("浏览器重放将保留当前 SMS attempt 并复用 activation，不重新申请手机号", {
    activationId: lease.activationId,
    phoneNumber: `+${String(lease.phoneNumber || "").replace(/^\+/, "")}`,
    reason,
    round: lease.round,
  });
}

async function discardPhoneSignupActivationForReason(
  broker: NonNullable<AutomationIdentity["smsActivationBroker"]>,
  reason: PhoneSignupPageErrorReason,
): Promise<void> {
  if (reason === "phone_max_usage_exceeded" || reason === "phone_number_used") {
    if (broker.blockCurrentActivation) {
      await broker.blockCurrentActivation(reason).catch(() => undefined);
      return;
    }
  }
  await broker.discardAndCancelCurrentActivation(reason || "phone_signup_rejected").catch(() => undefined);
}

function classifyPhoneSignupError(error: unknown): PhoneSignupPageErrorReason {
  const message = normalizeText(errorMessage(error));
  if (!message) {
    return "";
  }
  return classifyPhoneSignupText(message);
}

async function readPhoneSignupPageError(page: AutomationPage): Promise<PhoneSignupPageError> {
  const text = await readPageText(page, 1600).catch(() => "");
  return {
    reason: isPhoneSignupExistingAccountChallengeUrl(page.url())
      ? "phone_account_already_exists"
      : classifyPhoneSignupText(text),
    text: String(text || "").replace(/\s+/g, " ").trim(),
  };
}

function isPhoneSignupExistingAccountChallengeUrl(value: string): boolean {
  const url = normalizeText(value);
  return url.includes("phone_account_conflict")
    || url.includes("/auth_challenge/passkey")
    || url.includes("/auth_challenge/security-key")
    || url.includes("/auth_challenge/webauthn");
}

function classifyPhoneSignupText(value: string): PhoneSignupPageErrorReason {
  const text = normalizeText(value);
  if (!text) {
    return "";
  }
  if (PHONE_SIGNUP_ROUTE_ERROR_PATTERNS.some(pattern => text.includes(normalizeText(pattern)))) {
    return "phone_signup_route_error";
  }
  if (PHONE_CODE_INVALID_PATTERNS.some(pattern => text.includes(normalizeText(pattern)))) {
    return "phone_code_invalid";
  }
  if (PHONE_ACCOUNT_EXISTS_PATTERNS.some(pattern => text.includes(normalizeText(pattern)))) {
    return "phone_account_already_exists";
  }
  if (PHONE_RATE_LIMIT_PATTERNS.some(pattern => text.includes(normalizeText(pattern)))) {
    return "phone_verification_rate_limited";
  }
  if (PHONE_SEND_UNAVAILABLE_PATTERNS.some(pattern => text.includes(normalizeText(pattern)))) {
    return "phone_code_send_unavailable";
  }
  if (PHONE_INVALID_PATTERNS.some(pattern => text.includes(normalizeText(pattern)))) {
    return "phone_number_invalid";
  }
  if (text.includes("phone_max_usage_exceeded") || text.includes("最多账户")) {
    return "phone_max_usage_exceeded";
  }
  if (PHONE_UNAVAILABLE_PATTERNS.some(pattern => text.includes(normalizeText(pattern)))) {
    return "phone_number_used";
  }
  return "";
}

function isReplacementReason(reason: PhoneSignupPageErrorReason): boolean {
  return reason === "phone_max_usage_exceeded"
    || reason === "phone_number_used"
    || reason === "phone_number_invalid"
    || reason === "phone_code_send_unavailable"
    || reason === "phone_code_invalid";
}

function isSmsWaitTimeoutError(error: unknown): boolean {
  if (error instanceof SmsVerificationCodeTimeoutError) {
    return true;
  }
  const message = normalizeText(errorMessage(error));
  return [
    "长时间未收到验证码",
    "短信验证码等待超时",
    "waiting for sms timeout",
    "wait for sms timeout",
    "sms verification code timeout",
    "sms code wait timeout",
  ].some(marker => message.includes(normalizeText(marker)));
}

function isPhoneSignupStopError(error: unknown): boolean {
  const message = normalizeText(errorMessage(error));
  return message === "任务已停止"
    || message.includes("任务运行超过最大时长");
}

async function clickSubmitExact(
  page: AutomationPage,
  values: string[],
  timeoutMs: number,
  logger: RunLogger,
  label: string,
  fieldSelectors: string[] = [],
): Promise<void> {
  let clicked = false;
  let target: PhoneSignupSubmitTarget | null = null;
  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      const resolvedCandidates = await page.evaluate(({
        fieldSelectors,
      }: {
        fieldSelectors: string[];
      }): { candidates: PhoneSignupSubmitTarget[]; hasFieldScope: boolean } => {
        const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
        const isVisible = (element: Element) => {
          const target = element as HTMLElement;
          const style = window.getComputedStyle(target);
          const rect = target.getBoundingClientRect();
          return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
        };
        const isEnabled = (element: Element) => {
          const button = element as HTMLButtonElement | HTMLInputElement;
          return !button.disabled && normalize(element.getAttribute("aria-disabled")) !== "true";
        };
        const readButtonText = (element: Element) => normalize([
          element.textContent,
          element.getAttribute("aria-label"),
          (element as HTMLInputElement).value,
        ].filter(Boolean).join(" "));
        const isExplicitSubmit = (element: Element) => {
          const tag = element.tagName.toLowerCase();
          const type = normalize(element.getAttribute("type"));
          return (tag === "button" || tag === "input") && type === "submit";
        };
        const fieldScopes = new Set<Element>();
        for (const selector of fieldSelectors) {
          for (const field of Array.from(document.querySelectorAll(selector))) {
            if (!isVisible(field)) {
              continue;
            }
            const form = field.closest("form");
            const dialog = field.closest("dialog, [role='dialog'], [aria-modal='true']");
            if (form) {
              fieldScopes.add(form);
            }
            if (dialog) {
              fieldScopes.add(dialog);
            }
          }
        }
        const toTarget = (element: Element): PhoneSignupSubmitTarget => {
          const rect = element.getBoundingClientRect();
          const input = element as HTMLInputElement;
          return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            width: rect.width,
            height: rect.height,
            text: readButtonText(element),
            value: String(input.value || ""),
            name: String(input.name || element.getAttribute("name") || ""),
            type: String(input.type || element.getAttribute("type") || ""),
            tagName: element.tagName.toLowerCase(),
            isExplicitSubmit: isExplicitSubmit(element),
            matchesFieldScope: Array.from(fieldScopes).some(scope => scope.contains(element)),
            reason: "",
          };
        };
        const candidates = Array.from(document.querySelectorAll("button, input[type='submit'], [role='button']"))
          .filter(element => isVisible(element) && isEnabled(element))
          .map(toTarget);
        return {
          candidates,
          hasFieldScope: fieldScopes.size > 0,
        };
      }, {
        fieldSelectors,
      });
      target = selectPhoneSignupSubmitTarget(resolvedCandidates.candidates, values);
      if (!target) {
        if (resolvedCandidates.hasFieldScope) {
          throw new Error(`${label} 未在当前表单内找到提交按钮`);
        }
        return;
      }

      if (typeof page.mouse?.click === "function") {
        try {
          await page.mouse.click(target.x, target.y, {
            delay: Math.max(20, Math.min(120, Math.round(resolveFlowDelayMs(page) / 2))),
          });
          clicked = true;
          return;
        } catch (error) {
          logger?.warn(`${label} 鼠标点击提交按钮失败，回退到 DOM click`, {
            message: errorMessage(error),
            target,
            url: page.url(),
          });
        }
      }

      clicked = await page.evaluate((target: PhoneSignupSubmitTarget) => {
        const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
        const isVisible = (element: Element) => {
          const htmlElement = element as HTMLElement;
          const style = window.getComputedStyle(htmlElement);
          const rect = htmlElement.getBoundingClientRect();
          return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
        };
        const candidates = Array.from(document.querySelectorAll("button, input[type='submit'], [role='button']"));
        const element = candidates.find((candidate) => {
          const input = candidate as HTMLInputElement;
          const rect = candidate.getBoundingClientRect();
          return isVisible(candidate)
            && Math.abs((rect.left + rect.width / 2) - target.x) < 2
            && Math.abs((rect.top + rect.height / 2) - target.y) < 2
            && normalize(input.value || "") === normalize(target.value)
            && normalize(input.name || candidate.getAttribute("name") || "") === normalize(target.name);
        }) as HTMLElement | undefined;
        if (!element) {
          return false;
        }
        element.click();
        return true;
      }, target);
    },
    {
      logger,
      label,
      preSettleMs: 400,
      postSettleMs: 5000,
    },
  );
  const clickedTarget = target as PhoneSignupSubmitTarget | null;
  if (clicked && clickedTarget) {
    logger?.info(`${label} 已点击提交按钮`, {
      reason: clickedTarget.reason,
      text: clickedTarget.text,
      value: clickedTarget.value,
      name: clickedTarget.name,
      type: clickedTarget.type,
      tagName: clickedTarget.tagName,
      box: {
        x: Math.round(clickedTarget.x),
        y: Math.round(clickedTarget.y),
        width: Math.round(clickedTarget.width),
        height: Math.round(clickedTarget.height),
      },
      url: page.url(),
    });
  }
  if (!clicked) {
    logger?.warn(`${label} 未定位到明确提交按钮，回退到通用主按钮提交`, {
      values,
      url: page.url(),
    });
    await submitPrimaryAction(page, timeoutMs);
  }
}

function selectPhoneSignupSubmitTarget(
  candidates: PhoneSignupSubmitTarget[],
  values: string[],
): PhoneSignupSubmitTarget | null {
  const scopedCandidates = candidates.filter(candidate => candidate.matchesFieldScope);
  const preferredCandidates = scopedCandidates.length > 0 ? scopedCandidates : candidates;
  const exactValueTarget = preferredCandidates.find(candidate => values.includes(candidate.value));
  if (exactValueTarget) {
    return { ...exactValueTarget, reason: "value" };
  }

  const submitControlTarget = preferredCandidates.find(candidate => (
    candidate.isExplicitSubmit
    && !isProviderOrModeSubmitOption(candidate.text)
    && isPrimarySubmitText(candidate.text)
  ));
  if (submitControlTarget) {
    return { ...submitControlTarget, reason: "submit-control" };
  }

  const primaryTextTarget = preferredCandidates.find(candidate => (
    !isProviderOrModeSubmitOption(candidate.text)
    && isPrimarySubmitText(candidate.text)
  ));
  return primaryTextTarget ? { ...primaryTextTarget, reason: "primary-text" } : null;
}

function isProviderOrModeSubmitOption(text: string): boolean {
  return [
    "google",
    "apple",
    "microsoft",
    "电子邮箱",
    "邮箱",
    "email",
    "账户继续",
    "account continue",
  ].some(pattern => text.includes(pattern));
}

function isPrimarySubmitText(text: string): boolean {
  const normalizedText = normalizeText(text);
  return [
    "continue",
    "next",
    "submit",
    "sign up",
    "verify",
    "继续",
    "下一步",
    "提交",
    "注册",
    "验证",
  ].some(pattern => normalizedText === pattern || normalizedText.startsWith(`${pattern} `))
    || PHONE_SUBMIT_TEXTS.some(pattern => normalizedText.includes(normalizeText(pattern)));
}

async function dismissCookieBanner(page: AutomationPage): Promise<boolean> {
  return clickByTextPatterns(page, COOKIE_BANNER_TEXTS);
}

async function resolvePhoneSignupTextClickTarget(
  page: AutomationPage,
  patterns: string[],
): Promise<PhoneSignupTextClickTarget | null> {
  return page.evaluate((patterns: string[]): PhoneSignupTextClickTarget | null => {
    const normalizedPatterns = patterns
      .map(pattern => String(pattern || "").replace(/\s+/g, " ").trim().toLowerCase())
      .filter(Boolean);
    const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const style = window.getComputedStyle(target);
      const rect = target.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0"
        && rect.width > 0 && rect.height > 0;
    };
    const isEnabled = (element: Element) => {
      const target = element as HTMLButtonElement | HTMLInputElement;
      return !target.disabled && normalize(element.getAttribute("aria-disabled")) !== "true";
    };
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], [role='link'], label"))
      .filter(element => isVisible(element) && isEnabled(element))
      .map((element) => {
        const text = normalize([
          element.textContent,
          element.getAttribute("aria-label"),
          element.getAttribute("title"),
        ].filter(Boolean).join(" "));
        const matchedPattern = normalizedPatterns.find(pattern => text === pattern)
          || normalizedPatterns.find(pattern => text.startsWith(`${pattern} `))
          || normalizedPatterns.find(pattern => text.includes(pattern))
          || "";
        const action = normalize(element.getAttribute("data-mobile-auth-entry-action"));
        const score = action === "signup" && normalizedPatterns.some(pattern => pattern.includes("sign up") || pattern.includes("注册"))
          ? -100
          : text === matchedPattern
            ? 0
            : text.startsWith(`${matchedPattern} `)
              ? 10
              : 20;
        return { element, text, matchedPattern, action, score: score + Math.min(text.length, 200) / 1000 };
      })
      .filter(candidate => Boolean(candidate.matchedPattern))
      .sort((left, right) => left.score - right.score);
    const selected = candidates[0];
    if (!selected) {
      return null;
    }
    const rect = selected.element.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      width: rect.width,
      height: rect.height,
      text: selected.text,
      action: selected.action,
      tagName: selected.element.tagName.toLowerCase(),
    };
  }, patterns).catch(() => null);
}

async function clickByTextPatterns(
  page: AutomationPage,
  patterns: string[],
  logger?: RunLogger,
): Promise<boolean> {
  await assertPageNotStopped(page);
  const target = await page.evaluate((patterns: string[]): PhoneSignupTextClickTarget | null => {
    const normalizedPatterns = patterns
      .map(pattern => String(pattern || "").replace(/\s+/g, " ").trim().toLowerCase())
      .filter(Boolean);
    const normalize = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const style = window.getComputedStyle(target);
      const rect = target.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const isEnabled = (element: Element) => {
      const target = element as HTMLButtonElement | HTMLInputElement;
      const ariaDisabled = normalize(element.getAttribute("aria-disabled"));
      return !target.disabled && ariaDisabled !== "true";
    };
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], [role='link'], label"))
      .filter(element => isVisible(element) && isEnabled(element))
      .map((element) => {
        const text = normalize([
          element.textContent,
          element.getAttribute("aria-label"),
          element.getAttribute("title"),
        ].filter(Boolean).join(" "));
        const matchedPattern = normalizedPatterns.find(pattern => text === pattern)
          || normalizedPatterns.find(pattern => text.startsWith(`${pattern} `))
          || normalizedPatterns.find(pattern => text.includes(pattern))
          || "";
        const action = normalize(element.getAttribute("data-mobile-auth-entry-action"));
        const score = action === "signup" && normalizedPatterns.some(pattern => pattern.includes("sign up") || pattern.includes("注册"))
          ? -100
          : text === matchedPattern
            ? 0
            : text.startsWith(`${matchedPattern} `)
              ? 10
              : 20;
        return {
          element,
          text,
          matchedPattern,
          action,
          score: score + Math.min(text.length, 200) / 1000,
        };
      })
      .filter(candidate => Boolean(candidate.matchedPattern))
      .sort((left, right) => left.score - right.score);
    const selected = candidates[0];
    if (!selected) {
      return null;
    }
    const rect = selected.element.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      width: rect.width,
      height: rect.height,
      text: selected.text,
      action: selected.action,
      tagName: selected.element.tagName.toLowerCase(),
    };
  }, patterns).catch(() => null);
  if (!target) {
    return false;
  }

  let clicked = false;
  if (typeof page.mouse?.click === "function") {
    try {
      await page.mouse.click(target.x, target.y, {
        delay: Math.max(20, Math.min(120, Math.round(resolveFlowDelayMs(page) / 2))),
      });
      clicked = true;
    } catch (error) {
      logger?.warn("手机号优先注册：可信鼠标点击页面入口失败，回退到 DOM click", {
        message: errorMessage(error),
        target,
        url: page.url(),
      });
    }
  }

  if (!clicked) {
    clicked = await page.evaluate((target: PhoneSignupTextClickTarget) => {
      const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], [role='link'], label"));
      const element = candidates.find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        return Math.abs((rect.left + rect.width / 2) - target.x) < 3
          && Math.abs((rect.top + rect.height / 2) - target.y) < 3;
      }) as HTMLElement | undefined;
      if (!element) {
        return false;
      }
      element.click();
      return true;
    }, target).catch(() => false);
  }

  if (clicked) {
    logger?.info("手机号优先注册：点击页面入口", {
      patterns,
      target,
      url: page.url(),
    });
    await waitForPageSettled(page, 5000, {
      timeoutMs: 5000,
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
  }
  return clicked;
}

async function waitForPhoneInput(
  page: AutomationPage,
  timeoutMs: number,
  logger?: RunLogger,
  label = "PhoneSignup 手机号输入页",
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    if (await hasVisibleSelector(page, PHONE_INPUT_SELECTORS)) {
      return true;
    }
    if (await ensurePhoneSignupCloudflareCheckpoint(page, deadline, logger, label)) {
      continue;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  return false;
}

async function findFirstVisibleSelector(
  page: AutomationPage,
  selectors: string[],
  timeoutMs: number,
  logger?: RunLogger,
  label = "PhoneSignup 表单控件",
): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    for (const selector of selectors) {
      if (await isSelectorVisible(page, selector)) {
        return selector;
      }
    }
    if (await ensurePhoneSignupCloudflareCheckpoint(page, deadline, logger, label)) {
      continue;
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  return null;
}

async function hasVisibleSelector(page: AutomationPage, selectors: string[]): Promise<boolean> {
  for (const selector of selectors) {
    if (await isSelectorVisible(page, selector)) {
      return true;
    }
  }
  return false;
}

async function isSelectorVisible(page: AutomationPage, selector: string): Promise<boolean> {
  return page.evaluate((targetSelector: string) => {
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const style = window.getComputedStyle(target);
      const rect = target.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && rect.width > 0
        && rect.height > 0;
    };
    return Array.from(document.querySelectorAll(targetSelector)).some(isVisible);
  }, selector).catch(() => false);
}

async function readPageText(page: AutomationPage, maxLength: number): Promise<string> {
  return page.evaluate((maxLength: number) => String(document.body?.innerText || "").slice(0, maxLength), maxLength);
}

async function recordPhoneSignupFailureEvidence(
  page: AutomationPage,
  artifactsDir: string,
  phoneAttempt: number,
  error: unknown,
): Promise<void> {
  const body = await readPageText(page, 1200).catch(() => "");
  await recordPageSnapshot(page, {
    label: "phone-signup-failed",
    level: "warn",
    emoji: "📵",
    message: "手机号优先注册阶段失败",
    meta: {
      phoneAttempt,
      message: errorMessage(error),
      url: page.url(),
      body: summarizeText(body, 600),
    },
  }).catch(() => undefined);
  await saveHtmlSnapshot(page, artifactsDir, `phone-signup-failed-${phoneAttempt}`).catch(() => undefined);
  await saveScreenshot(page, artifactsDir, `phone-signup-failed-${phoneAttempt}`).catch(() => undefined);
}

function isPhoneSignupCompletionUrl(value: string): boolean {
  const url = String(value || "").toLowerCase();
  return url.includes("chatgpt.com") && !url.includes("/auth/");
}

function isPhoneSignupOAuthContinuationUrl(value: string): boolean {
  const url = String(value || "").toLowerCase();
  if (url.includes("__cf_chl_")) {
    return false;
  }
  return url.includes("/oauth/authorize") || url.includes("/api/accounts/authorize");
}

async function assertPageNotStopped(page: AutomationPage): Promise<void> {
  const assertNotStopped = page?.__assertNotStopped;
  if (typeof assertNotStopped === "function") {
    await assertNotStopped();
  }
}

function resolvePhoneSignupHomepageCheckIntervalMs(page: AutomationPage): number {
  return Math.min(
    PHONE_SIGNUP_HOMEPAGE_READY_CHECK_INTERVAL_MS,
    Math.max(40, resolveFlowDelayMs(page) * 2),
  );
}

async function delayWithPageStopCheck(page: AutomationPage, timeoutMs: number): Promise<void> {
  const totalMs = Math.max(0, Number(timeoutMs) || 0);
  const chunkMs = Math.min(250, Math.max(50, totalMs || 50));
  let remainingMs = totalMs;

  await assertPageNotStopped(page);
  while (remainingMs > 0) {
    const sleepMs = Math.min(chunkMs, remainingMs);
    await new Promise(resolve => setTimeout(resolve, sleepMs));
    remainingMs -= sleepMs;
    await assertPageNotStopped(page);
  }
}

function createStepResult(page: AutomationPage, name: string, action: string, skipped: boolean): SignupStepResult {
  return {
    name,
    action,
    url: page.url(),
    skipped,
  };
}

function normalizeText(value: unknown): string {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function rememberPhoneSignupCredential(context: AutomationIdentity, lease: ActivationLease): void {
  context.oauthRestartReplayEligible = true;
  context.phoneSignupCredential = {
    phoneNumber: `+${String(lease.phoneNumber || "").replace(/^\+/, "")}`,
    countryIso: lease.countryIso,
    countryDialCode: lease.countryDialCode,
  };
}

function isPhoneSignupSubmitText(value: unknown): boolean {
  const text = normalizeText(value);
  return PHONE_SUBMIT_TEXTS.some(pattern => text.includes(normalizeText(pattern)));
}

function summarizeText(value: string, maxLength = 240): string {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || "")
    : String(error || "");
}

function createPhoneSignupBrowserRestartError(
  cause: unknown,
  retryAction: Exclude<PhoneSignupRetryAction, "retry-with-new-phone">,
): Error {
  const error = new Error(errorMessage(cause) || "手机号优先注册需要重启浏览器后重试");
  Object.assign(error, {
    code: retryAction === "restart-with-new-phone"
      ? PHONE_SIGNUP_PHONE_REPLACEMENT_RESTART_CODE
      : PHONE_SIGNUP_BROWSER_RESTART_CODE,
  });
  return error;
}

export const __test__ = {
  assertPhoneSignupSmsWaitActive,
  closeBlankPhoneSignupDialog,
  clickByTextPatterns,
  clickSubmitExact,
  classifyPhoneSignupText,
  ensurePhoneSignupEntry,
  ensurePhoneSignupCloudflareCheckpoint,
  handleRetryablePhoneSignupError,
  isPhoneSignupSubmitText,
  isPhoneSignupExistingAccountChallengeUrl,
  isReplacementReason,
  isPhoneSignupCompletionUrl,
  isPhoneSignupOAuthContinuationUrl,
  isPhonePasswordSubmissionEndpoint,
  maxPhoneAttempts: PHONE_SIGNUP_MAX_PHONE_ATTEMPTS,
  rememberPhoneSignupCredential,
  readPhoneSignupHomepageReadiness,
  recoverPhoneSignupEntryForReplacement,
  resolveBlankPhoneSignupDialogCloseTarget,
  runChatgptPhoneSignupFlow,
  waitForPhoneSignupHomepageReady,
  waitForPhonePasswordStep,
  waitForPhonePasswordSubmissionResponse,
  waitForPhoneSignupSmsCode,
};
