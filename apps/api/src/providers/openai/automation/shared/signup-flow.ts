import {
  isCloudflareChallengeUrl,
  isOpenAiErrorPage,
  isTransientNavigationFailure,
  recoverNavigationWithFreshPage,
  resolveFlowDelayMs,
  runGuardedPageAction,
  saveScreenshot,
  typeLikeHuman,
  waitForCloudflareClear,
  waitForPageSettled,
} from "../../../../registration/automation/browser.utils";
import type { AutomationConfig, AutomationIdentity, AutomationPage, AutomationResponse, RunLogger } from "../../../../registration/automation/automation.types";
import { createStartupNavigationReplayableError } from "../../../../registration/automation/run/run-helpers";
import { MAIL_VERIFICATION_TIMEOUT_MS, waitForVerificationCodeWithResend } from "../../../../registration/automation/verification-code";
import { runChatgptPhoneSignupFlow } from "./phone-signup-flow";

const CHATGPT_SIGNUP_BUTTON = ["[data-testid='signup-button']", "text=/免费注册|登录或注册/i"];
const CHATGPT_SIGNUP_ENTRY_TEXTS = [
  "免费注册",
  "登录或注册",
  "sign up",
  "create account",
  "log in or sign up",
];
const CHATGPT_EMAIL_LOGIN_BUTTON = [
  "text=/继续使用电子邮件地址|continue with email/i",
  "text=/继续使用电子邮件地址登录/i",
  "text=/继续使用电子邮件地址登录|continue with email/i",
];
const CHATGPT_LOGIN_MODAL_SELECTORS = [
  "#modal-no-auth-login",
  "[data-testid='login-form']",
  "[role='dialog']",
];
const CHATGPT_COOKIE_BANNER_BUTTON_TEXTS = [
  "拒绝非必需",
  "全部接受",
  "Reject non-essential",
  "Accept all",
];
const CHATGPT_EMAIL_INPUT = [
  "input[name='email']",
  "input[type='email']",
  "input[placeholder='电子邮件地址']",
  "input[placeholder='Email address']",
  "input[autocomplete='email']",
];
const CHATGPT_PRIMARY_SUBMIT = [
  "button[type='submit']:not([data-composer-submit]):has-text('继续')",
  "button[type='submit']:not([data-composer-submit]):has-text('Continue')",
  "button[type='submit']:not([data-composer-submit]):has-text('创建')",
  "button[type='submit']:not([data-composer-submit]):visible",
];
const SIGNUP_FORM_SUBMIT_LABELS = [
  "继续",
  "continue",
  "创建账号",
  "create account",
  "注册",
  "sign up",
  "登录",
  "log in",
  "下一步",
  "next",
];
const SIGNUP_SOCIAL_PROVIDER_MARKERS = [
  "google",
  "谷歌",
  "apple",
  "苹果",
  "microsoft",
  "微软",
  "phone",
  "手机",
  "电话",
];
const SIGNUP_EXTERNAL_AUTH_HOSTS = [
  "accounts.google.com",
  "appleid.apple.com",
  "idmsa.apple.com",
  "login.microsoftonline.com",
  "login.live.com",
];
const CHATGPT_PASSWORD_INPUT = "input[name='new-password']";
const CHATGPT_PASSWORD_SELECTORS = [
  CHATGPT_PASSWORD_INPUT,
  "input[name='current-password']",
  "input[type='password']",
];
const CHATGPT_OTP_INPUT = "input[name='code']";
const CHATGPT_EMAIL_VERIFICATION_URL_MARKERS = [
  "/email-verification",
  "/email-otp",
];
const CHATGPT_WORKSPACE_SELECTION_URL = "https://auth.openai.com/workspace";
const CHATGPT_AUTHORIZE_TRANSITION_URL_MARKERS = [
  "/oauth/authorize",
  "/api/accounts/authorize",
];
const CHATGPT_OTP_SUBMIT = "button[type='submit'][name='intent'][value='validate']";
const CHATGPT_CONTINUE_SUBMIT_BUTTONS = [
  CHATGPT_OTP_SUBMIT,
  ...CHATGPT_PRIMARY_SUBMIT,
  "button[type='submit']:not([name='intent'][value='resend']):not([data-composer-submit]):visible",
  "button:not([name='intent'][value='resend']):not([data-composer-submit])",
];
const CHATGPT_SUBMIT_SELECTORS = [
  CHATGPT_OTP_SUBMIT,
  ...CHATGPT_PRIMARY_SUBMIT,
];
const CHATGPT_NAME_INPUT = [
  "input[name='name']",
  "input#name",
  "input[autocomplete='name']",
];
const CHATGPT_AGE_INPUT = [
  "input[name='age']",
  "input#age",
  "input[aria-label*='年龄']",
  "input[placeholder*='年龄']",
  "input[aria-label*='Age']",
  "input[placeholder*='Age']",
];
const CHATGPT_BIRTHDATE_INPUT = [
  "input[name='birthdate']",
  "input[name='birthday']",
  "input[name='date_of_birth']",
  "input[autocomplete='bday']",
  "input[aria-label*='生日日期']",
  "input[aria-label*='生日']",
  "input[placeholder*='生日日期']",
  "input[placeholder*='生日']",
  "input[placeholder*='出生']",
];
const CHATGPT_AGREE_ALL_TEXTS = [
  "我同意以下所有各项",
  "i agree to all",
  "agree to all",
];
const SWITCH_TO_OTP_LOGIN_TEXTS = [
  "使用一次性验证码登录",
  "一次性验证码登录",
  "one-time passcode",
  "one time passcode",
  "email code",
  "验证码登录",
];
const SIGNUP_ENTRY_CLICK_TIMING = {
  preSettleMs: 600,
  postSettleMs: 1200,
};
const SIGNUP_ENTRY_TYPE_TIMING = {
  preSettleMs: 300,
  postSettleMs: 500,
};
const SIGNUP_STARTUP_WAIT_MS = 90000;
const SIGNUP_AUTHORIZE_TRANSITION_STABLE_MS = 30000;
const SIGNUP_CLOUDFLARE_TRANSITION_WAIT_MS = 60000;
const SIGNUP_EMAIL_SUBMISSION_TRANSITION_WAIT_MS = 90000;
const SIGNUP_EMAIL_STALL_RECOVERY_MS = 5000;
const SIGNUP_EMAIL_STALL_MAX_RECOVERIES = 2;
const SIGNUP_MODAL_CHECK_INTERVAL_MS = 1000;
const SIGNUP_MODAL_RETRY_CLICK_INTERVAL_MS = 5000;
const SIGNUP_URL_SUCCESS_STABLE_MS = 1200;
const SIGNUP_URL_SUCCESS_SETTLE_MS = 3000;

const signupStableAuthorizeHandoffs = new WeakMap<object, string>();

type SignupStepResult = {
  name: string;
  action: string;
  url: string;
  skipped: boolean;
};

type SignupPageState =
  | "entry"
  | "email"
  | "password"
  | "otp"
  | "about_you"
  | "oauth_handoff"
  | "unknown";

export async function runSignupFlow({
  page,
  config,
  context,
  artifactsDir,
  timeoutMs,
  logger,
}: {
  page: AutomationPage;
  config: AutomationConfig;
  context: AutomationIdentity;
  artifactsDir: string;
  timeoutMs: number;
  logger: RunLogger;
}): Promise<{ startUrl: string; finalUrl: string; stepResults: SignupStepResult[] }> {
  page.__assertNotStopped = context.assertNotStopped;
  const startUrl = resolveStartUrl(config);
  const scenario = config.signupScenario;
  const stepResults: SignupStepResult[] = [];

  logger?.action("打开起始页面", {
    url: startUrl,
    scenario,
  });
  const startupTimeoutMs = resolveSignupStartupTimeoutMs(timeoutMs);
  await navigateWithRetry(page, startUrl, startupTimeoutMs, logger, {
    allowBrowserRestartReplay: true,
  });
  await waitForCloudflareClear(page, startupTimeoutMs, logger, "Signup");
  await saveScreenshot(page, artifactsDir, "01-opened");
  logger?.success("起始页面已打开", {
    url: page.url(),
    scenario,
  });

  if (scenario === "chatgpt") {
    await runChatgptSignup({
      page,
      context,
      artifactsDir,
      timeoutMs,
      logger,
      stepResults,
    });
  } else if (scenario === "chatgpt-phone-first") {
    await runChatgptPhoneSignupFlow({
      page,
      context,
      artifactsDir,
      timeoutMs,
      logger,
      stepResults,
    });
  } else {
    throw new Error(`Unsupported signupScenario: ${scenario}`);
  }

  return {
    startUrl,
    finalUrl: page.url(),
    stepResults,
  };
}

