import type {
  AutomationConfig,
  AutomationIdentity,
  AutomationRunResult,
  MailProvider,
  MailboxAccount,
  RunLogger,
} from "../automation.types";
import type { MailProviderService } from "../mail-provider.service";
import type { SmsActivationBroker } from "../sms/provider";
import type {
  AutomationSourceDriver,
  AutomationSourceMode,
  AutomationSourceRunPlan,
} from "../sources/types";
import { hasRunStage } from "../sources/types";
import { mergeErrorInfoIntoResult } from "../../../platform/logging/automation-error-info";
import { nowIso } from "../../../platform/time/datetime";
import {
  artifactStateForPreflight,
  buildPreflightBrowserInfo,
  buildSmsPreflightLogMeta,
  errorMessage,
  resolveStartUrl,
  writeRunRecord,
} from "./run-helpers";
import type { AutomationRunOptions } from "./run.types";

export async function preacquireSmsStage(params: {
  plan: AutomationSourceRunPlan;
  config: AutomationConfig;
  sourceDriver: AutomationSourceDriver;
  sourceMode: AutomationSourceMode;
  identity: AutomationIdentity;
  smsActivationBroker: SmsActivationBroker | null;
  logger: RunLogger;
  options: Pick<AutomationRunOptions, "onSmsActivationReady">;
  runId: string;
  artifactsDir: string;
  startedAt: string;
}): Promise<AutomationRunResult | null> {
  const {
    plan,
    config,
    sourceDriver,
    sourceMode,
    identity,
    smsActivationBroker,
    logger,
    options,
    runId,
    artifactsDir,
    startedAt,
  } = params;

  if (!smsActivationBroker || !hasRunStage(plan, "sms-preflight")) {
    return null;
  }

  if (!shouldPreacquireSmsBeforeBrowser(config, sourceMode)) {
    logger.info("SMS 已启用，手机号优先注册调试模式延迟到表单提交前申请手机号", {
      provider: config.sms.provider,
      ...buildSmsPreflightLogMeta(config),
    });
    return null;
  }

  try {
    logger.info("SMS 已启用，启动浏览器前预先申请手机号", {
      provider: config.sms.provider,
      ...buildSmsPreflightLogMeta(config),
    });
    identity.reservedSmsActivation = await smsActivationBroker.getActivation();
    logger.success("SMS 手机号预申请成功", {
      activationId: identity.reservedSmsActivation.activationId,
      phoneNumber: identity.reservedSmsActivation.phoneNumber,
      isNewActivation: identity.reservedSmsActivation.isNewActivation,
      requestedAnotherSms: identity.reservedSmsActivation.requestedAnotherSms,
      round: identity.reservedSmsActivation.round,
    });
    const activationIdentity = smsActivationBroker.getCurrentActivationIdentity?.();
    if (activationIdentity) {
      await options.onSmsActivationReady?.({
        provider: activationIdentity.provider,
        activationId: activationIdentity.activationId,
        phoneNumber: activationIdentity.phoneNumber,
        isNewActivation: identity.reservedSmsActivation.isNewActivation,
        requestedAnotherSms: identity.reservedSmsActivation.requestedAnotherSms,
        round: identity.reservedSmsActivation.round,
        existingNodeProxy: await smsActivationBroker.getCurrentActivationNodeProxy?.() ?? null,
        setNodeProxy: async (nodeProxy: string) => {
          await smsActivationBroker.setCurrentActivationNodeProxy?.(nodeProxy);
        },
      });
    }
    return null;
  } catch (error) {
    const message = errorMessage(error);
    const finishedAt = nowIso();
    logger.error("SMS 手机号预申请失败，终止本轮流程", {
      message,
    });
    writeRunRecord(artifactsDir, {
      ...artifactStateForPreflight({
        runId,
        startedAt,
        startUrl: resolveStartUrl(config, sourceDriver),
        email: "",
        signupScenario: config.signupScenario,
        mode: sourceMode,
      }),
      status: "failed",
      finishedAt,
      error: message,
      result: mergeErrorInfoIntoResult({}, message),
      logs: logger.entries,
    });
    return {
      runId,
      status: "failed",
      startedAt,
      finishedAt,
      artifactsDir,
      finalUrl: resolveStartUrl(config, sourceDriver),
      email: "",
      browser: buildPreflightBrowserInfo(config),
      logs: logger.entries,
      result: mergeErrorInfoIntoResult({}, message) ?? undefined,
      error: message,
      tokenSnapshot: null,
      accountSnapshot: null,
      identity,
    };
  }
}

