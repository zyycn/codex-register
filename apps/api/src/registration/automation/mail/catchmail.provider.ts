import type { MailConfig, MailboxAccount, RunLogger } from "../automation.types";
import {
  delayWithStopCheck,
  generateReadableLocalPart,
  inspectVerificationMessages,
  resolveMessageId,
  summarizeMailMessages,
} from "./utils";

const CATCHMAIL_MIN_REQUEST_INTERVAL_MS = 1100;
const CATCHMAIL_MESSAGE_DETAIL_ATTEMPTS = 5;

export class CatchMailProvider {
  private static domainCursor = 0;
  private static nextRequestAt = 0;
  private static requestQueue: Promise<void> = Promise.resolve();

  private readonly apiBase: string;
  private readonly domains: string[];
  private readonly otpTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly logger?: RunLogger;

  constructor(
    config: Pick<MailConfig, "catchmailApiBase" | "catchmailDomains" | "otpTimeoutMs" | "pollIntervalMs">,
    logger?: RunLogger,
  ) {
    this.apiBase = String(config.catchmailApiBase || "https://api.catchmail.io").trim().replace(/\/+$/, "");
    this.domains = normalizeDomains(config.catchmailDomains);
    this.otpTimeoutMs = Math.max(Number(config.otpTimeoutMs || 180000), 1000);
    this.pollIntervalMs = Math.max(Number(config.pollIntervalMs || 3000), 1000);
    this.logger = logger;
  }

  async createInbox(): Promise<MailboxAccount> {
    this.ensureConfigured();
    const domain = this.reserveDomain();
    const email = `${await generateReadableLocalPart()}@${domain}`;

    this.logger?.mail("已生成 CatchMail 邮箱", {
      provider: "catchmail",
      email,
      domain,
    });

    return {
      email,
      accountId: email,
      beforeIds: [],
    };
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
    this.ensureConfigured();
    const {
      account,
      timeoutMs = this.otpTimeoutMs,
      senderHint = "openai",
      codePattern = "",
      emailHint = account.email,
      notBeforeMs,
      subjectAllowPatterns,
      subjectIgnorePatterns,
      assertNotStopped,
    } = options;
    const deadline = Date.now() + timeoutMs;
    const beforeIds = new Set(account.beforeIds || []);
    const detailAttempts = new Map<string, number>();
    let lastMessages: Array<Record<string, unknown>> = [];

    this.logger?.wait("开始等待 CatchMail 验证码", {
      email: account.email,
      timeoutMs,
    });

    while (Date.now() < deadline) {
      await assertNotStopped?.();
      let messages: Array<Record<string, unknown>> = [];
      try {
        messages = await this.listMessages(account.email, assertNotStopped);
      } catch (error) {
        this.logger?.warn("CatchMail 邮件列表读取失败，继续重试", {
          provider: "catchmail",
          email: account.email,
          message: formatError(error),
        });
        await delayWithStopCheck(this.pollIntervalMs, assertNotStopped);
        continue;
      }

      lastMessages = messages;
      this.logger?.mail("CatchMail 收件箱已拉取", {
        provider: "catchmail",
        email: account.email,
        messageCount: messages.length,
        messages: summarizeMailMessages(messages),
      });

      for (let index = 0; index < messages.length; index += 1) {
        await assertNotStopped?.();
        const message = messages[index];
        const messageId = resolveMessageId(message, index);
        if (!messageId || beforeIds.has(messageId)) {
          continue;
        }

        const attempts = detailAttempts.get(messageId) ?? 0;
        if (attempts >= CATCHMAIL_MESSAGE_DETAIL_ATTEMPTS) {
          continue;
        }
        detailAttempts.set(messageId, attempts + 1);

        let detail: Record<string, unknown>;
        try {
          detail = await this.getMessageDetail(account.email, messageId, assertNotStopped);
        } catch (error) {
          this.logger?.warn("CatchMail 邮件详情暂不可用", {
            provider: "catchmail",
            email: account.email,
            messageId,
            attempt: attempts + 1,
            message: formatError(error),
          });
          continue;
        }

        const normalizedMessage = normalizeCatchMailMessage(message, detail);
        const inspection = inspectVerificationMessages([normalizedMessage], {
          beforeIds,
          senderHint,
          codePattern,
          emailHint,
          addressFiltered: true,
          notBeforeMs,
          subjectAllowPatterns,
          subjectIgnorePatterns,
        });
        if (inspection.terminalError) {
          throw inspection.terminalError;
        }
        if (inspection.code) {
          account.beforeIds = messages
            .map((item, messageIndex) => resolveMessageId(item, messageIndex))
            .filter(Boolean);
          this.logger?.success("已收到 CatchMail 验证码", {
            email: account.email,
            code: inspection.code,
          });
          return inspection.code;
        }
      }

      await delayWithStopCheck(this.pollIntervalMs, assertNotStopped);
    }

    this.logger?.warn("CatchMail 验证码等待超时", {
      provider: "catchmail",
      email: account.email,
      messageCount: lastMessages.length,
      messages: summarizeMailMessages(lastMessages),
    });
    throw new Error(`等待 CatchMail 验证码超时: ${account.email}`);
  }