async function runChatgptSignup({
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
  const steps = buildChatgptSignupSteps({
    page,
    context,
    artifactsDir,
    timeoutMs,
    logger,
  });

  for (const [index, step] of steps.entries()) {
    const shared = {
      page,
      logger,
      timeoutMs,
      stepResults,
      index,
      total: steps.length,
      name: step.name,
      action: step.action,
      selector: step.selector,
      text: step.text,
      execute: step.execute,
      artifactsDir,
    };

    if (step.shouldRun) {
      await runOptionalNamedStep({
        ...shared,
        shouldRun: step.shouldRun,
        isAlreadyComplete: step.isAlreadyComplete,
        reloadOnRetry: step.reloadOnRetry,
      });
      continue;
    }

    await runNamedStep({
      ...shared,
      reloadOnRetry: step.reloadOnRetry,
    });
  }
}

type SignupStepDefinition = {
  name: string;
  action: string;
  selector?: string | string[];
  text?: string;
  execute: () => Promise<void>;
  shouldRun?: () => Promise<boolean>;
  isAlreadyComplete?: () => Promise<boolean>;
  reloadOnRetry?: boolean;
};

function buildChatgptSignupSteps(params: {
  page: AutomationPage;
  context: AutomationIdentity;
  artifactsDir: string;
  timeoutMs: number;
  logger: RunLogger;
}): SignupStepDefinition[] {
  const { page, context, timeoutMs, logger } = params;
  const hasPassword = hasUsablePassword(context.password);

  return [
    {
      name: "open-signup-modal",
      action: "click",
      selector: CHATGPT_SIGNUP_BUTTON,
      shouldRun: async () => shouldRunSignupEntryStep(page),
      isAlreadyComplete: async () => isSignupEntryStepAlreadyComplete(page),
      reloadOnRetry: false,
      execute: async () => {
        await ensureSignupEntryOpened(page, timeoutMs);
      },
    },
    {
      name: "fill-email",
      action: "type",
      selector: CHATGPT_EMAIL_INPUT,
      shouldRun: async () => shouldRunSignupEmailStep(page),
      isAlreadyComplete: async () => isSignupEmailStepAlreadyComplete(page),
      reloadOnRetry: true,
      execute: async () => {
        if (await isSignupEmailStepAlreadyComplete(page)) {
          return;
        }
        await ensureSignupEmailForm(page, timeoutMs);
        await ensureSignupEmailEntered(page, context.email, timeoutMs);
        await assertSignupEmailEntryStillUsable(page);
      },
    },
    {
      name: "submit-email",
      action: "click",
      selector: CHATGPT_PRIMARY_SUBMIT,
      shouldRun: async () => shouldRunSignupEmailStep(page),
      isAlreadyComplete: async () => isSignupEmailStepAlreadyComplete(page),
      reloadOnRetry: false,
      execute: async () => {
        const submitEmail = async (): Promise<void> => {
          if (await isSignupEmailStepAlreadyComplete(page)) {
            return;
          }
          await ensureSignupEmailForm(page, timeoutMs);
          await ensureSignupEmailEntered(page, context.email, timeoutMs);
          context.mailVerificationRequestedAtMs = Date.now();
          await clickSignupFormSubmit(page, CHATGPT_EMAIL_INPUT, timeoutMs, SIGNUP_ENTRY_CLICK_TIMING);
        };

        await submitEmail();
        await waitForAnySuccess({
          page,
          timeoutMs: Math.max(timeoutMs, SIGNUP_EMAIL_SUBMISSION_TRANSITION_WAIT_MS),
          selectors: [CHATGPT_PASSWORD_INPUT, "input[name='current-password']", CHATGPT_OTP_INPUT],
          urls: ["/create-account/password", "/log-in/password", "/email-verification", "/email-otp", "/oauth/authorize", "/api/accounts/authorize"],
          logger,
          recoverEmailSubmission: submitEmail,
        });
      },
    },
    {
      name: "fill-password",
      action: "type",
      selector: CHATGPT_PASSWORD_INPUT,
      shouldRun: async () => hasPassword && await shouldRunSignupPasswordStep(page),
      isAlreadyComplete: async () => isSignupPasswordStepAlreadyComplete(page),
      execute: async () => {
        await ensureSignupPasswordStepReady(page, timeoutMs, logger);
        await ensureSignupPasswordEntered(page, context.password, timeoutMs);
      },
    },
    {
      name: "submit-password-step",
      action: "click",
      selector: CHATGPT_PRIMARY_SUBMIT,
      shouldRun: async () => hasPassword && await shouldRunSignupPasswordStep(page),
      isAlreadyComplete: async () => isSignupPasswordStepAlreadyComplete(page),
      execute: async () => {
        if (await isSignupPasswordStepAlreadyComplete(page)) {
          return;
        }
        await ensureSignupPasswordStepReady(page, timeoutMs, logger);
        await ensureSignupPasswordEntered(page, context.password, timeoutMs);
        const registerResponse = observeSignupRegisterResponse(page);
        context.mailVerificationRequestedAtMs = Date.now();
        await clickSignupFormSubmit(page, CHATGPT_PASSWORD_SELECTORS, timeoutMs);
        try {
          await waitForAnySuccess({
            page,
            timeoutMs,
            selectors: [CHATGPT_OTP_INPUT, "input[name='name']"],
            urls: ["/about-you"],
            logger,
            abortWhen: () => buildSignupRegisterAbortError(registerResponse),
          });
        } finally {
          registerResponse.dispose();
        }
      },
    },
    {
      name: "fill-verification-code",
      action: "type",
      selector: CHATGPT_OTP_INPUT,
      shouldRun: async () => shouldRunSignupOtpStep(page, hasPassword),
      isAlreadyComplete: async () => isSignupOtpStepAlreadyComplete(page),
      execute: async () => {
        await ensureSignupOtpStepReady(page, timeoutMs, logger, hasPassword);
        const code = await waitForSignupEmailVerificationCode(page, context, timeoutMs, logger);
        await typeIntoSelector(page, CHATGPT_OTP_INPUT, code, timeoutMs);
      },
    },
    {
      name: "submit-verification-code",
      action: "click",
      selector: CHATGPT_CONTINUE_SUBMIT_BUTTONS,
      shouldRun: async () => hasVisibleSignupOtpControls(page),
      isAlreadyComplete: async () => isSignupOtpStepAlreadyComplete(page),
      execute: async () => {
        await submitSignupOtpAndInlineProfile(page, context, timeoutMs, logger);
        await waitForAnySuccess({
          page,
          timeoutMs,
          urls: ["/about-you", "chatgpt.com", CHATGPT_WORKSPACE_SELECTION_URL],
          logger,
        });
      },
    },
  ];
}

async function runNamedStep({
  page,
  logger,
  timeoutMs,
  stepResults,
  index,
  total,
  name,
  action,
  selector = "",
  text = "",
  execute,
  isAlreadyComplete,
  after,
  reloadOnRetry = true,
  artifactsDir,
}: {
  page: AutomationPage;
  logger: RunLogger;
  timeoutMs: number;
  stepResults: SignupStepResult[];
  index: number;
  total: number;
  name: string;
  action: string;
  selector?: string | string[];
  text?: string;
  execute: () => Promise<void>;
  isAlreadyComplete?: () => Promise<boolean>;
  after?: (stepResult: SignupStepResult) => Promise<void>;
  reloadOnRetry?: boolean;
  artifactsDir: string;
}): Promise<void> {
  await assertPageNotStopped(page);
  logger?.step(`开始步骤 ${index + 1}/${total}: ${name}`, {
    action,
    selector: selector || text || "",
  });

  const outcome = await retryStep({
    page,
    timeoutMs,
    logger,
    name,
    execute,
    isAlreadyComplete,
    reloadOnRetry,
  });

  if (outcome === "advanced") {
    stepResults.push(createStepResult(page, { name, action }, true));
    logger?.info(`步骤跳过: ${name}`, {
      url: page.url(),
      reason: "page-state-already-advanced",
    });
    return;
  }

  const screenshotName = `${String(index + 2).padStart(2, "0")}-${slugify(name)}`;
  await saveScreenshot(page, artifactsDir, screenshotName);

  const stepResult = createStepResult(page, { name, action }, false);

  if (after) {
    await after(stepResult);
  }

  stepResults.push(stepResult);
  logger?.success(`步骤完成: ${name}`, {
    url: page.url(),
  });
}

async function runOptionalNamedStep({
  shouldRun,
  stepResults,
  logger,
  name,
  action,
  selector = "",
  text = "",
  page,
  timeoutMs,
  ...rest
}: {
  shouldRun: () => Promise<boolean>;
  stepResults: SignupStepResult[];
  logger: RunLogger;
  name: string;
  action: string;
  selector?: string | string[];
  text?: string;
  page: AutomationPage;
  timeoutMs: number;
  index: number;
  total: number;
  execute: () => Promise<void>;
  isAlreadyComplete?: () => Promise<boolean>;
  reloadOnRetry?: boolean;
  artifactsDir: string;
}): Promise<void> {
  const allowed = await shouldRunOptionalStep({
    page,
    timeoutMs,
    logger,
    name,
    shouldRun,
    isAlreadyComplete: rest.isAlreadyComplete,
  });
  if (!allowed) {
    stepResults.push(createStepResult(page, { name, action }, true));
    logger?.info(`步骤跳过: ${name}`, {
      url: page.url(),
      reason: "run-condition-not-met",
      selector: selector || text || "",
    });
    return;
  }

  await runNamedStep({
    page,
    logger,
    timeoutMs,
    stepResults,
    name,
    action,
    selector,
    text,
    ...rest,
  });
}

async function shouldRunOptionalStep(params: {
  page: AutomationPage;
  timeoutMs: number;
  logger: RunLogger;
  name: string;
  shouldRun: () => Promise<boolean>;
  isAlreadyComplete?: () => Promise<boolean>;
}): Promise<boolean> {
  const { page, timeoutMs, logger, name, shouldRun, isAlreadyComplete } = params;
  await waitForCurrentStepEntryReady(page, timeoutMs, logger, name);
  if (isAlreadyComplete && await isAlreadyComplete()) {
    return false;
  }
  if (await shouldRun()) {
    return true;
  }

  try {
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: Math.min(1500, timeoutMs),
      postIdleDelayMs: resolveFlowDelayMs(page),
    });
  } catch {
    logger?.warn("步骤跳过前的页面稳定等待失败，按当前页面状态继续判定", {
      step: name,
      url: page.url(),
    });
  }

  if (isAlreadyComplete && await isAlreadyComplete()) {
    return false;
  }

  return shouldRun();
}

