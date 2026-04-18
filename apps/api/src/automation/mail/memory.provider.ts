import type { MailConfig, MailboxAccount, RunLogger } from "../automation.types";

import { generateLocalPart, maskSecret } from "./utils";

export class MemoryMailProvider {
  private email: string;
  private codes: string[];
  private logger?: RunLogger;

  constructor(config: Pick<MailConfig, "email" | "codes">, logger?: RunLogger) {
    this.email = String(config.email || "").trim() || `${generateLocalPart()}@example.test`;
    this.codes = Array.isArray(config.codes) ? [...config.codes] : [];
    this.logger = logger;
  }

  async createInbox(): Promise<MailboxAccount> {
    this.logger?.mail("测试邮箱已就绪", {
      provider: "memory",
      email: this.email,
    });

    return {
      email: this.email,
      accountId: this.email,
      beforeIds: [],
    };
  }

  async releaseInbox(_account: MailboxAccount): Promise<void> {}

  async getVerificationCode(): Promise<string> {
    if (!this.codes.length) {
      throw new Error("MemoryMailProvider 没有可用验证码");
    }

    const code = this.codes.shift()!;
    this.logger?.success("已收到邮箱验证码", {
      email: this.email,
      code: maskSecret(code),
      provider: "memory",
    });
    return code;
  }
}