export async function useReservedSmsActivationStage(params: {
  identity: AutomationIdentity;
  smsActivationBroker: SmsActivationBroker;
  logger: RunLogger;
  options: Pick<AutomationRunOptions, "onSmsActivationReady">;
}): Promise<void> {
  const {
    identity,
    smsActivationBroker,
    logger,
    options,
  } = params;
  const lease = identity.reservedSmsActivation;
  if (!lease) {
    throw new Error("短信预留号码不存在，无法复用已抢到的手机号");
  }

  logger.success("SMS 已抢到手机号，复用监测预留号码", {
    activationId: lease.activationId,
    phoneNumber: lease.phoneNumber,
    isNewActivation: lease.isNewActivation,
    requestedAnotherSms: lease.requestedAnotherSms,
    round: lease.round,
  });

  const activationIdentity = smsActivationBroker.getCurrentActivationIdentity?.();
  await options.onSmsActivationReady?.({
    provider: activationIdentity?.provider ?? "sms",
    activationId: activationIdentity?.activationId ?? lease.activationId,
    phoneNumber: activationIdentity?.phoneNumber ?? lease.phoneNumber,
    isNewActivation: lease.isNewActivation,
    requestedAnotherSms: lease.requestedAnotherSms,
    round: lease.round,
    existingNodeProxy: await smsActivationBroker.getCurrentActivationNodeProxy?.() ?? null,
    setNodeProxy: async (nodeProxy: string) => {
      await smsActivationBroker.setCurrentActivationNodeProxy?.(nodeProxy);
    },
  });
}

function shouldPreacquireSmsBeforeBrowser(config: AutomationConfig, sourceMode: AutomationSourceMode): boolean {
  return sourceMode === "oauth-only"
    || config.signupScenario !== "chatgpt-phone-first"
    || !config.package.debugKeepBrowserOpen;
}

export async function createMailboxStage(params: {
  plan: AutomationSourceRunPlan;
  config: AutomationConfig;
  identity: AutomationIdentity;
  mailProvider: MailProvider | null;
  logger: RunLogger;
}): Promise<void> {
  const {
    plan,
    config,
    identity,
    mailProvider,
    logger,
  } = params;

  if (!mailProvider || !hasRunStage(plan, "mailbox")) {
    return;
  }

  if (config.mail.provider !== "mailpool") {
    logger.mail("开始创建临时邮箱", {
      provider: config.mail.provider,
    });
  }
  identity.mailboxAccount = await mailProvider.createInbox();
  identity.mailProvider = mailProvider;
  identity.mailOtpTimeoutMs = config.mail.otpTimeoutMs;
  identity.email = identity.mailboxAccount.email;
}

export async function markMailboxSuccessStage(params: {
  plan: AutomationSourceRunPlan;
  config: AutomationConfig;
  identity: AutomationIdentity;
  mailProviderService: MailProviderService;
  logger: RunLogger;
  mailAccountUsed?: boolean;
}): Promise<void> {
  const {
    plan,
    config,
    identity,
    mailProviderService,
    logger,
    mailAccountUsed,
  } = params;

  if (
    !hasRunStage(plan, "mailbox-success")
    || !mailAccountUsed
    || !identity.mailboxAccount
    || identity.mailboxMarkedUsed
  ) {
    return;
  }

  try {
    await mailProviderService.markMailboxUsed(config, identity.mailboxAccount);
    identity.mailboxMarkedUsed = true;
  } catch (error) {
    logger.warn("邮箱池成功标记失败", {
      email: identity.mailboxAccount?.email || "",
      message: errorMessage(error),
    });
  }
}

export async function markMailboxCommittedStage(params: {
  plan: AutomationSourceRunPlan;
  config: AutomationConfig;
  identity: AutomationIdentity;
  mailProviderService: MailProviderService;
  logger: RunLogger;
}): Promise<void> {
  if (!params.identity.mailboxBindingCommitted || params.identity.mailboxMarkedUsed) {
    return;
  }

  params.logger.warn("邮箱绑定已进入不可逆阶段，提前将邮箱标记为已使用", {
    email: params.identity.mailboxAccount?.email || params.identity.email || "",
  });
  await markMailboxSuccessStage({
    ...params,
    mailAccountUsed: true,
  });
}