async function assertSignupEmailEntryStillUsable(page: AutomationPage): Promise<void> {
  if (await isOpenAiErrorPage(page)) {
    throw new Error(`signup_email_entry_error_page: ${String(page.url?.() || "")}`);
  }

  const state = await detectSignupPageState(page);
  if (state === "unknown") {
    throw new Error(`signup_email_entry_lost: ${String(page.url?.() || "")}`);
  }
}

async function waitForCurrentStepEntryReady(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
  stepName: string,
): Promise<void> {
  const deadline = Date.now() + Math.min(timeoutMs, SIGNUP_EMAIL_SUBMISSION_TRANSITION_WAIT_MS);
  let authorizeTransitionFirstSeenAt = 0;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const currentUrl = String(page.url?.() || "");

    if (isCloudflareChallengeUrl(currentUrl)) {
      await waitForCloudflareClear(
        page,
        Math.min(SIGNUP_CLOUDFLARE_TRANSITION_WAIT_MS, Math.max(1000, deadline - Date.now())),
        logger,
        "Signup",
      ).catch(() => false);
      await waitForPageSettled(page, timeoutMs, {
        timeoutMs: Math.min(SIGNUP_URL_SUCCESS_SETTLE_MS, Math.max(1000, deadline - Date.now())),
        postIdleDelayMs: resolveFlowDelayMs(page),
      }).catch(() => undefined);
      continue;
    }

    if (!isSignupAuthorizeTransitionUrl(currentUrl) || isStableSignupAuthorizeHandoff(page, currentUrl)) {
      return;
    }

    if (authorizeTransitionFirstSeenAt <= 0) {
      authorizeTransitionFirstSeenAt = Date.now();
      logger?.step?.("Signup 等待当前步骤入口稳定", {
        step: stepName,
        url: currentUrl,
      });
    }

    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: Math.min(SIGNUP_URL_SUCCESS_SETTLE_MS, Math.max(1000, deadline - Date.now())),
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);

    const nextUrl = String(page.url?.() || "");
    if (!isSignupAuthorizeTransitionUrl(nextUrl)) {
      return;
    }

    if (Date.now() - authorizeTransitionFirstSeenAt >= SIGNUP_AUTHORIZE_TRANSITION_STABLE_MS) {
      markStableSignupAuthorizeHandoff(page, nextUrl);
      return;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
}

export async function shouldRunSignupOtpStep(page: AutomationPage, hasPassword: boolean): Promise<boolean> {
  const state = await detectSignupPageState(page);
  if (state === "otp") {
    return hasAnySelector(page, [CHATGPT_OTP_INPUT]);
  }
  if (state === "about_you" && await hasAnySelector(page, [CHATGPT_OTP_INPUT])) {
    return true;
  }
  return !hasPassword && state === "password";
}

async function hasVisibleSignupOtpControls(page: AutomationPage): Promise<boolean> {
  return (await hasAnySelector(page, [CHATGPT_OTP_INPUT])) && (await hasAnySelector(page, CHATGPT_SUBMIT_SELECTORS));
}

async function ensureSignupOtpStepReady(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
  hasPassword: boolean,
): Promise<void> {
  const state = await detectSignupPageState(page);
  if (state === "otp") {
    return;
  }

  if (!hasPassword && state === "password") {
    await ensureSignupPasswordStepReady(page, timeoutMs, logger);
    await switchToSignupEmailOtpLogin(page, timeoutMs);
    await waitForAnySuccess({
      page,
      timeoutMs,
      selectors: [CHATGPT_OTP_INPUT],
      logger,
    });
    return;
  }

  throw new Error(`当前页面还没进入验证码步骤: ${String(page.url?.() || "")}`);
}

async function retryStep(params: {
  page: AutomationPage;
  timeoutMs: number;
  logger: RunLogger;
  name: string;
  execute: () => Promise<void>;
  isAlreadyComplete?: () => Promise<boolean>;
  reloadOnRetry?: boolean;
}): Promise<"executed" | "advanced"> {
  const { page, timeoutMs, logger, name, execute, isAlreadyComplete, reloadOnRetry = true } = params;
  const attempts = 3;
  let lastError: unknown = null;

  if (isAlreadyComplete && await isAlreadyComplete()) {
    return "advanced";
  }

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await assertPageNotStopped(page);
    try {
      await execute();
      return "executed";
    } catch (error) {
      lastError = error;
      if (isAlreadyComplete && await isAlreadyComplete()) {
        return "advanced";
      }
      if (isNonRetryableSignupStepError(error)) {
        throw error;
      }
      const cloudflareCleared = await waitForCloudflareClear(page, timeoutMs, logger, name).catch(() => false);
      if (cloudflareCleared) {
        if (isAlreadyComplete && await isAlreadyComplete()) {
          return "advanced";
        }
        continue;
      }
      logger?.warn("步骤执行失败，准备重试", {
        step: name,
        attempt,
        message: errorMessage(error),
      });
      if (attempt < attempts && reloadOnRetry) {
        if (isAlreadyComplete && await isAlreadyComplete()) {
          return "advanced";
        }
        await safeReload(page, timeoutMs, logger);
      }
    }
  }

  throw lastError ?? new Error(`步骤执行失败: ${name}`);
}

function isNonRetryableSignupStepError(error: unknown): boolean {
  const detail = errorMessage(error);
  return detail.includes("signup_register_429");
}

async function navigateWithRetry(
  page: AutomationPage,
  url: string,
  timeoutMs: number,
  logger: RunLogger,
  options: { allowBrowserRestartReplay?: boolean } = {},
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
        url,
        attempt,
        message: errorMessage(error),
      });
      if (attempt < attempts) {
        if (await recoverNavigationWithFreshPage(page, error, logger, "Signup")) {
          continue;
        }
        await safeReload(page, timeoutMs, logger);
      }
    }
  }
  if (options.allowBrowserRestartReplay && isTransientNavigationFailure(page, lastError)) {
    throw createStartupNavigationReplayableError(url, lastError, page);
  }
  throw lastError ?? new Error(`页面打开失败: ${url}`);
}

async function safeReload(page: AutomationPage, timeoutMs: number, logger?: RunLogger): Promise<void> {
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

function resolveStartUrl(config: AutomationConfig): string {
  if (config.startUrl) {
    return config.startUrl;
  }

  return "https://chatgpt.com";
}

type InteractionTimingOptions = {
  preSettleMs?: number;
  postSettleMs?: number;
};

async function clickSelector(
  page: AutomationPage,
  selector: string | string[],
  timeoutMs: number,
  timing: InteractionTimingOptions = {},
  logger?: RunLogger,
  label = "Signup",
): Promise<void> {
  const targetSelector = await findFirstVisibleSelector(page, toArray(selector), timeoutMs);
  if (!targetSelector) {
    throw new Error(`未找到可点击元素: ${formatForLog(selector)}`);
  }
  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await page.click(targetSelector, {
        timeout: timeoutMs,
      });
    },
    {
      logger,
      label,
      preSettleMs: timing.preSettleMs ?? 4000,
      postSettleMs: timing.postSettleMs ?? 5000,
    },
  );
}

