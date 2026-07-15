import {
  resolveGrokCredentialPublisher,
  type GrokCredentialPublishResult,
} from "../../../integrations/grok/publisher";
import {
  resolveFlowDelayMs,
  waitForPageSettled,
  typeLikeHuman,
} from "../../../registration/automation/browser.utils";
import type {
  AutomationConfig,
  AutomationIdentity,
  MailProvider,
} from "../../../registration/automation/automation.types";
import type { AutomationSourceDriverContext } from "../../../registration/automation/sources/types";
import { runAutomationStep } from "../../../registration/automation/run/step-runner";
import type { AutomationStepResult } from "../../../registration/automation/run/step-runner";
import {
  clickGrokSubmitButton,
  delay,
  fillGrokOtp,
  fillGrokProfile,
  normalizeGrokCode,
  openGrokEmailSignupEntry,
  readGrokInlineError,
  safePageUrl,
  waitForGrokHumanVerification,
  getGrokPageState,
  waitForGrokPageState,
} from "./signup-page.flow";
import { GROK_SIGNUP_URL, type GrokFlowResult } from "./grok-flow.types";

const GROK_CODE_PATTERN = "\\b([A-Z0-9]{3}-[A-Z0-9]{3})\\b|(?:verification\\s*code|confirmation\\s*code|code\\s*is)[：:\\s]*(\\d{6})|(?:验证码|代码|确认码)[：:\\s为]+(\\d{6})|(?<!#)\\b(\\d{6})\\b";
const GROK_SUBJECT_ALLOW_PATTERNS = [
  "xai",
  "x.ai",
  "grok",
  "verification",
  "confirmation",
  "code",
  "验证码",
  "确认码",
];
const GROK_COOKIE_URLS = [
  "https://x.ai",
  "https://grok.com",
  "https://accounts.x.ai",
];
const GROK_HUMAN_VERIFICATION_TIMEOUT_MS = 120_000;
const GROK_SSO_COOKIE_TIMEOUT_MS = 30_000;

