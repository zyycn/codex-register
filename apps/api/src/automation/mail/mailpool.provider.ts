import type { MailConfig, MailboxAccount, RunLogger } from "../automation.types";

import { CFWorkerProvider } from "./cfworker.provider";

export class MailPoolProvider {
  private static reservedPoolEmails = new Set<string>();
  private poolEmails: PoolEmailEntry[];
  private mailReader: CFWorkerProvider;
  private logger?: RunLogger;

  constructor(config: Pick<MailConfig, "mailPoolEmail" | "apiBase" | "adminPassword" | "adminToken" | "domain" | "subdomain" | "otpTimeoutMs" | "pollIntervalMs">, logger?: RunLogger) {
    this.poolEmails = parseMailPoolEmails(config.mailPoolEmail);
    this.mailReader = new CFWorkerProvider(config, logger);
    this.logger = logger;
  }

  async createInbox(): Promise<MailboxAccount> {
    this.ensureConfigured();

    const reservedEmail = this.reservePoolEmail();
    try {
      const forwardAccount = {
        email: "",
        accountId: "shared-admin-inbox",
        beforeIds: await this.mailReader.getCurrentIds(""),
      };
      const account = {
        email: reservedEmail.email,
        accountId: reservedEmail.email,
        poolEntryId: reservedEmail.id,
        poolKind: reservedEmail.kind,
        beforeIds: Array.isArray(forwardAccount.beforeIds) ? [...forwardAccount.beforeIds] : [],
        forwardAccount,
      };

      this.logger?.mail("邮箱池固定地址已就绪，验证码走现有自建收件箱", {
        provider: "mailpool",
        email: reservedEmail.email,
        poolEntryId: reservedEmail.id,
      });

      return account;
    } catch (error) {
      if (reservedEmail) {
        this.releasePoolEmail(reservedEmail.id);
      }
      throw error;
    }
  }

  async releaseInbox(account: MailboxAccount): Promise<void> {
    const entryId = String(account?.poolEntryId || account?.email || "").trim().toLowerCase();
    if (entryId) {
      this.releasePoolEmail(entryId);
    }
  }

  async getVerificationCode(options: {
    account: MailboxAccount;
    timeoutMs?: number;
    senderHint?: string;
    codePattern?: string;
    emailHint?: string;
    notBeforeMs?: number | (() => number);
    subjectAllowPatterns?: Array<string | RegExp>;
    subjectIgnorePatterns?: Array<string | RegExp>;
    assertNotStopped?: () => Promise<void>;
  }): Promise<string> {
    const { account, timeoutMs, senderHint = "openai", codePattern = "" } = options;
    const forwardAccount = account?.forwardAccount || account;
    if (!forwardAccount?.email && !account?.email) {
      throw new Error("MailPool 缺少邮箱上下文");
    }

    return this.mailReader.getVerificationCode({
      account: forwardAccount,
      timeoutMs,
      senderHint,
      codePattern,
      emailHint: options.emailHint || account.email || forwardAccount.email || "",
      notBeforeMs: options.notBeforeMs,
      subjectAllowPatterns: options.subjectAllowPatterns,
      subjectIgnorePatterns: options.subjectIgnorePatterns,
      assertNotStopped: options.assertNotStopped,
    });
  }

  ensureConfigured(): void {
    if (!this.poolEmails.length) {
      throw new Error("MailPool 配置不完整，需要 mailPoolEmail");
    }
    this.mailReader.ensureConfigured();
  }

  static resetSharedStateForTests(): void {
    MailPoolProvider.reservedPoolEmails.clear();
  }

  private reservePoolEmail(): PoolEmailEntry {
    for (const candidate of this.poolEmails) {
      if (!candidate.email || !candidate.id) {
        continue;
      }
      if (MailPoolProvider.reservedPoolEmails.has(candidate.id)) {
        continue;
      }
      MailPoolProvider.reservedPoolEmails.add(candidate.id);
      return candidate;
    }

    throw new Error("MailPool 邮箱池已耗尽");
  }

  private releasePoolEmail(entryId: string): void {
    if (!entryId || !this.poolEmails.some(item => item.id === entryId)) {
      return;
    }
    MailPoolProvider.reservedPoolEmails.delete(entryId);
  }
}

type PoolEmailEntry = {
  id: string;
  email: string;
  kind: "mailbox" | "oauth-mailbox";
};

function parseMailPoolEmails(raw: string): PoolEmailEntry[] {
  const entries: PoolEmailEntry[] = [];
  const seen = new Set<string>();

  for (const line of String(raw || "").replace(/;/g, "\n").split(/\r?\n/)) {
    const normalizedLine = String(line || "").trim();
    const candidates = normalizedLine.startsWith("{") ? [normalizedLine] : normalizedLine.split(",");
    for (const candidate of candidates) {
      const item = parsePoolEmailEntry(candidate);
      if (!item || seen.has(item.id)) {
        continue;
      }
      seen.add(item.id);
      entries.push(item);
    }
  }

  return entries;
}

function parsePoolEmailEntry(raw: string): PoolEmailEntry | null {
  const value = String(raw || "").trim();
  if (!value) {
    return null;
  }

  if (value.startsWith("{")) {
    try {
      const parsed = JSON.parse(value) as Record<string, unknown>;
      const email = normalizeEmail(parsed.email);
      const id = String(parsed.id || "").trim().toLowerCase();
      if (email && id) {
        return {
          id,
          email,
          kind: "oauth-mailbox",
        };
      }
    } catch {
      return null;
    }
  }

  const email = normalizeEmail(value);
  if (!email) {
    return null;
  }
  return {
    id: email,
    email,
    kind: "mailbox",
  };
}

function normalizeEmail(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}