export async function markMailboxFailureStage(params: {
  config: AutomationConfig;
  identity: AutomationIdentity;
  mailProviderService: MailProviderService;
  logger: RunLogger;
  error: Error;
}): Promise<void> {
  const {
    config,
    identity,
    mailProviderService,
    logger,
    error,
  } = params;

  if (!identity.mailboxAccount) {
    return;
  }

  await markMailboxFailureDisposition({
    label: "邮箱冷却标记失败",
    mailboxAccount: identity.mailboxAccount,
    execute: () => mailProviderService.markMailboxCooldownOnTerminalError(
      config,
      identity.mailboxAccount as MailboxAccount,
      error,
      logger,
    ),
    logger,
  });
  await markMailboxFailureDisposition({
    label: "邮箱停用标记失败",
    mailboxAccount: identity.mailboxAccount,
    execute: () => mailProviderService.markMailboxDisabledOnPhoneRequired(
      config,
      identity.mailboxAccount as MailboxAccount,
      error,
      logger,
    ),
    logger,
  });
  await markMailboxFailureDisposition({
    label: "邮箱验证码超时停用标记失败",
    mailboxAccount: identity.mailboxAccount,
    execute: () => mailProviderService.markMailboxDisabledOnVerificationTimeout(
      config,
      identity.mailboxAccount as MailboxAccount,
      error,
      logger,
    ),
    logger,
  });
  await markMailboxFailureDisposition({
    label: "OAuth 登录入口异常邮箱停用标记失败",
    mailboxAccount: identity.mailboxAccount,
    execute: () => mailProviderService.markMailboxDisabledOnOAuthEmailOtpEntryUnavailable(
      config,
      identity.mailboxAccount as MailboxAccount,
      error,
      logger,
    ),
    logger,
  });
  await markMailboxFailureDisposition({
    label: "OpenAI 账号停用邮箱标记失败",
    mailboxAccount: identity.mailboxAccount,
    execute: () => mailProviderService.markMailboxDisabledOnOpenAiAccountDeactivated(
      config,
      identity.mailboxAccount as MailboxAccount,
      error,
      logger,
    ),
    logger,
  });
  await markMailboxFailureDisposition({
    label: "OpenAI 已使用邮箱停用标记失败",
    mailboxAccount: identity.mailboxAccount,
    execute: () => mailProviderService.markMailboxDisabledOnOpenAiEmailAlreadyInUse(
      config,
      identity.mailboxAccount as MailboxAccount,
      error,
      logger,
    ),
    logger,
  });
}

export async function releasePreparedResourcesStage(params: {
  plan: AutomationSourceRunPlan;
  identity: AutomationIdentity;
  mailProvider: MailProvider | null;
  runCompletedSuccessfully: boolean;
}): Promise<void> {
  const {
    plan,
    identity,
    mailProvider,
    runCompletedSuccessfully,
  } = params;

  if (!hasRunStage(plan, "resource-release")) {
    return;
  }

  if (identity.reservedSmsActivation) {
    const reason = runCompletedSuccessfully
      ? "preacquired_run_completed_without_phone"
      : "preacquired_run_failed_before_phone";
    const discardedUnusedActivation = await identity.smsActivationBroker
      ?.discardCurrentActivationIfUnused(reason)
      .catch(() => false);
    if (!discardedUnusedActivation) {
      await identity.smsActivationBroker?.releaseUnusedAttempt().catch(() => undefined);
    }
    identity.reservedSmsActivation = null;
  }
  if (mailProvider && identity.mailboxAccount) {
    await mailProvider.releaseInbox(identity.mailboxAccount).catch(() => {});
  }
}

async function markMailboxFailureDisposition(params: {
  label: string;
  mailboxAccount: MailboxAccount;
  execute: () => Promise<unknown>;
  logger: RunLogger;
}): Promise<void> {
  try {
    await params.execute();
  } catch (error) {
    params.logger.warn(params.label, {
      email: params.mailboxAccount.email || "",
      message: errorMessage(error),
    });
  }
}