async function clickSignupFormSubmit(
  page: AutomationPage,
  inputSelectors: string[],
  timeoutMs: number,
  timing: InteractionTimingOptions = {},
): Promise<void> {
  await assertPageNotStopped(page);
  const externalAuthHost = resolveExternalSignupAuthHost(page.url());
  if (externalAuthHost) {
    throw new Error(`注册流程误入第三方登录页面: ${externalAuthHost}`);
  }
  await delayWithPageStopCheck(page, timing.preSettleMs ?? 0);

  const clicked = Boolean(await page.evaluate((params: {
    selectors: string[];
    submitLabels: string[];
    providerMarkers: string[];
  }) => {
    const { selectors, submitLabels, providerMarkers } = params;
    const normalize = (value: unknown): string => String(value || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const isVisible = (element: Element): boolean => {
      const target = element as HTMLElement;
      const rect = target.getBoundingClientRect();
      const style = window.getComputedStyle(target);
      return rect.width > 0
        && rect.height > 0
        && style.display !== "none"
        && style.visibility !== "hidden";
    };
    const isEnabled = (element: Element): boolean => {
      const target = element as HTMLButtonElement;
      return !target.disabled
        && !target.matches(":disabled")
        && target.getAttribute("aria-disabled") !== "true";
    };
    const describeControl = (element: Element): string => normalize([
      element.textContent,
      element.getAttribute("value"),
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.getAttribute("name"),
      element.getAttribute("id"),
      element.getAttribute("data-testid"),
      element.getAttribute("data-provider"),
      element.getAttribute("formaction"),
    ].filter(Boolean).join(" "));
    const isSocialProviderControl = (element: Element): boolean => {
      const descriptor = describeControl(element);
      return providerMarkers.some(marker => descriptor.includes(marker));
    };
    const inputs = selectors.flatMap(selector => Array.from(document.querySelectorAll(selector)));
    const input = inputs.find(isVisible) as HTMLInputElement | undefined;
    if (!input) {
      return false;
    }

    const scopes: ParentNode[] = [];
    const form = input.form || input.closest("form");
    const dialog = input.closest("[role='dialog'], #modal-no-auth-login, [data-testid='login-form']");
    const addScope = (scope: ParentNode | null | undefined): void => {
      if (scope && !scopes.includes(scope)) {
        scopes.push(scope);
      }
    };
    addScope(form);
    addScope(dialog);
    addScope(input.parentElement);

    const candidates = scopes.flatMap(scope => Array.from(scope.querySelectorAll(
      "button[type='submit']:not([data-composer-submit]), input[type='submit']",
    )))
      .filter((control, index, controls) => controls.indexOf(control) === index)
      .filter(control => isVisible(control) && isEnabled(control) && !isSocialProviderControl(control));
    const target = candidates.find(control => submitLabels.includes(describeControl(control)))
      || candidates[0];
    if (!target) {
      return false;
    }
    (target as HTMLElement).click();
    return true;
  }, {
    selectors: inputSelectors,
    submitLabels: SIGNUP_FORM_SUBMIT_LABELS,
    providerMarkers: SIGNUP_SOCIAL_PROVIDER_MARKERS,
  }).catch(() => false));

  if (!clicked) {
    throw new Error("未找到当前注册表单的可提交按钮");
  }

  await waitForPageSettled(page, timeoutMs, {
    timeoutMs: Math.min(5000, timeoutMs),
    postIdleDelayMs: timing.postSettleMs ?? 0,
  }).catch(() => undefined);
}

async function clickByText(page: AutomationPage, text: string | string[], timeoutMs: number): Promise<void> {
  const candidates = Array.isArray(text) ? text : [text];
  const patterns = candidates
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  if (!patterns.length) {
    throw new Error("clickText 缺少可用文案");
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    for (const pattern of patterns) {
      const textSelector = `text=/${escapeRegExp(pattern)}/i`;
      if (await page.isVisible(textSelector).catch(() => false)) {
        await runGuardedPageAction(
          page,
          timeoutMs,
          async () => {
            await page.click(textSelector, {
              timeout: timeoutMs,
            });
          },
          {
            label: "Signup",
            preSettleMs: 0,
            postSettleMs: 5000,
          },
        );
        return;
      }
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error(`clickText 未找到目标文案: ${patterns.join(" | ")}`);
}

async function typeIntoSelector(
  page: AutomationPage,
  selector: string | string[],
  value: unknown,
  timeoutMs: number,
  timing: InteractionTimingOptions = {},
  logger?: RunLogger,
  label = "Signup",
): Promise<void> {
  const targetSelector = await findFirstVisibleSelector(page, toArray(selector), timeoutMs);
  if (!targetSelector) {
    throw new Error(`未找到可输入元素: ${formatForLog(selector)}`);
  }
  await runGuardedPageAction(
    page,
    timeoutMs,
    async () => {
      await typeLikeHuman(page, targetSelector, value, timeoutMs, {
        charDelayMs: Math.max(25, Math.round(resolveFlowDelayMs(page) / 3)),
        postTypeDelayMs: resolveFlowDelayMs(page),
      });
    },
    {
      logger,
      label,
      preSettleMs: timing.preSettleMs ?? 4000,
      postSettleMs: timing.postSettleMs ?? 3000,
    },
  );
}

async function submitSignupOtpAndInlineProfile(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  await ensureSignupOtpCodeEntered(page, context, timeoutMs, logger);
  await fillInlineSignupAboutYouFields(page, context, timeoutMs, logger);
  await ensureInlineSignupRequiredFieldsReady(page, context, timeoutMs);
  if (await hasInvalidSignupOtpError(page)) {
    throw new Error("signup_email_otp_invalid");
  }

  await clickSignupContinueSubmit(page, timeoutMs);
  if (await hasInvalidSignupOtpError(page)) {
    throw new Error("signup_email_otp_invalid");
  }
}

async function clickSignupContinueSubmit(page: AutomationPage, timeoutMs: number): Promise<void> {
  const clicked = await page.evaluate(() => {
    const isVisible = (element: Element) => {
      const target = element as HTMLElement;
      const rect = target.getBoundingClientRect();
      const style = window.getComputedStyle(target);
      return rect.width > 0
        && rect.height > 0
        && style.display !== "none"
        && style.visibility !== "hidden";
    };
    const isResendButton = (button: HTMLButtonElement) => {
      const text = String(button.innerText || button.textContent || "").trim().toLowerCase();
      const name = String(button.getAttribute("name") || "").toLowerCase();
      const value = String(button.getAttribute("value") || "").toLowerCase();
      return text.includes("重新发送")
        || text.includes("resend")
        || (name === "intent" && value === "resend");
    };
    const buttons = Array.from(document.querySelectorAll("button[type='submit']:not([data-composer-submit]), button:not([data-composer-submit])")) as HTMLButtonElement[];
    const target = buttons.find((button) => {
      const text = String(button.innerText || button.textContent || "").trim().toLowerCase();
      return !button.disabled
        && !button.matches(":disabled")
        && isVisible(button)
        && !isResendButton(button)
        && (text.includes("继续") || text.includes("continue"));
    }) || buttons.find((button) => !button.disabled && !button.matches(":disabled") && isVisible(button) && !isResendButton(button));
    if (!target) {
      return false;
    }
    target.click();
    return true;
  }).catch(() => false);

  if (clicked) {
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
    return;
  }

  await clickSelector(page, CHATGPT_CONTINUE_SUBMIT_BUTTONS, timeoutMs);
}

async function waitForSignupEmailVerificationCode(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<string> {
  return waitForVerificationCodeWithResend({
    context,
    logger: logger as RunLogger,
    page,
    timeoutMs: Math.max(timeoutMs, MAIL_VERIFICATION_TIMEOUT_MS),
  });
}

async function ensureInlineSignupRequiredFieldsReady(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
): Promise<void> {
  const readyHandle = await page.waitForFunction((targetBirthdate: string) => {
    const visibleValue = (selector: string) => {
      const input = document.querySelector<HTMLInputElement>(selector);
      if (!input) {
        return true;
      }
      const rect = input.getBoundingClientRect();
      const style = window.getComputedStyle(input);
      if (
        rect.width <= 0
        || rect.height <= 0
        || style.display === "none"
        || style.visibility === "hidden"
      ) {
        return true;
      }
      return Boolean(input.value.trim());
    };
    const normalizeDate = (value: string) => String(value || "").replace(/\D+/g, "");
    const visibleBirthdate = (selectors: string[]) => {
      for (const selector of selectors) {
        const input = document.querySelector<HTMLInputElement>(selector);
        if (!input) {
          continue;
        }
        const rect = input.getBoundingClientRect();
        const style = window.getComputedStyle(input);
        if (
          rect.width <= 0
          || rect.height <= 0
          || style.display === "none"
          || style.visibility === "hidden"
        ) {
          continue;
        }
        return normalizeDate(input.value) === normalizeDate(targetBirthdate);
      }
      return true;
    };
    const codeOk = visibleValue("input[name='code']");
    const nameOk = visibleValue("input[name='name']");
    const birthdateOk = visibleBirthdate([
      "input[name='birthdate']",
      "input[name='birthday']",
      "input[name='date_of_birth']",
      "input[autocomplete='bday']",
      "input[aria-label*='生日日期']",
      "input[aria-label*='生日']",
      "input[placeholder*='生日日期']",
      "input[placeholder*='生日']",
      "input[placeholder*='出生']",
    ]);
    const requiredCheckboxes = Array.from(document.querySelectorAll<HTMLInputElement>("input[type='checkbox']"))
      .filter(input => !input.disabled);
    const checkboxOk = requiredCheckboxes.every(input => input.checked);
    const isVisibleButton = (button: HTMLButtonElement) => {
      const rect = button.getBoundingClientRect();
      const style = window.getComputedStyle(button);
      return rect.width > 0
        && rect.height > 0
        && style.display !== "none"
        && style.visibility !== "hidden";
    };
    const isResendButton = (button: HTMLButtonElement) => {
      const text = String(button.textContent || "").toLowerCase();
      const name = String(button.getAttribute("name") || "").toLowerCase();
      const value = String(button.getAttribute("value") || "").toLowerCase();
      return text.includes("resend")
        || text.includes("重新发送")
        || text.includes("重发")
        || (name === "intent" && value === "resend");
    };
    const buttons = Array.from(document.querySelectorAll("button[type='submit'], button")) as HTMLButtonElement[];
    const continueButton = buttons.find((button) => {
      const text = String(button.textContent || "").toLowerCase();
      return !button.disabled
        && !button.matches(":disabled")
        && isVisibleButton(button)
        && !isResendButton(button)
        && (
          text.includes("continue")
          || text.includes("继续")
          || text.includes("完成")
          || text.includes("创建")
          || text.includes("create")
        );
    }) || buttons.find((button) => {
      return !button.disabled
        && !button.matches(":disabled")
        && isVisibleButton(button)
        && !isResendButton(button);
    });
    const submitReady = Boolean(continueButton && !continueButton.disabled && !continueButton.matches(":disabled"));
    return codeOk && nameOk && birthdateOk && checkboxOk && submitReady;
  }, context.birthdate, { timeout: Math.max(1000, Math.min(timeoutMs, 15000)) }).catch(() => null);

  if (!readyHandle) {
    throw new Error("signup_inline_required_fields_not_ready");
  }
}

async function ensureSignupOtpCodeEnteredFromContext(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
): Promise<void> {
  const code = String(context.verificationCode || "").trim();
  if (!code) {
    return;
  }
  await ensureInputValue(page, CHATGPT_OTP_INPUT, code, timeoutMs);
}

async function ensureSignupOtpCodeEntered(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  if (!(await hasAnySelector(page, [CHATGPT_OTP_INPUT]))) {
    return;
  }

  if (!String(context.verificationCode || "").trim()) {
    logger?.mail("Signup 验证码框已出现，开始拉取邮箱验证码", {
      email: context.email,
      url: String(page.url?.() || ""),
    });
    await waitForSignupEmailVerificationCode(page, context, timeoutMs, logger);
  }

  await ensureSignupOtpCodeEnteredFromContext(page, context, timeoutMs);
}

async function fillInlineSignupAboutYouFields(
  page: AutomationPage,
  context: AutomationIdentity,
  timeoutMs: number,
  logger?: RunLogger,
): Promise<void> {
  let changed = false;

  if (await hasAnySelector(page, CHATGPT_NAME_INPUT)) {
    await ensureInputValue(page, CHATGPT_NAME_INPUT, context.name, timeoutMs);
    changed = true;
  }

  if (await hasAnySelector(page, CHATGPT_AGE_INPUT)) {
    await ensureInputValue(page, CHATGPT_AGE_INPUT, context.age, timeoutMs);
    changed = true;
  }

  if (await hasAnySelector(page, CHATGPT_BIRTHDATE_INPUT)) {
    await ensureInputValue(page, CHATGPT_BIRTHDATE_INPUT, formatSignupBirthdateForVisibleInput(context.birthdate), timeoutMs);
    changed = true;
  }

  const checked = await acceptInlineSignupRequiredCheckboxes(page);
  if (checked > 0) {
    changed = true;
  }

  if (changed) {
    logger?.action("Signup 同屏资料字段已补填", {
      url: String(page.url?.() || ""),
      checked,
    });
  }
}

function formatSignupBirthdateForVisibleInput(birthdate: string): string {
  const parts = String(birthdate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!parts) {
    return String(birthdate || "").trim();
  }
  return `${parts[1]}/${parts[2]}/${parts[3]}`;
}

async function hasInvalidSignupOtpError(page: AutomationPage): Promise<boolean> {
  return Boolean(await page.evaluate(() => {
    const text = String(document.body?.innerText || "").toLowerCase();
    return text.includes("代码不正确")
      || text.includes("验证码不正确")
      || text.includes("验证码无效")
      || text.includes("code is incorrect")
      || text.includes("invalid code");
  }).catch(() => false));
}

async function ensureInputValue(
  page: AutomationPage,
  selector: string | string[],
  value: unknown,
  timeoutMs: number,
): Promise<void> {
  const targetSelector = await findFirstVisibleSelector(page, toArray(selector), timeoutMs);
  if (!targetSelector) {
    return;
  }

  const current = await readInputValue(page, targetSelector);
  if (current.trim() === String(value ?? "").trim()) {
    return;
  }

  await typeIntoSelector(page, targetSelector, value, timeoutMs);
}

async function acceptInlineSignupRequiredCheckboxes(page: AutomationPage): Promise<number> {
  return Number(await page.evaluate((agreeAllTexts: string[]) => {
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
      if (!agreeAllTexts.some((pattern) => text.includes(normalize(pattern)))) {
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
  }, CHATGPT_AGREE_ALL_TEXTS).catch(() => 0));
}

export async function waitForAnySuccess({
  page,
  timeoutMs,
  selectors = [],
  urls = [],
  logger,
  abortWhen,
  recoverEmailSubmission,
}: {
  page: AutomationPage;
  timeoutMs: number;
  selectors?: string[];
  urls?: string[];
  logger?: RunLogger;
  abortWhen?: () => Error | null;
  recoverEmailSubmission?: () => Promise<void>;
}): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let errorPageRecoveryCount = 0;
  let lastSignupState = "";
  let emailStateFirstSeenAt = 0;
  let emailRecoveryCount = 0;
  let externalAuthRecoveryCount = 0;
  let authorizeTransitionFirstSeenAt = 0;
  let urlSuccessCandidate = "";
  let urlSuccessFirstSeenAt = 0;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    const externalAuthHost = resolveExternalSignupAuthHost(page.url());
    if (externalAuthHost) {
      if (!recoverEmailSubmission || externalAuthRecoveryCount >= SIGNUP_EMAIL_STALL_MAX_RECOVERIES) {
        throw new Error(`注册流程误入第三方登录页面: ${externalAuthHost}`);
      }
      externalAuthRecoveryCount += 1;
      logger?.warn("邮箱提交误入第三方登录，返回 OpenAI 邮箱表单", {
        providerHost: externalAuthHost,
        attempt: externalAuthRecoveryCount,
      });
      await recoverEmailSubmission();
      continue;
    }
    const abortError = abortWhen?.();
    if (abortError) {
      throw abortError;
    }

    const signupState = await detectSignupPageState(page).catch(() => "unknown");
    if (signupState !== "unknown" && signupState !== lastSignupState) {
      logger?.step?.(`Signup 页面状态: ${signupState}`, {
        url: page.url(),
      });
      lastSignupState = signupState;
    }

    if (signupState === "email") {
      if (emailStateFirstSeenAt <= 0) {
        emailStateFirstSeenAt = Date.now();
      } else if (
        recoverEmailSubmission
        && Date.now() - emailStateFirstSeenAt >= SIGNUP_EMAIL_STALL_RECOVERY_MS
      ) {
        if (emailRecoveryCount >= SIGNUP_EMAIL_STALL_MAX_RECOVERIES) {
          throw new Error("邮箱提交后页面未推进");
        }
        emailRecoveryCount += 1;
        logger?.warn("提交邮箱后页面仍停留在邮箱页，重新填写并提交", {
          attempt: emailRecoveryCount + 1,
          url: page.url(),
        });
        await recoverEmailSubmission();
        emailStateFirstSeenAt = Date.now();
        continue;
      }
    } else {
      emailStateFirstSeenAt = 0;
    }

    if (selectors.length && await hasAnySelector(page, selectors)) {
      return;
    }

    if (expectsEmailVerificationReady(urls) && await hasEmailVerificationReadySignal(page)) {
      return;
    }

    if (urls.length) {
      const currentUrl = String(page.url() || "");
      let urlSuccessMatched = false;
      if (isSignupAuthorizeTransitionUrl(currentUrl)) {
        if (authorizeTransitionFirstSeenAt <= 0) {
          authorizeTransitionFirstSeenAt = Date.now();
        }
        if (
          !isCloudflareChallengeUrl(currentUrl)
          && Date.now() - authorizeTransitionFirstSeenAt >= SIGNUP_AUTHORIZE_TRANSITION_STABLE_MS
          && urls.some((url) => isSuccessUrlMatch(currentUrl, url))
        ) {
          markStableSignupAuthorizeHandoff(page, currentUrl);
          return;
        }
      } else {
        authorizeTransitionFirstSeenAt = 0;
      }

      if (
        !isSignupAuthorizeTransitionUrl(currentUrl)
        && !isCloudflareChallengeUrl(currentUrl)
        && urls.some((url) => isSuccessUrlMatch(currentUrl, url))
      ) {
        urlSuccessMatched = true;
      }

      if (urlSuccessMatched) {
        if (urlSuccessCandidate !== currentUrl) {
          urlSuccessCandidate = currentUrl;
          urlSuccessFirstSeenAt = Date.now();
          await waitForPageSettled(page, timeoutMs, {
            timeoutMs: Math.min(SIGNUP_URL_SUCCESS_SETTLE_MS, Math.max(1000, deadline - Date.now())),
            postIdleDelayMs: resolveFlowDelayMs(page),
          }).catch(() => undefined);
          await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
          continue;
        }

        if (Date.now() - urlSuccessFirstSeenAt >= SIGNUP_URL_SUCCESS_STABLE_MS) {
          return;
        }
      } else {
        urlSuccessCandidate = "";
        urlSuccessFirstSeenAt = 0;
      }
    }

    if (await isOpenAiErrorPage(page)) {
      errorPageRecoveryCount += 1;
      logger?.warn("步骤过渡进入错误页，尝试恢复", {
        recoveries: errorPageRecoveryCount,
        url: String(page.url?.() || ""),
        expectedSelectors: selectors,
        expectedUrls: urls,
      });
      await recoverSignupTransitionErrorPage(page, timeoutMs, logger);
      if (errorPageRecoveryCount >= 3 && await isOpenAiErrorPage(page)) {
        throw new Error("signup_transition_error_page_unrecoverable");
      }
      await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
      continue;
    }

    if (await waitForCloudflareClear(
      page,
      Math.min(SIGNUP_CLOUDFLARE_TRANSITION_WAIT_MS, Math.max(1000, deadline - Date.now())),
      logger,
      "Signup",
    ).catch(() => false)) {
      await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
      continue;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  if (selectors.length) {
    throw new Error(`未找到目标元素: ${formatForLog(selectors)}`);
  }

  if (urls.length) {
    throw new Error(`页面未进入目标 URL: ${urls.join(" | ")}`);
  }
}

async function recoverSignupTransitionErrorPage(page: AutomationPage, timeoutMs: number, logger?: RunLogger): Promise<void> {
  if (await clickSignupErrorRetryButton(page, timeoutMs)) {
    logger?.warn("错误页已点击重试按钮，继续等待页面恢复", {
      url: String(page.url?.() || ""),
    });
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => {});
    return;
  }

  logger?.warn("错误页未找到重试按钮，改用刷新恢复", {
    url: String(page.url?.() || ""),
  });
  await safeReload(page, timeoutMs, logger);
}

async function clickSignupErrorRetryButton(page: AutomationPage, timeoutMs: number): Promise<boolean> {
  const selectors = [
    "text=/重试/i",
    "text=/再试一次/i",
    "text=/try again/i",
    "text=/retry/i",
  ];

  for (const selector of selectors) {
    if (!(await page.isVisible?.(selector).catch(() => false))) {
      continue;
    }
    await page.click(selector, {
      timeout: Math.min(timeoutMs, 3000),
    }).catch(async () => {
      await page.click(selector, {
        timeout: Math.min(timeoutMs, 3000),
        force: true,
      }).catch(() => {});
    });
    return true;
  }

  return false;
}

async function dismissChatgptCookieBanner(page: AutomationPage): Promise<boolean> {
  return Boolean(await page.evaluate((labels: string[]) => {
    const candidates = Array.from(document.querySelectorAll("button"));
    const target = candidates.find((node) => {
      const element = node as HTMLButtonElement;
      const text = String(element.innerText || element.textContent || "").trim().toLowerCase();
      if (!text || !labels.some((label) => text.includes(label.toLowerCase()))) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return !element.disabled
        && style.visibility !== "hidden"
        && style.display !== "none"
        && element.getBoundingClientRect().width > 0
        && element.getBoundingClientRect().height > 0;
    });
    if (!target) {
      return false;
    }
    (target as HTMLButtonElement).click();
    return true;
  }, CHATGPT_COOKIE_BANNER_BUTTON_TEXTS).catch(() => false));
}

export async function ensureSignupEmailForm(page: AutomationPage, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastEntryOpenAttemptAt = 0;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    if (await recoverExternalSignupAuthPage(page, timeoutMs)) {
      lastEntryOpenAttemptAt = 0;
      continue;
    }
    const state = await detectSignupPageState(page);
    if (state !== "entry" && state !== "unknown") {
      return;
    }

    if (await hasAnySelector(page, CHATGPT_EMAIL_INPUT)) {
      return;
    }

    await dismissChatgptCookieBanner(page).catch(() => undefined);

    if (await hasEmailLoginButton(page)) {
      await clickSelector(page, CHATGPT_EMAIL_LOGIN_BUTTON, timeoutMs, SIGNUP_ENTRY_CLICK_TIMING);
      lastEntryOpenAttemptAt = Date.now();
      continue;
    }

    if (await hasChatgptSignupEntry(page)) {
      if (
        lastEntryOpenAttemptAt > 0
        && Date.now() - lastEntryOpenAttemptAt < Math.min(timeoutMs, SIGNUP_MODAL_RETRY_CLICK_INTERVAL_MS)
      ) {
        await delayWithPageStopCheck(
          page,
          Math.min(
            SIGNUP_MODAL_CHECK_INTERVAL_MS,
            Math.max(40, deadline - Date.now()),
          ),
        );
        continue;
      }
      await clickChatgptSignupEntryButton(page, timeoutMs);
      lastEntryOpenAttemptAt = Date.now();
      await waitForSignupEntryTransition(page, deadline).catch(() => undefined);
      continue;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error(`未找到目标元素: ${formatForLog(CHATGPT_EMAIL_INPUT)}`);
}

async function ensureSignupEntryOpened(page: AutomationPage, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastEntryOpenAttemptAt = 0;

  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    if (await isSignupEntryStepAlreadyComplete(page)) {
      return;
    }
    if (await hasAnySelector(page, CHATGPT_EMAIL_INPUT) || await hasEmailLoginButton(page)) {
      return;
    }

    await dismissChatgptCookieBanner(page).catch(() => undefined);

    if (await hasChatgptSignupEntry(page)) {
      if (
        lastEntryOpenAttemptAt > 0
        && Date.now() - lastEntryOpenAttemptAt < Math.min(timeoutMs, SIGNUP_MODAL_RETRY_CLICK_INTERVAL_MS)
      ) {
        await delayWithPageStopCheck(
          page,
          Math.min(
            SIGNUP_MODAL_CHECK_INTERVAL_MS,
            Math.max(40, deadline - Date.now()),
          ),
        );
        continue;
      }
      await clickChatgptSignupEntryButton(page, timeoutMs);
      lastEntryOpenAttemptAt = Date.now();
      await waitForSignupEntryTransition(page, deadline).catch(() => undefined);
      continue;
    }

    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }

  throw new Error(`未打开注册入口: ${formatForLog(CHATGPT_SIGNUP_BUTTON)}`);
}

async function clickChatgptSignupEntryButton(page: AutomationPage, timeoutMs: number): Promise<void> {
  const clickedByDom = await clickVisibleElementInPage(page, "[data-testid='signup-button']");
  const clickedByText = clickedByDom
    ? false
    : await clickVisibleElementByTextInPage(page, CHATGPT_SIGNUP_ENTRY_TEXTS);
  if (clickedByDom || clickedByText) {
    await delayWithPageStopCheck(page, SIGNUP_ENTRY_CLICK_TIMING.postSettleMs);
    return;
  }

  await clickSelector(page, CHATGPT_SIGNUP_BUTTON, timeoutMs, SIGNUP_ENTRY_CLICK_TIMING);
}

async function clickVisibleElementInPage(page: AutomationPage, selector: string): Promise<boolean> {
  return Boolean(await page.evaluate((targetSelector: string) => {
    const element = document.querySelector(targetSelector) as HTMLElement | null;
    if (!element) {
      return false;
    }
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    if (
      rect.width <= 0
      || rect.height <= 0
      || style.display === "none"
      || style.visibility === "hidden"
      || element.hasAttribute("disabled")
      || element.getAttribute("aria-disabled") === "true"
    ) {
      return false;
    }
    element.scrollIntoView({ block: "center", inline: "center" });
    element.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true, view: window }));
    element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
    element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
    element.click();
    return true;
  }, selector).catch(() => false));
}

async function hasChatgptSignupEntry(page: AutomationPage): Promise<boolean> {
  return await hasAnySelector(page, CHATGPT_SIGNUP_BUTTON)
    || await hasVisibleElementByTextInPage(page, CHATGPT_SIGNUP_ENTRY_TEXTS);
}

async function hasVisibleElementByTextInPage(page: AutomationPage, patterns: string[]): Promise<boolean> {
  if (typeof page.evaluate !== "function") {
    return false;
  }
  return Boolean(await page.evaluate((values: string[]) => {
    const normalizedValues = values
      .map(value => String(value || "").replace(/\s+/g, " ").trim().toLowerCase())
      .filter(Boolean);
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], [role='link']"));
    return candidates.some((element) => {
      const target = element as HTMLButtonElement | HTMLAnchorElement;
      const text = String([
        target.textContent,
        target.getAttribute("aria-label"),
        target.getAttribute("title"),
      ].filter(Boolean).join(" ")).replace(/\s+/g, " ").trim().toLowerCase();
      const style = window.getComputedStyle(target);
      const rect = target.getBoundingClientRect();
      return Boolean(text)
        && normalizedValues.some(value => text.includes(value))
        && !target.hasAttribute("disabled")
        && target.getAttribute("aria-disabled") !== "true"
        && style.display !== "none"
        && style.visibility !== "hidden"
        && rect.width > 0
        && rect.height > 0;
    });
  }, patterns).catch(() => false));
}

