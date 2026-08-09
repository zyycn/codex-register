import { Injectable } from "@nestjs/common";

import type { AutomationConfig, MailProvider, MailboxAccount, RunLogger } from "./automation.types";
import { createMailProvider } from "./mail";
import { MailboxTerminalError, resolveMailboxTerminalDisposition } from "./mail/utils";
import { classifyAutomationError } from "../../platform/logging/automation-error-info";
import { RegistrationResourcesService } from "../resources/registration-resources.service";

@Injectable()
export class MailProviderService {
  constructor(private readonly resources: RegistrationResourcesService) {}

  async create(
    config: AutomationConfig,
    logger: RunLogger | undefined,
  ): Promise<MailProvider | null> {
    const resolvedMail = await this.resources.applyMailInventory(config.mail, config.providerId);
    return createMailProvider({ ...config, mail: resolvedMail }, logger);
  }

  async markMailboxUsed(config: AutomationConfig, mailboxAccount: MailboxAccount): Promise<void> {
    if (config.mail.provider === "oauth-mailpool") {
      const poolEntryId = String(mailboxAccount?.poolEntryId || "").trim();
      if (!poolEntryId) {
        return;
      }
      await this.resources.markOAuthMailboxPoolEntryUsedById(poolEntryId, config.providerId);
      return;
    }
    if (config.mail.provider !== "mailpool") {
      return;
    }

    const email = String(mailboxAccount?.email || "").trim().toLowerCase();
    if (!email) {
      return;
    }
    await this.resources.markMailboxPoolEntryUsedByEmail(email, config.providerId);
  }

  async markMailboxCooldownOnTerminalError(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    if (!isMailboxPoolProvider(config.mail.provider)) {
      return false;
    }
    if (!(error instanceof MailboxTerminalError)) {
      return false;
    }
    const disposition = resolveMailboxTerminalDisposition(error.reason);
    if (disposition.action !== "cooldown" || disposition.cooldownMs <= 0) {
      return false;
    }

    const target = resolveMailboxPoolTarget(config, mailboxAccount);
    if (!target) {
      return false;
    }

    if (target.kind === "oauth-mailbox") {
      await this.resources.markOAuthMailboxPoolEntryCooldownById(target.id, {
        cooldownMs: disposition.cooldownMs,
        reason: error.reason,
      }, config.providerId);
    } else if (error.reason === "provider_policy_block") {
      await this.resources.markMailboxPoolDomainCooldownByEmail(target.email, {
        cooldownMs: disposition.cooldownMs,
        reason: error.reason,
      }, config.providerId);
    } else {
      await this.resources.markMailboxPoolEntryCooldownByEmail(target.email, {
        cooldownMs: disposition.cooldownMs,
        reason: error.reason,
      }, config.providerId);
    }
    logger?.warn("邮箱命中风控告警，已进入 30 分钟冷却", {
      email: target.email,
      poolEntryId: target.kind === "oauth-mailbox" ? target.id : undefined,
      reason: error.reason,
      cooldownMinutes: Math.round(disposition.cooldownMs / 60000),
      summary: error.summary,
    });
    return true;
  }

  async markMailboxDisabledOnVerificationTimeout(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    return this.markMailboxDisabledForErrorCode(
      config,
      mailboxAccount,
      error,
      "mailbox_code_timeout",
      "邮箱验证码持续未到，已停用邮箱池条目",
      logger,
    );
  }

  async markMailboxDisabledOnPhoneRequired(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    return this.markMailboxDisabledForErrorCode(
      config,
      mailboxAccount,
      error,
      "phone_required",
      "邮箱命中 add-phone，已停用邮箱池条目",
      logger,
    );
  }

  async markMailboxDisabledOnOAuthEmailOtpEntryUnavailable(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    return this.markMailboxDisabledForErrorCode(
      config,
      mailboxAccount,
      error,
      "oauth_email_otp_entry_unavailable",
      "OAuth 一次性验证码登录入口不可用，已停用邮箱池条目",
      logger,
    );
  }

  async markMailboxDisabledOnOpenAiAccountDeactivated(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    return this.markMailboxDisabledForErrorCode(
      config,
      mailboxAccount,
      error,
      "openai_account_deactivated",
      "OpenAI 账号已停用，已停用邮箱池条目",
      logger,
    );
  }

  async markMailboxDisabledOnOpenAiEmailAlreadyInUse(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    return this.markMailboxDisabledForErrorCode(
      config,
      mailboxAccount,
      error,
      "openai_email_already_in_use",
      "OpenAI 邮箱已被使用，已停用邮箱池条目，重试将换用新邮箱",
      logger,
    );
  }

  private async markMailboxDisabledForErrorCode(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    expectedCode: string,
    logMessage: string,
    logger?: RunLogger,
  ): Promise<boolean> {
    if (!isMailboxPoolProvider(config.mail.provider)) {
      return false;
    }

    const errorInfo = classifyAutomationError(error);
    if (errorInfo?.code !== expectedCode) {
      return false;
    }

    const target = resolveMailboxPoolTarget(config, mailboxAccount);
    if (!target) {
      return false;
    }

    if (target.kind === "oauth-mailbox") {
      const updated = await this.resources.markOAuthMailboxPoolEntryDisabledById(target.id, {
        reason: errorInfo.code,
      }, config.providerId);
      if (updated === null) {
        await this.resources.ensureOAuthMailboxPoolEntryDisabled({
          id: target.id,
          email: target.email,
          reason: errorInfo.code,
          providerId: config.providerId,
        });
      }
    } else {
      await this.resources.markMailboxPoolEntryDisabledByEmail(target.email, {
        reason: errorInfo.code,
      }, config.providerId);
    }
    logger?.warn(logMessage, {
      email: target.email,
      poolEntryId: target.kind === "oauth-mailbox" ? target.id : undefined,
      reason: errorInfo.code,
    });
    return true;
  }
}

function isMailboxPoolProvider(provider: string): boolean {
  return provider === "mailpool" || provider === "oauth-mailpool";
}

function resolveMailboxPoolTarget(
  config: AutomationConfig,
  mailboxAccount: MailboxAccount,
): { kind: "mailbox"; email: string; id: string } | { kind: "oauth-mailbox"; email: string; id: string } | null {
  const email = String(mailboxAccount?.email || "").trim().toLowerCase();
  if (!email) {
    return null;
  }
  if (config.mail.provider === "oauth-mailpool") {
    const id = String(mailboxAccount?.poolEntryId || "").trim();
    return id ? { kind: "oauth-mailbox", email, id } : null;
  }
  return { kind: "mailbox", email, id: email };
}
