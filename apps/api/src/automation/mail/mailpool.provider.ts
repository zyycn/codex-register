import type { RunLogger } from "../automation.types";

import { CFWorkerProvider } from "./cfworker.provider";

export class MailPoolProvider {
  private static reservedPoolEmails = new Set<string>();
  private poolEmails: string[];
  private mailReader: CFWorkerProvider;
  private logger?: RunLogger;

  constructor(config: any, logger?: RunLogger) {
    this.poolEmails = parseMailPoolEmails(config.mailPoolEmail);
    this.mailReader = new CFWorkerProvider(config, logger);
    this.logger = logger;
  }

  async createInbox(): Promise<any> {
    this.ensureConfigured();

    const reservedEmail = this.reservePoolEmail();
    try {
      const forwardAccount = {
        email: "",
        accountId: "shared-admin-inbox",
        beforeIds: await this.mailReader.getCurrentIds(""),
      };
      const account = {
        email: reservedEmail,
        accountId: reservedEmail,
        beforeIds: Array.isArray(forwardAccount.beforeIds) ? [...forwardAccount.beforeIds] : [],
        forwardAccount,
      };

      this.logger?.mail("邮箱池固定地址已就绪，验证码走现有自建收件箱", {
        provider: "mailpool",
        email: reservedEmail,
      });

      return account;
    } catch (error) {
      if (reservedEmail) {
        this.releasePoolEmail(reservedEmail);
      }
      throw error;
    }
  }

  async releaseInbox(account: any): Promise<void> {
    const email = String(account?.email || "").trim().toLowerCase();
    if (email) {
      this.releasePoolEmail(email);
    }
  }

  async getVerificationCode(options: any): Promise<string> {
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
      emailHint: account.email || forwardAccount.email || "",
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

  private reservePoolEmail(): string {
    for (const candidate of this.poolEmails) {
      if (!candidate) {
        continue;
      }
      if (MailPoolProvider.reservedPoolEmails.has(candidate)) {
        continue;
      }
      MailPoolProvider.reservedPoolEmails.add(candidate);
      return candidate;
    }

    throw new Error("MailPool 邮箱池已耗尽");
  }

  private releasePoolEmail(email: string): void {
    if (!email || !this.poolEmails.includes(email)) {
      return;
    }
    MailPoolProvider.reservedPoolEmails.delete(email);
  }
}

function parseMailPoolEmails(raw: string): string[] {
  const value = String(raw || "").trim();
  if (!value) {
    return [];
  }
  const result: string[] = [];
  const seen = new Set<string>();
  value.replace(/;/g, "\n").split(/\r?\n/).forEach((line) => {
    line.split(",").forEach((item) => {
      const email = String(item || "").trim().toLowerCase();
      if (!email || seen.has(email)) {
        return;
      }
      seen.add(email);
      result.push(email);
    });
  });
  return result;
}