async function clickVisibleElementByTextInPage(page: AutomationPage, patterns: string[]): Promise<boolean> {
  if (typeof page.evaluate !== "function") {
    return false;
  }
  return Boolean(await page.evaluate((values: string[]) => {
    const normalizedValues = values
      .map(value => String(value || "").replace(/\s+/g, " ").trim().toLowerCase())
      .filter(Boolean);
    const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], [role='link']"));
    const target = candidates.find((element) => {
      const candidate = element as HTMLButtonElement | HTMLAnchorElement;
      const text = String([
        candidate.textContent,
        candidate.getAttribute("aria-label"),
        candidate.getAttribute("title"),
      ].filter(Boolean).join(" ")).replace(/\s+/g, " ").trim().toLowerCase();
      const style = window.getComputedStyle(candidate);
      const rect = candidate.getBoundingClientRect();
      return Boolean(text)
        && normalizedValues.some(value => text.includes(value))
        && !candidate.hasAttribute("disabled")
        && candidate.getAttribute("aria-disabled") !== "true"
        && style.display !== "none"
        && style.visibility !== "hidden"
        && rect.width > 0
        && rect.height > 0;
    }) as HTMLElement | undefined;
    if (!target) {
      return false;
    }
    target.scrollIntoView({ block: "center", inline: "center" });
    target.click();
    return true;
  }, patterns).catch(() => false));
}

