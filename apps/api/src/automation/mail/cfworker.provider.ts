import type { RunLogger } from "../automation.types";

import {
  delayWithStopCheck,
  fetchWithRetry,
  generateLocalPart,
  inspectVerificationMessages,
  maskSecret,
  normalizeDomain,
  resolveMessageId,
  summarizeMailMessages,
  delay,
} from "./utils";

export class CFWorkerProvider {
  private apiBase: string;
  private adminPassword: string;
  private adminToken: string;
  private domain: string;
  private subdomain: string;
  private otpTimeoutMs: number;
  private pollIntervalMs: number;
  private logger?: RunLogger;

  constructor(config: any, logger?: RunLogger) {
    this.apiBase = String(config.apiBase || "").replace(/\/+$/, "");
    this.adminPassword = String(config.adminPassword || "").trim();
    this.adminToken = String(config.adminToken || "").trim();
    this.domain = normalizeDomain(config.domain);
    this.subdomain = normalizeDomain(config.subdomain);
    this.otpTimeoutMs = Math.max(Number(config.otpTimeoutMs || 180000), 1000);
    this.pollIntervalMs = Math.max(Number(config.pollIntervalMs || 3000), 1000);
    this.logger = logger;
  }

  async createInbox(): Promise<any> {
    this.ensureConfigured();

    const payload = {
      enablePrefix: true,
      name: generateLocalPart(),
      domain: this.mailDomain(),
    };

    const data = await this.requestJson("/admin/new_address", {
      method: "POST",
      body: payload,
    });
    const email = String(data.address || data.email || "").trim();

    if (!email) {
      throw new Error(`CFWorker 创建邮箱失败: ${JSON.stringify(data)}`);
    }

    const account = {
      email,
      accountId: String(data.jwt || email),
      beforeIds: await this.getCurrentIds(email),
    };

    this.logger?.mail("已生成临时邮箱", {
      provider: "cfworker",
      email,
      domain: this.mailDomain(),
    });

    return account;
  }

  async getVerificationCode(options: any): Promise<string> {
    const {
      account,
      timeoutMs = this.otpTimeoutMs,
      senderHint = "openai",
      codePattern = "",
      emailHint = account.email,
      notBeforeMs,
      subjectAllowPatterns,
      subjectIgnorePatterns,
    } = options;
    const beforeIds = new Set(account.beforeIds || []);
    const deadline = Date.now() + timeoutMs;
    const assertNotStopped = typeof options.assertNotStopped === "function" ? options.assertNotStopped : undefined;
    let lastMessages: any[] = [];

    this.logger?.wait("开始等待邮箱验证码", {
      email: account.email,
      timeoutMs,
    });

    while (Date.now() < deadline) {
      await assertNotStopped?.();
      this.logger?.wait("轮询邮箱收件箱", {
        email: account.email,
      });
      let messages: any[] = [];
      try {
        messages = await this.listMails(account.email);
      } catch (error: any) {
        this.logger?.warn("邮箱轮询失败，继续重试", {
          provider: "cfworker",
          email: account.email,
          message: error.message,
        });
        await delayWithStopCheck(this.pollIntervalMs, assertNotStopped);
        continue;
      }
      lastMessages = messages;
      this.logger?.mail("邮箱收件箱已拉取", {
        provider: "cfworker",
        email: account.email,
        messageCount: messages.length,
        messages: summarizeMailMessages(messages),
      });
      const inspection = inspectVerificationMessages(messages, {
        beforeIds,
        senderHint,
        codePattern,
        emailHint,
        addressFiltered: Boolean(account.email),
        notBeforeMs,
        subjectAllowPatterns,
        subjectIgnorePatterns,
      });
      if (inspection.terminalError) {
        this.logger?.warn("邮箱出现终态邮件，停止继续等待验证码", {
          provider: "cfworker",
          email: account.email,
          reason: inspection.terminalError.reason,
          summary: inspection.terminalError.summary,
        });
        throw inspection.terminalError;
      }
      const code = inspection.code;

      if (code) {
        account.beforeIds = await this.getCurrentIds(account.email);
        this.logger?.success("已收到邮箱验证码", {
          email: account.email,
          code: maskSecret(code),
        });
        return code;
      }

      await delayWithStopCheck(this.pollIntervalMs, assertNotStopped);
    }

    this.logger?.warn("邮箱验证码等待超时，最近一次收件箱摘要", {
      provider: "cfworker",
      email: account.email,
      messageCount: lastMessages.length,
      messages: summarizeMailMessages(lastMessages),
    });
    throw new Error(`等待邮箱验证码超时: ${account.email}`);
  }

  async getCurrentIds(email: string): Promise<string[]> {
    try {
      const messages = await this.listMails(email);
      return messages
        .map((message, index) => resolveMessageId(message, index))
        .filter(Boolean);
    } catch (error) {
      return [];
    }
  }

  async listMails(email: string): Promise<any[]> {
    const search = new URLSearchParams({
      limit: "20",
      offset: "0",
      ...(email ? { address: email } : {}),
    });
    const payload = await this.requestJson(`/admin/mails?${search.toString()}`, {
      method: "GET",
    });

    if (Array.isArray(payload.results)) {
      return payload.results.filter((item: unknown) => item && typeof item === "object");
    }

    if (Array.isArray(payload)) {
      return payload.filter((item) => item && typeof item === "object");
    }

    return [];
  }

  async requestJson(pathname: string, options: any = {}): Promise<any> {
    const { method = "GET", body } = options;
    const attempts = 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const response = await fetchWithRetry(`${this.apiBase}${pathname}`, {
        method,
        headers: {
          Accept: "application/json, text/plain, */*",
          "Content-Type": "application/json",
          ...(this.adminToken ? { Authorization: this.adminToken } : { "x-admin-auth": this.adminPassword }),
        },
        body: body ? JSON.stringify(body) : undefined,
      }, `CFWorker ${pathname}`);

      const contentType = String(response.headers.get("content-type") || "").trim();
      const text = await response.text().catch(() => "");
      const bodyText = text.trim();

      if (!bodyText) {
        lastError = new Error(`CFWorker ${pathname} 返回空响应: HTTP ${response.status} content-type=${contentType || "(missing)"}`);
      } else {
        let payload: any;
        try {
          payload = JSON.parse(text);
        } catch {
          lastError = new Error(`CFWorker ${pathname} 返回非 JSON: HTTP ${response.status} content-type=${contentType || "(missing)"} body=${bodyText.slice(0, 200)}`);
        }

        if (payload) {
          if (!response.ok) {
            lastError = new Error(`CFWorker ${pathname} 请求失败: HTTP ${response.status} ${JSON.stringify(payload)}`);
          } else {
            return payload;
          }
        }
      }

      if (attempt < attempts) {
        this.logger?.warn("邮箱接口响应异常，准备重试", {
          provider: "cfworker",
          pathname,
          attempt,
          status: response.status,
          contentType: contentType || "(missing)",
          body: bodyText.slice(0, 120),
        });
        await delay(250 * attempt);
      }
    }

    throw lastError ?? new Error(`CFWorker ${pathname} 请求失败`);
  }

  ensureConfigured(): void {
    if (!this.apiBase || (!this.adminPassword && !this.adminToken) || !this.domain) {
      throw new Error("CFWorker 配置不完整，需要 apiBase、adminPassword/adminToken、domain");
    }
  }

  mailDomain(): string {
    return this.subdomain ? `${this.subdomain}.${this.domain}` : this.domain;
  }
}