  async listMessages(
    address: string,
    assertNotStopped?: () => Promise<void>,
  ): Promise<Array<Record<string, unknown>>> {
    const url = new URL(`${this.apiBase}/api/v1/mailbox`);
    url.searchParams.set("address", address);
    url.searchParams.set("page", "1");
    url.searchParams.set("page_size", "50");
    const payload = await this.requestJson(url, true, assertNotStopped);
    if (!payload) {
      return [];
    }
    const messages = payload.messages;
    return Array.isArray(messages) ? messages.filter(isRecord) : [];
  }

  async getMessageDetail(
    address: string,
    messageId: string,
    assertNotStopped?: () => Promise<void>,
  ): Promise<Record<string, unknown>> {
    const safeMessageId = encodeURIComponent(messageId);
    const url = new URL(`${this.apiBase}/api/v1/message/${safeMessageId}`);
    url.searchParams.set("mailbox", address);
    const payload = await this.requestJson(url, false, assertNotStopped);
    if (!payload) {
      throw new Error(`CatchMail 邮件不存在: ${messageId}`);
    }
    return payload;
  }

  ensureConfigured(): void {
    if (!this.apiBase || !this.domains.length) {
      throw new Error("CatchMail 配置不完整，需要服务地址和至少一个自定义域名");
    }
    let parsed: URL;
    try {
      parsed = new URL(this.apiBase);
    } catch {
      throw new Error("CatchMail 服务地址无效");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("CatchMail 服务地址仅支持 HTTP 或 HTTPS");
    }
  }

  static resetSharedStateForTests(): void {
    CatchMailProvider.domainCursor = 0;
    CatchMailProvider.nextRequestAt = 0;
    CatchMailProvider.requestQueue = Promise.resolve();
  }

  private reserveDomain(): string {
    const domain = this.domains[CatchMailProvider.domainCursor % this.domains.length];
    CatchMailProvider.domainCursor += 1;
    return domain;
  }

  private async requestJson(
    url: URL,
    allowNotFound: boolean,
    assertNotStopped?: () => Promise<void>,
  ): Promise<Record<string, unknown> | null> {
    await this.reserveRequestSlot(assertNotStopped);
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });

    if (response.status === 429) {
      CatchMailProvider.deferRequests(response.headers.get("retry-after"));
    }
    if (allowNotFound && response.status === 404) {
      return null;
    }

    const text = await response.text().catch(() => "");
    if (!response.ok) {
      throw new Error(`CatchMail 请求失败: HTTP ${response.status} ${text.slice(0, 160)}`.trim());
    }

    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`CatchMail 返回非 JSON: ${text.slice(0, 160)}`.trim());
    }
    if (!isRecord(payload)) {
      throw new Error("CatchMail 返回格式错误");
    }
    return payload;
  }

  private async reserveRequestSlot(assertNotStopped?: () => Promise<void>): Promise<void> {
    const reservation = CatchMailProvider.requestQueue.then(async () => {
      const waitMs = Math.max(0, CatchMailProvider.nextRequestAt - Date.now());
      if (waitMs > 0) {
        await delayWithStopCheck(waitMs, assertNotStopped);
      }
      CatchMailProvider.nextRequestAt = Date.now() + CATCHMAIL_MIN_REQUEST_INTERVAL_MS;
    });
    CatchMailProvider.requestQueue = reservation.catch(() => {});
    await reservation;
  }

  private static deferRequests(retryAfter: string | null): void {
    const numericSeconds = Number(retryAfter);
    const retryAt = Number.isFinite(numericSeconds)
      ? Date.now() + Math.max(1, numericSeconds) * 1000
      : Date.parse(String(retryAfter || ""));
    const fallback = Date.now() + 2000;
    CatchMailProvider.nextRequestAt = Math.max(
      CatchMailProvider.nextRequestAt,
      Number.isFinite(retryAt) ? retryAt : fallback,
    );
  }
}

function normalizeCatchMailMessage(
  summary: Record<string, unknown>,
  detail: Record<string, unknown>,
): Record<string, unknown> {
  const body = isRecord(detail.body) ? detail.body : {};
  const textParts = [
    summary.text,
    summary.content,
    summary.raw,
    summary.snippet,
    detail.text,
    detail.content,
    detail.raw,
    detail.snippet,
    body.text,
    ...normalizeHtmlParts(body.html),
    ...normalizeHtmlParts(detail.html),
  ]
    .map(value => String(value || "").trim())
    .filter(Boolean);

  return {
    ...summary,
    ...detail,
    id: detail.id || summary.id,
    from: detail.from || summary.from,
    to: normalizeRecipients(detail.to || summary.to),
    subject: detail.subject || summary.subject,
    date: detail.date || summary.date,
    text: textParts.join("\n"),
  };
}

function normalizeHtmlParts(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

function normalizeRecipients(value: unknown): string {
  return Array.isArray(value) ? value.map(item => String(item || "").trim()).filter(Boolean).join(", ") : String(value || "").trim();
}

function normalizeDomains(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const domains: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const domain = String(item || "").trim().replace(/^@/, "").replace(/\.+$/, "").toLowerCase();
    if (!domain || seen.has(domain)) {
      continue;
    }
    seen.add(domain);
    domains.push(domain);
  }
  return domains;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error || "");
}