async function waitForSignupEntryTransition(page: AutomationPage, deadline: number): Promise<void> {
  const transitionDeadline = Math.min(deadline, Date.now() + SIGNUP_MODAL_RETRY_CLICK_INTERVAL_MS);
  while (Date.now() < transitionDeadline) {
    await assertPageNotStopped(page);
    if (
      await isSignupEntryStepAlreadyComplete(page)
      || await hasAnySelector(page, CHATGPT_EMAIL_INPUT)
      || await hasEmailLoginButton(page)
    ) {
      return;
    }
    await delayWithPageStopCheck(
      page,
      Math.min(
        SIGNUP_MODAL_CHECK_INTERVAL_MS,
        Math.max(40, transitionDeadline - Date.now()),
      ),
    );
  }
}

export async function ensureSignupPasswordStepReady(
  page: AutomationPage,
  timeoutMs: number,
  logger: RunLogger,
): Promise<void> {
  if (await isSignupPasswordStepAlreadyComplete(page)) {
    return;
  }
  await waitForCloudflareClear(page, timeoutMs, logger, "Signup");
  await waitForAnySelectorOrStepComplete(page, [...CHATGPT_PASSWORD_SELECTORS, CHATGPT_OTP_INPUT], timeoutMs, () =>
    isSignupPasswordStepAlreadyComplete(page),
  );
}