export async function runGrokFlow(context: AutomationSourceDriverContext): Promise<GrokFlowResult> {
  const { config, identity, logger, page } = context;
  const mailProvider = requireGrokMailProvider(identity);
  const mailbox = requireGrokMailbox(identity);
  const stepResults: AutomationStepResult[] = [];

  await runAutomationStep(stepResults, "grok-open-signup-page", async () => {
    logger.action("Grok 打开 x.ai 邮箱注册页", {
      url: resolveGrokStartUrl(config),
    });
    await page.goto(resolveGrokStartUrl(config), {
      waitUntil: "domcontentloaded",
      timeout: context.timeoutMs,
    });
    await waitForPageSettled(page, context.timeoutMs, {
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
    await openGrokEmailSignupEntry(page, context.timeoutMs);
  });

  await runAutomationStep(stepResults, "grok-submit-email", async () => {
    identity.mailVerificationRequestedAtMs = Date.now();
    identity.email = mailbox.email;
    logger.action("Grok 提交注册邮箱", {
      email: mailbox.email,
    });
    await typeLikeHuman(page, [
      "input[type='email']",
      "input[name*='email' i]",
      "input[autocomplete='email']",
      "input[placeholder*='email' i]",
      "input[inputmode='email']",
    ], mailbox.email, context.timeoutMs);
    await clickGrokSubmitButton(page, context.timeoutMs);
    await waitForGrokPageState(page, ["verification_code_entry"], context.timeoutMs, "Grok 邮箱提交后尚未进入验证码页面");
  });

  await runAutomationStep(stepResults, "grok-submit-verification-code", async () => {
    logger.wait("Grok 等待邮箱验证码", {
      email: mailbox.email,
    });
    const code = await mailProvider.getVerificationCode({
      account: mailbox,
      timeoutMs: config.mail.otpTimeoutMs,
      senderHint: "x.ai",
      codePattern: GROK_CODE_PATTERN,
      emailHint: mailbox.email,
      notBeforeMs: identity.mailVerificationRequestedAtMs,
      subjectAllowPatterns: GROK_SUBJECT_ALLOW_PATTERNS,
      assertNotStopped: identity.assertNotStopped,
    });
    const normalizedCode = normalizeGrokCode(code);
    if (!normalizedCode) {
      throw new Error("未能获取到 xAI 邮箱验证码");
    }
    identity.verificationCode = normalizedCode;
    logger.mail("Grok 邮箱验证码已获取", {
      codeLength: normalizedCode.length,
    });
    await fillGrokOtp(page, normalizedCode, context.timeoutMs);
    if (await waitForGrokPageState(page, ["verification_code_entry", "profile_entry", "signed_in"], context.timeoutMs, "Grok 验证码填写后页面状态异常") === "verification_code_entry") {
      await clickGrokSubmitButton(page, context.timeoutMs);
    }
    await waitForGrokPageState(page, ["profile_entry", "signed_in"], context.timeoutMs, "Grok 验证码提交后未进入资料页");
  });

  await runAutomationStep(stepResults, "grok-submit-profile", async () => {
    logger.action("Grok 填写注册资料并等待人机验证", {
      email: mailbox.email,
    });
    await fillGrokProfile(page, identity, context.timeoutMs);
    await waitForGrokHumanVerification(page, resolveGrokHumanVerificationTimeoutMs(context.timeoutMs));
    await clickGrokSubmitButton(page, context.timeoutMs);
    await waitForPageSettled(page, context.timeoutMs, {
      postIdleDelayMs: resolveFlowDelayMs(page),
    }).catch(() => undefined);
    const inlineError = await readGrokInlineError(page).catch(() => "");
    if (inlineError) {
      throw new Error(inlineError);
    }
    const pageState = await getGrokPageState(page).catch(() => "unknown");
    if (pageState === "profile_entry") {
      throw new Error("Grok 资料提交后仍停留在资料页，暂不提取 SSO Cookie");
    }
  });

  const ssoCookie = await runAutomationStep(stepResults, "grok-extract-sso-cookie", async () => {
    logger.action("Grok 提取 SSO Cookie");
    const value = await waitForGrokSsoCookie(context, resolveGrokSsoCookieTimeoutMs(context.timeoutMs));
    logger.success("Grok SSO Cookie 已获取", {
      present: Boolean(value),
    });
    return value;
  });

  const publish = await runAutomationStep(stepResults, "grok-publish-sso", async () => {
    const publisher = resolveGrokCredentialPublisher(config);
    logger.action("Grok SSO 发布到外部平台", {
      target: publisher.id,
    });
    try {
      const publishResult = await publisher.publish({
        config,
        email: mailbox.email,
        ssoCookie,
      });
      logger.success("Grok SSO 外部同步成功", {
        target: publishResult.target,
        endpointUrl: publishResult.endpointUrl,
        message: publishResult.message,
      });
      return publishResult;
    } catch (error) {
      const message = errorMessage(error);
      logger.warn("Grok SSO 外部同步失败，保留本地凭据", {
        target: publisher.id,
        message,
      });
      return {
        target: publisher.id,
        status: "failed",
        message,
      } satisfies GrokCredentialPublishResult;
    }
  });

  return {
    finalUrl: safePageUrl(page) || "https://grok.com/",
    email: mailbox.email,
    password: identity.password,
    firstName: identity.firstName,
    lastName: identity.lastName,
    ssoCookie,
    publish,
    stepResults,
  };
}

export function resolveGrokHumanVerificationTimeoutMs(timeoutMs: number): number {
  return Math.max(GROK_HUMAN_VERIFICATION_TIMEOUT_MS, Math.round(Number(timeoutMs) || 0));
}

export function resolveGrokSsoCookieTimeoutMs(timeoutMs: number): number {
  return Math.max(GROK_SSO_COOKIE_TIMEOUT_MS, Math.round(Number(timeoutMs) || 0));
}

function requireGrokMailProvider(identity: AutomationIdentity): MailProvider {
  if (!identity.mailProvider) {
    throw new Error("Grok 注册需要可用的邮箱 provider");
  }
  return identity.mailProvider;
}

function requireGrokMailbox(identity: AutomationIdentity) {
  if (!identity.mailboxAccount?.email) {
    throw new Error("Grok 注册需要可用的邮箱账号");
  }
  return identity.mailboxAccount;
}

function resolveGrokStartUrl(config: AutomationConfig): string {
  return String(config.startUrl || GROK_SIGNUP_URL).trim() || GROK_SIGNUP_URL;
}

async function waitForGrokSsoCookie(context: AutomationSourceDriverContext, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + Math.max(1000, timeoutMs);
  while (Date.now() <= deadline) {
    const cookie = await readGrokSsoCookie(context).catch(() => "");
    if (cookie) {
      return cookie;
    }
    await delay(Math.min(resolveFlowDelayMs(context.page), Math.max(0, deadline - Date.now())));
  }
  throw new Error("未找到 x.ai/grok sso Cookie");
}

async function readGrokSsoCookie(context: AutomationSourceDriverContext): Promise<string> {
  const cookies = await context.browserContext.cookies(GROK_COOKIE_URLS).catch(() => []);
  const cookie = cookies.find((item) => String(item.name || "").trim() === "sso");
  const value = String(cookie?.value || "").trim();
  if (value) {
    return value;
  }
  return String(await context.page.evaluate(() => {
    const match = String(document.cookie || "").match(/(?:^|;\s*)sso=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  }).catch(() => ""));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "");
}
