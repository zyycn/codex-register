import { Injectable } from "@nestjs/common";

import type { AutomationConfig, MailProvider, MailboxAccount, RunLogger } from "./automation.types";
import { createMailProvider } from "./mail";
import { MailboxTerminalError, resolveMailboxTerminalDisposition } from "./mail/utils";
import { classifyAutomationError } from "../common/automation-error-info";
import { ResourcesService } from "../resources/resources.service";

@Injectable()
export class MailProviderService {
  constructor(private readonly resources: ResourcesService) {}

  async create(config: AutomationConfig, logger: RunLogger | undefined): Promise<MailProvider | null> {
    const resolvedMail = await this.resources.applyMailInventory(config.mail);
    return createMailProvider({ ...config, mail: resolvedMail }, logger);
  }

  async markMailboxUsed(config: AutomationConfig, mailboxAccount: MailboxAccount): Promise<void> {
    if (config.mail.provider !== "mailpool") {
      return;
    }
    const email = String(mailboxAccount?.email || "").trim().toLowerCase();
    if (!email) {
      return;
    }
    await this.resources.markMailboxPoolEntryUsedByEmail(email);
  }

  async markMailboxCooldownOnTerminalError(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    if (config.mail.provider !== "mailpool") {
      return false;
    }
    if (!(error instanceof MailboxTerminalError)) {
      return false;
    }
    const disposition = resolveMailboxTerminalDisposition(error.reason);
    if (disposition.action !== "cooldown" || disposition.cooldownMs <= 0) {
      return false;
    }

    const email = String(mailboxAccount?.email || "").trim().toLowerCase();
    if (!email) {
      return false;
    }

    await this.resources.markMailboxPoolEntryCooldownByEmail(email, {
      cooldownMs: disposition.cooldownMs,
      reason: error.reason,
    });
    logger?.warn("邮箱命中风控告警，已进入 30 分钟冷却", {
      email,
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
    if (config.mail.provider !== "mailpool") {
      return false;
    }

    const errorInfo = classifyAutomationError(error);
    if (errorInfo?.code !== "mailbox_code_timeout") {
      return false;
    }

    const email = String(mailboxAccount?.email || "").trim().toLowerCase();
    if (!email) {
      return false;
    }

    await this.resources.markMailboxPoolEntryDisabledByEmail(email, {
      reason: errorInfo.code,
    });
    logger?.warn("邮箱验证码持续未到，已停用邮箱池条目", {
      email,
      reason: errorInfo.code,
    });
    return true;
  }

  async markMailboxDisabledOnPhoneRequired(
    config: AutomationConfig,
    mailboxAccount: MailboxAccount,
    error: unknown,
    logger?: RunLogger,
  ): Promise<boolean> {
    if (config.mail.provider !== "mailpool") {
      return false;
    }

    const errorInfo = classifyAutomationError(error);
    if (errorInfo?.code !== "phone_required") {
      return false;
    }

    const email = String(mailboxAccount?.email || "").trim().toLowerCase();
    if (!email) {
      return false;
    }

    await this.resources.markMailboxPoolEntryDisabledByEmail(email, {
      reason: errorInfo.code,
    });
    logger?.warn("邮箱命中 add-phone，已停用邮箱池条目", {
      email,
      reason: errorInfo.code,
    });
    return true;
  }
}