function observeSignupRegisterResponse(page: AutomationPage) {
  const state = {
    status: 0,
    url: "",
    body: "",
    dispose: () => undefined,
  };

  const responseHandler = (response: AutomationResponse) => {
    try {
      const url = String(response?.url?.() || "");
      if (!url.includes("/api/accounts/user/register")) {
        return;
      }
      state.status = Number(response?.status?.() || 0);
      state.url = url;
      if (state.status < 400 || state.body) {
        return;
      }
      Promise.resolve(response.text?.()).then((text) => {
        state.body = String(text || "").slice(0, 300);
      }).catch(() => {
        state.body = `HTTP ${state.status}`;
      });
    } catch {
      // Ignore response parsing failures.
    }
  };

  page.on?.("response", responseHandler);
  state.dispose = () => {
    page.off?.("response", responseHandler);
  };
  return state;
}

function buildSignupRegisterAbortError(state: ReturnType<typeof observeSignupRegisterResponse>): Error | null {
  if (state.status !== 429) {
    return null;
  }

  const detail = state.body ? ` ${state.body}` : "";
  return new Error(`signup_register_429: ${state.url || "/api/accounts/user/register"}${detail}`);
}

export async function ensureSignupPasswordEntered(
  page: AutomationPage,
  password: string,
  timeoutMs: number,
): Promise<void> {
  if (!hasUsablePassword(password)) {
    throw new Error("未提供密码，无法填写注册密码");
  }
  const passwordSelector = await findFirstVisibleSelectorOrStepComplete(page, CHATGPT_PASSWORD_SELECTORS, timeoutMs, () =>
    isSignupPasswordStepAlreadyComplete(page),
  );
  if (passwordSelector === null) {
    return;
  }
  if (!passwordSelector) {
    throw new Error(`未找到可输入元素: ${formatForLog(CHATGPT_PASSWORD_SELECTORS)}`);
  }

  const currentValue = await readInputValue(page, passwordSelector);
  if (currentValue === password) {
    return;
  }

  await typeIntoSelector(page, passwordSelector, password, timeoutMs);
}

export async function ensureSignupEmailEntered(
  page: AutomationPage,
  email: string,
  timeoutMs: number,
): Promise<void> {
  const externalAuthHost = resolveExternalSignupAuthHost(page.url());
  if (externalAuthHost) {
    throw new Error(`拒绝在第三方登录页面填写注册邮箱: ${externalAuthHost}`);
  }
  const normalizedEmail = String(email || "").trim();
  if (!normalizedEmail) {
    throw new Error("未提供邮箱，无法填写注册邮箱");
  }
  const emailSelector = await findFirstVisibleSelectorOrStepComplete(page, CHATGPT_EMAIL_INPUT, timeoutMs, () =>
    isSignupEmailStepAlreadyComplete(page),
  );
  if (emailSelector === null) {
    return;
  }
  if (!emailSelector) {
    throw new Error(`未找到可输入元素: ${formatForLog(CHATGPT_EMAIL_INPUT)}`);
  }

  const currentValue = await readInputValue(page, emailSelector);
  if (currentValue.trim() === normalizedEmail) {
    return;
  }

  await typeIntoSelector(page, emailSelector, normalizedEmail, timeoutMs, SIGNUP_ENTRY_TYPE_TIMING);
}

export async function switchToSignupEmailOtpLogin(page: AutomationPage, timeoutMs: number): Promise<void> {
  const switched = await page.evaluate((patterns: string[]) => {
    const candidates = Array.from(document.querySelectorAll("button, a"));
    const target = candidates.find((element: Element) => {
      const text = String((element.textContent || element.getAttribute("aria-label") || "")).toLowerCase();
      if (!text) {
        return false;
      }
      return patterns.some((pattern) => text.includes(pattern.toLowerCase()));
    }) as HTMLElement | undefined;
    if (!target) {
      return false;
    }
    target.click();
    return true;
  }, SWITCH_TO_OTP_LOGIN_TEXTS).catch(() => false);

  if (switched) {
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: resolveFlowDelayMs(page),
    });
    return;
  }

  await clickByText(page, [
    ...SWITCH_TO_OTP_LOGIN_TEXTS,
  ], timeoutMs).catch(() => {});

  if (await hasAnySelector(page, [CHATGPT_OTP_INPUT])) {
    return;
  }

  try {
    await waitForAnySuccess({
      page,
      timeoutMs,
      selectors: [CHATGPT_OTP_INPUT],
    });
  } catch {
    throw new Error("未提供密码，且当前页面无法切到一次性验证码登录");
  }
}

async function hasAnySelector(page: AutomationPage, selectors: string[]): Promise<boolean> {
  for (const selector of toArray(selectors)) {
    if (await isSelectorVisible(page, selector)) {
      return true;
    }
  }
  return false;
}

async function shouldRunSignupEntryStep(page: AutomationPage): Promise<boolean> {
  const state = await detectSignupPageState(page);
  return state === "entry" || state === "unknown";
}

async function isSignupEntryStepAlreadyComplete(page: AutomationPage): Promise<boolean> {
  const state = await detectSignupPageState(page);
  return state === "email"
    || state === "password"
    || state === "otp"
    || state === "about_you"
    || state === "oauth_handoff"
    || await hasAnySelector(page, CHATGPT_EMAIL_INPUT)
    || await hasEmailLoginButton(page)
    || await isChatgptSignupModalOpen(page);
}

export async function shouldRunSignupEmailStep(page: AutomationPage): Promise<boolean> {
  const state = await detectSignupPageState(page);
  return state === "email"
    || (state === "entry" && await hasEmailLoginButton(page));
}

export async function shouldRunSignupPasswordStep(page: AutomationPage): Promise<boolean> {
  return (await detectSignupPageState(page)) === "password";
}

export async function isSignupEmailStepAlreadyComplete(page: AutomationPage): Promise<boolean> {
  const state = await detectSignupPageState(page);
  return state === "password" || state === "otp" || state === "about_you" || state === "oauth_handoff";
}

export async function isSignupEntryAlreadyVisible(page: AutomationPage): Promise<boolean> {
  return (await detectSignupPageState(page)) !== "unknown";
}

export async function isSignupPasswordStepAlreadyComplete(page: AutomationPage): Promise<boolean> {
  const state = await detectSignupPageState(page);
  return state === "otp" || state === "about_you" || state === "oauth_handoff";
}

export async function isSignupOtpStepAlreadyComplete(page: AutomationPage): Promise<boolean> {
  const state = await detectSignupPageState(page);
  if (state === "about_you" && await hasAnySelector(page, [CHATGPT_OTP_INPUT])) {
    return false;
  }
  return state === "about_you" || state === "oauth_handoff";
}

export function isSignupOAuthContinuationUrl(rawUrl: string): boolean {
  const url = String(rawUrl || "");
  if (isCloudflareChallengeUrl(url)) {
    return false;
  }

  return (
    url.includes("/about-you")
    || url.includes("/sign-in-with-chatgpt")
    || url.includes("/log-in/password")
    || url.includes("email-verification")
    || isSignupAuthorizeTransitionUrl(url)
  );
}

async function detectSignupPageState(page: AutomationPage): Promise<SignupPageState> {
  const url = String(page.url?.() || "");
  if (await hasAnySelector(page, [CHATGPT_OTP_INPUT])) {
    return "otp";
  }
  if (isWorkspaceSelectionUrl(url)) {
    return "about_you";
  }
  if (url.includes("/about-you")) {
    return "about_you";
  }
  if (await hasAnySelector(page, CHATGPT_NAME_INPUT)) {
    return "about_you";
  }
  if (url.includes("/log-in/password")) {
    return "oauth_handoff";
  }
  if (
    !isCloudflareChallengeUrl(url)
    && ((isSignupAuthorizeTransitionUrl(url) && isStableSignupAuthorizeHandoff(page, url)) || url.includes("/sign-in-with-chatgpt"))
  ) {
    return "oauth_handoff";
  }
  if (await isSignupEmailVerifiedConfirmationPage(page)) {
    return "oauth_handoff";
  }
  if (url.includes("/create-account/password")) {
    return "password";
  }
  if (url.includes("/log-in") || url.includes("/log-in-or-create-account")) {
    return "email";
  }
  if (isChatGptHomeUrl(url) && await isLoggedInChatGptPage(page)) {
    return "about_you";
  }
  if (await hasAnySelector(page, CHATGPT_PASSWORD_SELECTORS)) {
    return "password";
  }
  if (await hasAnySelector(page, CHATGPT_EMAIL_INPUT)) {
    return "email";
  }
  if (await isChatgptSignupModalOpen(page)) {
    return "entry";
  }
  if (await hasChatgptSignupEntry(page) || await hasEmailLoginButton(page)) {
    return "entry";
  }
  return "unknown";
}

async function hasEmailVerificationReadySignal(page: AutomationPage): Promise<boolean> {
  const url = String(page.url?.() || "");
  if (!CHATGPT_EMAIL_VERIFICATION_URL_MARKERS.some((marker) => url.includes(marker))) {
    return false;
  }
  return (await hasAnySelector(page, [CHATGPT_OTP_INPUT]))
    || await isSignupEmailVerifiedConfirmationPage(page);
}

function expectsEmailVerificationReady(urls: string[]): boolean {
  return urls.some((url) => {
    return CHATGPT_EMAIL_VERIFICATION_URL_MARKERS.some((marker) => String(url || "").includes(marker));
  });
}

