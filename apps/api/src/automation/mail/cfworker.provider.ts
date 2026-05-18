import type { MailboxAccount, RunLogger } from "../automation.types";

import {
  delayWithStopCheck,
  fetchWithRetry,
  generateReadableLocalPart,
  inspectVerificationMessages,
  maskSecret,
  normalizeDomain,
  reserveReadableLocalPart,
  resolveMessageId,
  summarizeMailMessages,
  delay,
} from "./utils";

export class CFWorkerProvider {
  private static readonly createInboxAttempts = 8;

  private apiBase: string;
  private adminPassword: string;
  private adminToken: string;
  private domain: string;
  private subdomain: string;
  private otpTimeoutMs: number;
  private pollIntervalMs: number;
  private logger?: RunLogger;

  constructor(
    config: {
      apiBase: string;
      adminPassword?: string;
      adminToken?: string;
      domain: string;
      subdomain?: string;
      otpTimeoutMs?: number;
      pollIntervalMs?: number;
    },
    logger?: RunLogger,
  ) {
    this.apiBase = String(config.apiBase || "").replace(/\/+$/, "");
    this.adminPassword = String(config.adminPassword || "").trim();
    this.adminToken = String(config.adminToken || "").trim();
    this.domain = normalizeDomain(config.domain);
    this.subdomain = normalizeDomain(config.subdomain);
    this.otpTimeoutMs = Math.max(Number(config.otpTimeoutMs || 180000), 1000);
    this.pollIntervalMs = Math.max(Number(config.pollIntervalMs || 3000), 1000);
    this.logger = logger;
  }

  async createInbox(): Promise<MailboxAccount> {
    this.ensureConfigured();

    let data: Record<string, unknown> = {};
    let lastError: unknown;

    for (let attempt = 1; attempt <= CFWorkerProvider.createInboxAttempts; attempt += 1) {
      const payload = {
        enablePrefix: true,
        name: await generateReadableLocalPart(),
        domain: this.mailDomain(),
      };

      try {
        data = await this.requestJsonObject("/admin/new_address", {
          method: "POST",
          body: payload,
          retryNonOk: false,
        });
        break;
      } catch (error) {
        lastError = error;
        if (!isDuplicateAddressError(error) || attempt >= CFWorkerProvider.createInboxAttempts) {
          throw error;
        }
        reserveReadableLocalPart(payload.name);
        this.logger?.warn("自建邮箱地址已存在，换一个单词地址重试", {
          provider: "cfworker",
          name: payload.name,
          attempt,
          message: formatError(error),
        });
      }
    }

    const email = String(data.address || data.email || "").trim();

    if (!email) {
      throw new Error(`CFWorker 创建邮箱失败: ${JSON.stringify(data || {}) || formatError(lastError)}`);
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

  async releaseInbox(_account: MailboxAccount): Promise<void> {}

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
    let lastMessages: Array<Record<string, unknown>> = [];

    this.logger?.wait("开始等待邮箱验证码", {
      email: account.email,
      timeoutMs,
    });

    while (Date.now() < deadline) {
      await assertNotStopped?.();
      this.logger?.wait("轮询邮箱收件箱", {
        email: account.email,
      });
      let messages: Array<Record<string, unknown>> = [];
      try {
        messages = await this.listMails(account.email);
      } catch (error) {
        this.logger?.warn("邮箱轮询失败，继续重试", {
          provider: "cfworker",
          email: account.email,
          message: formatError(error),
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

  async listMails(email: string): Promise<Array<Record<string, unknown>>> {
    const search = new URLSearchParams({
      limit: "20",
      offset: "0",
      ...(email ? { address: email } : {}),
    });
    const payload = await this.requestJson(`/admin/mails?${search.toString()}`, {
      method: "GET",
    });

    const records = Array.isArray(payload)
      ? payload
      : Array.isArray(payload.results)
        ? payload.results
        : [];

    return records.filter(isRecord);
  }

  async requestJson(pathname: string, options: { method?: string; body?: unknown; retryNonOk?: boolean } = {}): Promise<Record<string, unknown> | Record<string, unknown>[]> {
    const { method = "GET", body, retryNonOk = true } = options;
    const attempts = retryNonOk ? 3 : 1;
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
        let payload: unknown;
        try {
          payload = JSON.parse(text);
        } catch {
          lastError = new Error(`CFWorker ${pathname} 返回非 JSON: HTTP ${response.status} content-type=${contentType || "(missing)"} body=${bodyText.slice(0, 200)}`);
        }

        if (payload !== undefined) {
          if (!response.ok) {
            lastError = new Error(`CFWorker ${pathname} 请求失败: HTTP ${response.status} ${JSON.stringify(payload)}`);
          } else {
            if (Array.isArray(payload)) {
              return payload.filter(isRecord);
            }
            return isRecord(payload) ? payload : {};
          }
        }
      }

      if (attempt < attempts && (retryNonOk || response.ok)) {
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

  private async requestJsonObject(pathname: string, options: { method?: string; body?: unknown; retryNonOk?: boolean } = {}): Promise<Record<string, unknown>> {
    const payload = await this.requestJson(pathname, options);
    return Array.isArray(payload) ? {} : payload;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "");
}

function isDuplicateAddressError(error: unknown): boolean {
  const message = formatError(error).toLowerCase();
  return [
    "duplicate",
    "already exists",
    "already exist",
    "exists",
    "exist",
    "conflict",
    "重复",
    "已存在",
    "存在",
  ].some((needle) => message.includes(needle));
}
