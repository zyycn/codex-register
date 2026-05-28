import { Injectable } from "@nestjs/common";

import type { AutomationConfig, MailProvider, MailboxAccount, RunLogger } from "./automation.types";
import { createMailProvider } from "./mail";
import { MailboxTerminalError, resolveMailboxTerminalDisposition } from "./mail/utils";
import { classifyAutomationError } from "../common/automation-error-info";
import { ResourcesService } from "../resources/resources.service";

@Injectable()
export class MailProviderService {
  constructor(private readonly resources: ResourcesService) {}

  async create(
    config: AutomationConfig,
    logger: RunLogger | undefined,
    options: { sub2apiAccountId?: number } = {},
  ): Promise<MailProvider | null> {
    const resolvedMail = await this.resources.applyMailInventory(config.mail, {
      sub2api: {
        apiUrl: config.sub2apiApiUrl,
        apiKey: config.sub2apiApiKey,
      },
      sub2apiAccountId: options.sub2apiAccountId,
    });
    return createMailProvider({ ...config, mail: resolvedMail }, logger);
  }

  async markMailboxUsed(config: AutomationConfig, mailboxAccount: MailboxAccount): Promise<void> {
    if (config.mail.provider === "sub2api-error-mailpool") {
      return;
    }
    if (config.mail.provider === "oauth-mailpool") {
      const poolEntryId = String(mailboxAccount?.poolEntryId || "").trim();
      if (!poolEntryId) {
        return;
      }
      await this.resources.markOAuthMailboxPoolEntryUsedById(poolEntryId);
      return;
    }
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
    if (config.mail.provider === "sub2api-error-mailpool") {
      return false;
    }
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
      });
    } else {
      await this.resources.markMailboxPoolEntryCooldownByEmail(target.email, {
        cooldownMs: disposition.cooldownMs,
        reason: error.reason,
      });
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
    if (config.mail.provider === "sub2api-error-mailpool") {
      return false;
    }
    if (!isMailboxPoolProvider(config.mail.provider)) {
      return false;
    }

    const errorInfo = classifyAutomationError(error);
    if (errorInfo?.code !== "mailbox_code_timeout") {
      return false;
    }

    const target = resolveMailboxPoolTarget(config, mailboxAccount);
    if (!target) {
      return false;
    }

    if (target.kind === "oauth-mailbox") {
      await this.resources.markOAuthMailboxPoolEntryDisabledById(target.id, {
        reason: errorInfo.code,
      });
    } else {
      await this.resources.markMailboxPoolEntryDisabledByEmail(target.email, {
        reason: errorInfo.code,
      });
    }
    logger?.warn("邮箱验证码持续未到，已停用邮箱池条目", {
      email: target.email,
      poolEntryId: target.kind === "oauth-mailbox" ? target.id : undefined,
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
    if (config.mail.provider === "sub2api-error-mailpool") {
      return false;
    }
    if (!isMailboxPoolProvider(config.mail.provider)) {
      return false;
    }

    const errorInfo = classifyAutomationError(error);
    if (errorInfo?.code !== "phone_required") {
      return false;
    }

    const target = resolveMailboxPoolTarget(config, mailboxAccount);
    if (!target) {
      return false;
    }

    if (target.kind === "oauth-mailbox") {
      await this.resources.markOAuthMailboxPoolEntryDisabledById(target.id, {
        reason: errorInfo.code,
      });
    } else {
      await this.resources.markMailboxPoolEntryDisabledByEmail(target.email, {
        reason: errorInfo.code,
      });
    }
    logger?.warn("邮箱命中 add-phone，已停用邮箱池条目", {
      email: target.email,
      poolEntryId: target.kind === "oauth-mailbox" ? target.id : undefined,
      reason: errorInfo.code,
    });
    return true;
  }
}

function isMailboxPoolProvider(provider: string): boolean {
  return provider === "mailpool" || provider === "oauth-mailpool" || provider === "sub2api-error-mailpool";
}

function resolveMailboxPoolTarget(
  config: AutomationConfig,
  mailboxAccount: MailboxAccount,
): { kind: "mailbox"; email: string; id: string } | { kind: "oauth-mailbox"; email: string; id: string } | null {
  const email = String(mailboxAccount?.email || "").trim().toLowerCase();
  if (!email) {
    return null;
  }
  if (config.mail.provider === "oauth-mailpool" || config.mail.provider === "sub2api-error-mailpool") {
    const id = String(mailboxAccount?.poolEntryId || "").trim();
    return id ? { kind: "oauth-mailbox", email, id } : null;
  }
  return { kind: "mailbox", email, id: email };
}