function isSuccessUrlMatch(currentUrl: string, expectedUrl: string): boolean {
  const expected = String(expectedUrl || "");
  if (!expected) {
    return false;
  }
  if (CHATGPT_EMAIL_VERIFICATION_URL_MARKERS.some((marker) => expected.includes(marker))) {
    return false;
  }
  if (isSignupAuthorizeTransitionUrl(expected)) {
    return isSignupAuthorizeTransitionUrl(currentUrl);
  }
  if (isSignupAuthorizeTransitionUrl(currentUrl)) {
    return false;
  }
  return currentUrl.includes(expected);
}

function isSignupAuthorizeTransitionUrl(rawUrl: string): boolean {
  const url = String(rawUrl || "");
  return CHATGPT_AUTHORIZE_TRANSITION_URL_MARKERS.some((marker) => url.includes(marker));
}

function isWorkspaceSelectionUrl(rawUrl: string): boolean {
  return /^https:\/\/auth\.openai\.com\/workspace(?:[/?#]|$)/i.test(String(rawUrl || ""));
}

function markStableSignupAuthorizeHandoff(page: AutomationPage, rawUrl: string): void {
  signupStableAuthorizeHandoffs.set(page, normalizeSignupAuthorizeHandoffUrl(rawUrl));
}

function isStableSignupAuthorizeHandoff(page: AutomationPage, rawUrl: string): boolean {
  const stableUrl = signupStableAuthorizeHandoffs.get(page);
  return Boolean(stableUrl && stableUrl === normalizeSignupAuthorizeHandoffUrl(rawUrl));
}

function normalizeSignupAuthorizeHandoffUrl(rawUrl: string): string {
  const url = String(rawUrl || "");
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch (error) {
    return url.split("?")[0] || url;
  }
}

async function isSignupEmailVerifiedConfirmationPage(page: AutomationPage): Promise<boolean> {
  const url = String(page.url?.() || "");
  if (!CHATGPT_EMAIL_VERIFICATION_URL_MARKERS.some((marker) => url.includes(marker))) {
    return false;
  }
  if (await hasAnySelector(page, [CHATGPT_OTP_INPUT])) {
    return false;
  }

  if (typeof page.evaluate !== "function") {
    return false;
  }

  const text = await page.evaluate(() => String(document.body?.innerText || ""))
    .catch(() => "");
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  return normalized.includes("电子邮件地址已验证")
    || normalized.includes("email verified")
    || (normalized.includes("email address") && normalized.includes("verified"))
    || (normalized.includes("your email") && normalized.includes("verified"));
}

async function isChatgptSignupModalOpen(page: AutomationPage): Promise<boolean> {
  if (!(await hasAnySelector(page, CHATGPT_LOGIN_MODAL_SELECTORS))) {
    return false;
  }

  return Boolean(await page.evaluate(() => {
    const text = String(document.body?.innerText || "");
    return text.includes("登录或注册")
      || text.toLowerCase().includes("log in or sign up")
      || text.includes("继续使用 Google")
      || text.toLowerCase().includes("continue with google");
  }).catch(() => false));
}

function isChatGptHomeUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.hostname === "chatgpt.com" || url.hostname.endsWith(".chatgpt.com");
  } catch (error) {
    return String(rawUrl || "").includes("chatgpt.com");
  }
}

function resolveExternalSignupAuthHost(rawUrl: string): string {
  try {
    const hostname = new URL(String(rawUrl || "")).hostname.toLowerCase();
    return SIGNUP_EXTERNAL_AUTH_HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`))
      ? hostname
      : "";
  } catch {
    return "";
  }
}

async function recoverExternalSignupAuthPage(page: AutomationPage, timeoutMs: number): Promise<boolean> {
  const externalAuthHost = resolveExternalSignupAuthHost(page.url());
  if (!externalAuthHost) {
    return false;
  }

  await page.goBack({
    waitUntil: "domcontentloaded",
    timeout: Math.min(timeoutMs, 15000),
  }).catch(() => null);
  await waitForPageSettled(page, timeoutMs, {
    timeoutMs: Math.min(timeoutMs, 5000),
    postIdleDelayMs: resolveFlowDelayMs(page),
  }).catch(() => undefined);

  if (resolveExternalSignupAuthHost(page.url())) {
    await page.goto("https://chatgpt.com", {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
    });
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: Math.min(timeoutMs, 5000),
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
  }

  if (resolveExternalSignupAuthHost(page.url())) {
    throw new Error(`无法从第三方登录页面返回 OpenAI 注册流程: ${externalAuthHost}`);
  }
  return true;
}

async function isLoggedInChatGptPage(page: AutomationPage): Promise<boolean> {
  if (await hasAnySelector(page, [
    ...CHATGPT_EMAIL_INPUT,
    ...CHATGPT_PASSWORD_SELECTORS,
    CHATGPT_OTP_INPUT,
  ])) {
    return false;
  }

  return page.evaluate(() => {
    const text = String(document.body?.innerText || "").replace(/\s+/g, " ").trim();
    if (!text) {
      return false;
    }
    const loggedOutSignals = [
      "登录 ChatGPT",
      "登录以获取",
      "免费注册",
      "log in",
      "sign up",
    ];
    if (loggedOutSignals.some((item) => text.toLowerCase().includes(item.toLowerCase()))) {
      return false;
    }
    const loggedInSignals = [
      "历史聊天记录",
      "新聊天",
      "搜索聊天",
      "你今天在想些什么",
      "what brings you to chatgpt",
      "是什么促使你使用 chatgpt",
    ];
    return loggedInSignals.some((item) => text.toLowerCase().includes(item.toLowerCase()));
  }).catch(() => false);
}

async function isSelectorVisible(page: AutomationPage, selector: string): Promise<boolean> {
  if (typeof page.$ !== "function") {
    return false;
  }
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

async function hasEmailLoginButton(page: AutomationPage): Promise<boolean> {
  if (await hasAnySelector(page, CHATGPT_EMAIL_LOGIN_BUTTON)) {
    return true;
  }
  if (typeof page.evaluate !== "function") {
    return false;
  }

  return Boolean(await page.evaluate(() => {
    const text = String(document.body?.innerText || "").toLowerCase();
    return text.includes("继续使用电子邮件地址")
      || text.includes("continue with email");
  }).catch(() => false));
}

async function readInputValue(page: AutomationPage, selector: string): Promise<string> {
  return page.$eval(selector, (element: HTMLElement & { value?: string | number }) => {
    if ("value" in element) {
      return String(element.value ?? "");
    }
    if (element.isContentEditable) {
      return String(element.textContent ?? "");
    }
    return "";
  }).catch(() => "");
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

async function findFirstVisibleSelectorOrStepComplete(
  page: AutomationPage,
  selectors: string[],
  timeoutMs: number,
  isStepAlreadyComplete: () => Promise<boolean>,
): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await assertPageNotStopped(page);
    if (await isStepAlreadyComplete()) {
      return null;
    }
    for (const selector of selectors) {
      if (await isSelectorVisible(page, selector)) {
        return selector;
      }
    }
    await delayWithPageStopCheck(page, resolveFlowDelayMs(page));
  }
  return await isStepAlreadyComplete() ? null : "";
}

async function waitForAnySelectorOrStepComplete(
  page: AutomationPage,
  selectors: string[],
  timeoutMs: number,
  isStepAlreadyComplete: () => Promise<boolean>,
): Promise<void> {
  const targetSelector = await findFirstVisibleSelectorOrStepComplete(page, toArray(selectors), timeoutMs, isStepAlreadyComplete);
  if (targetSelector === null) {
    return;
  }
  if (!targetSelector) {
    throw new Error(`未找到目标元素: ${formatForLog(selectors)}`);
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

function hasUsablePassword(value: string | undefined): boolean {
  return Boolean(String(value || "").trim());
}

function toArray(value: string | string[]): string[] {
  if (Array.isArray(value)) {
    return value.filter(Boolean);
  }

  if (!value) {
    return [];
  }

  return [value];
}

function formatForLog(value: string | string[]): string {
  const items = toArray(value);
  if (items.length <= 1) {
    return items[0] || "";
  }
  return items.join(" | ");
}

function createStepResult(page: AutomationPage, step: Pick<SignupStepResult, "name" | "action">, skipped: boolean): SignupStepResult {
  return {
    name: step.name,
    action: step.action,
    url: page.url(),
    skipped,
  };
}

function escapeRegExp(value: string): string {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function slugify(value: string): string {
  return value.replace(/[^a-zA-Z0-9-_]+/g, "-").replace(/^-+|-+$/g, "");
}

async function delay(timeoutMs: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || "")
    : String(error || "");
}

function resolveSignupStartupTimeoutMs(timeoutMs: number): number {
  const normalizedTimeoutMs = Number(timeoutMs);
  return Math.max(
    SIGNUP_STARTUP_WAIT_MS,
    Number.isFinite(normalizedTimeoutMs) && normalizedTimeoutMs > 0 ? normalizedTimeoutMs : 0,
  );
}

export const __test__ = {
  clickSignupFormSubmit,
  clickSignupContinueSubmit,
  ensureSignupOtpCodeEntered,
  ensureSignupOtpCodeEnteredFromContext,
  ensureInlineSignupRequiredFieldsReady,
  ensureSignupEntryOpened,
  hasInvalidSignupOtpError,
  isSignupEmailVerifiedConfirmationPage,
  resolveSignupStartupTimeoutMs,
  resolveExternalSignupAuthHost,
  runChatgptSignup,
  submitSignupOtpAndInlineProfile,
};
