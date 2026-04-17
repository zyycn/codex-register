export function normalizeMailList(payload: any): any[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const data = payload.data;
  if (!Array.isArray(data)) {
    return [];
  }

  return data.filter((item) => item && typeof item === "object");
}

export function summarizeMailMessages(messages: any[], limit = 3): Array<Record<string, unknown>> {
  if (!Array.isArray(messages) || !messages.length) {
    return [];
  }

  return messages.slice(0, Math.max(limit, 0)).map((message, index) => ({
    index,
    id: resolveMessageId(message, index),
    subject: decodeMimeHeaderValue(extractRawHeader(message.raw, "Subject") || message.subject || ""),
    from: String(message.sendEmail || message.fromEmail || message.from || message.address || "").trim(),
    to: String(message.toEmail || message.to || "").trim(),
    textPreview: cleanupText(message.text || message.content || "").slice(0, 160),
    htmlPreview: cleanupText(message.html || "").slice(0, 160),
  }));
}

export class MailboxTerminalError extends Error {
  reason: string;
  summary: Record<string, string>;

  constructor(reason: string, summary: Record<string, string>) {
    const title = summary.subject || summary.from || summary.id || "unknown";
    super(`邮箱出现终态邮件(${reason}): ${title}`);
    this.name = "MailboxTerminalError";
    this.reason = reason;
    this.summary = summary;
  }
}

export type MailboxTerminalDisposition = {
  action: "fail" | "cooldown";
  cooldownMs: number;
};

const mailboxTerminalCooldownReasons = new Set([
  "provider_policy_block",
  "provider_account_disable_warning",
  "provider_multiple_registrations",
  "signup_risk_control",
  "signup_abuse_warning",
]);

export function resolveMailboxTerminalDisposition(reason: string): MailboxTerminalDisposition {
  const normalizedReason = String(reason || "").trim().toLowerCase();
  if (mailboxTerminalCooldownReasons.has(normalizedReason)) {
    return {
      action: "cooldown",
      cooldownMs: 30 * 60 * 1000,
    };
  }

  return {
    action: "fail",
    cooldownMs: 0,
  };
}

export function inspectVerificationMessages(messages: any[], options: any): {
  code: string;
  terminalError: MailboxTerminalError | null;
} {
  const {
    beforeIds,
    senderHint,
    codePattern,
    emailHint,
    addressFiltered,
  } = options;
  const knownIds = beforeIds instanceof Set ? beforeIds : new Set(beforeIds || []);
  const senderNeedle = String(senderHint || "").trim().toLowerCase();
  const localPartHint = String(emailHint || "").split("@", 1)[0].toLowerCase();
  const shouldRequireLocalPartHint = Boolean(localPartHint) && !Boolean(addressFiltered);
  const matcher = codePattern ? new RegExp(codePattern) : /\b(\d{6})\b/;
  const notBeforeMs = resolveDynamicTimestamp(options.notBeforeMs);
  const subjectAllowPatterns = normalizePatternList(options.subjectAllowPatterns);
  const subjectIgnorePatterns = normalizePatternList(options.subjectIgnorePatterns);

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const messageId = resolveMessageId(message, index);
    if (!messageId || knownIds.has(messageId)) {
      continue;
    }

    const subject = decodeMimeHeaderValue(
      extractRawHeader(message.raw, "Subject")
      || message.subject
      || "",
    );
    const normalizedSubject = String(subject || "").toLowerCase().trim();
    const replyTo = decodeMimeHeaderValue(
      extractRawHeader(message.raw, "Reply-To")
      || message.replyTo
      || "",
    );
    const from = String(message.sendEmail || message.fromEmail || message.from || message.address || "").trim();
    const to = String(message.toEmail || message.to || "").trim();
    const rawContent = [
      from,
      message.sendName,
      to,
      subject,
      replyTo,
      message.content,
      message.text,
      message.html,
      message.raw,
      message.address,
    ].join(" ");
    const searchable = rawContent.toLowerCase().replace(/\s+/g, " ").trim();
    const messageTimestampMs = resolveMessageTimestampMs(message);

    if (shouldRequireLocalPartHint && !searchable.includes(localPartHint)) {
      continue;
    }

    if (notBeforeMs > 0 && messageTimestampMs > 0 && messageTimestampMs + 1000 < notBeforeMs) {
      continue;
    }

    if (subjectIgnorePatterns.length && matchesAnyPattern(normalizedSubject, subjectIgnorePatterns)) {
      continue;
    }

    const terminalReason = detectTerminalMailReason(searchable);
    if (terminalReason) {
      return {
        code: "",
        terminalError: new MailboxTerminalError(terminalReason, {
          id: messageId,
          subject,
          from,
          to,
        }),
      };
    }

    if (senderNeedle && !searchable.includes(senderNeedle)) {
      continue;
    }

    if (subjectAllowPatterns.length && !matchesAnyPattern(normalizedSubject, subjectAllowPatterns)) {
      continue;
    }

    const code = findVerificationCode(message, matcher);
    if (code) {
      return {
        code,
        terminalError: null,
      };
    }
  }

  return {
    code: "",
    terminalError: null,
  };
}

export function extractCodeFromMessages(messages: any[], options: any): string {
  return inspectVerificationMessages(messages, options).code;
}

export function findVerificationCode(message: any, matcher: RegExp): string {
  const sources = [
    decodeMimeHeaderValue(extractRawHeader(message.raw, "Subject") || message.subject || ""),
    decodeMimeHeaderValue(extractRawHeader(message.raw, "Reply-To") || message.replyTo || ""),
    message.text,
    message.content,
    extractRawBody(message.raw),
    message.html,
  ];

  for (const source of sources) {
    const content = cleanupText(source);
    if (!content) {
      continue;
    }

    const match = content.match(matcher);
    if (match && match[1]) {
      return match[1];
    }
    if (match && match[0]) {
      return match[0];
    }
  }

  return "";
}

export function extractRawHeader(raw: any, headerName: string): string {
  const source = String(raw || "");
  if (!source) {
    return "";
  }

  const normalized = source.replace(/\r\n/g, "\n");
  const pattern = new RegExp(
    `(?:^|\\n)${escapeRegExp(headerName)}:\\s*([\\s\\S]*?)(?=\\n[^ \\t]|$)`,
    "i",
  );
  const match = normalized.match(pattern);
  if (!match || !match[1]) {
    return "";
  }

  return match[1].replace(/\n[ \t]+/g, " ").trim();
}

export function decodeMimeHeaderValue(value: any): string {
  const source = String(value || "");
  if (!source || !source.includes("=?")) {
    return source.trim();
  }

  return source.replace(/=\?([^?]+)\?([bqBQ])\?([^?]+)\?=/g, (_full, charset, encoding, encoded) => {
    try {
      if (String(encoding).toUpperCase() === "B") {
        return Buffer.from(String(encoded), "base64").toString("utf8");
      }

      const text = String(encoded)
        .replace(/_/g, " ")
        .replace(/=([0-9A-Fa-f]{2})/g, (_match, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
      return text;
    } catch {
      return String(encoded);
    }
  }).trim();
}

export function cleanupText(value: any): string {
  return String(value || "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function resolveMessageId(message: any, index: number): string {
  return String(
    message.emailId
    || message.id
    || message.mailId
    || message.messageId
    || `idx-${index}-${message.subject || ""}`,
  ).trim();
}

export function extractRawBody(raw: any): string {
  const source = String(raw || "");
  if (!source) {
    return "";
  }

  const parts = source.split(/\r?\n\r?\n/);
  return parts.length > 1 ? parts.slice(1).join("\n\n") : source;
}

function resolveDynamicTimestamp(value: any): number {
  const raw = typeof value === "function" ? value() : value;
  return normalizeTimestampMs(raw);
}

function resolveMessageTimestampMs(message: any): number {
  const candidates = [
    message?.createdAt,
    message?.created_at,
    message?.receivedAt,
    message?.received_at,
    message?.sentAt,
    message?.sent_at,
    message?.date,
    message?.timestamp,
    extractRawHeader(message?.raw, "Date"),
  ];

  for (const candidate of candidates) {
    const normalized = normalizeTimestampMs(candidate);
    if (normalized > 0) {
      return normalized;
    }
  }

  return 0;
}

function normalizeTimestampMs(value: any): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value <= 0) {
      return 0;
    }
    return value < 1e12 ? value * 1000 : value;
  }

  const text = String(value || "").trim();
  if (!text) {
    return 0;
  }

  if (/^\d+$/.test(text)) {
    const numeric = Number.parseInt(text, 10);
    return normalizeTimestampMs(numeric);
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizePatternList(value: any): Array<string | RegExp> {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item) => typeof item === "string" || item instanceof RegExp);
}

function matchesAnyPattern(input: string, patterns: Array<string | RegExp>): boolean {
  return patterns.some((pattern) => {
    if (pattern instanceof RegExp) {
      return pattern.test(input);
    }
    return input.includes(String(pattern || "").toLowerCase().trim());
  });
}

function escapeRegExp(value: string): string {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function detectTerminalMailReason(searchable: string): string {
  const rules: Array<[string, RegExp]> = [
    ["provider_policy_block", /against the terms of service/],
    ["provider_account_disable_warning", /we will have to disable your account|disable your account/],
    ["provider_multiple_registrations", /tried to register multiple times|several accounts created|multiple accounts created/],
    ["signup_risk_control", /too many (accounts|attempts|requests|registrations|signups)|suspicious activity|temporarily blocked|registration.+blocked/],
    ["signup_abuse_warning", /if you continue registering multiple accounts|abuse/i],
  ];

  for (const [reason, pattern] of rules) {
    if (pattern.test(searchable)) {
      return reason;
    }
  }

  return "";
}

export function normalizeDomain(value: any): string {
  return String(value || "").trim().replace(/^@/, "").replace(/\.+$/, "").toLowerCase();
}

export function generateLocalPart(): string {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const digits = "0123456789";
  let value = letters[Math.floor(Math.random() * letters.length)];

  for (let index = 0; index < 9; index += 1) {
    const alphabet = letters + digits;
    value += alphabet[Math.floor(Math.random() * alphabet.length)];
  }

  return value;
}

export function maskSecret(value: string): string {
  const text = String(value || "");
  if (text.length <= 2) {
    return "*".repeat(text.length);
  }
  return `${"*".repeat(Math.max(text.length - 2, 0))}${text.slice(-2)}`;
}

export async function delay(timeoutMs: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

export async function delayWithStopCheck(
  timeoutMs: number,
  assertNotStopped?: (() => Promise<void>) | null,
): Promise<void> {
  const chunkMs = 250;
  let remaining = Math.max(0, timeoutMs);
  while (remaining > 0) {
    await assertNotStopped?.();
    const next = Math.min(chunkMs, remaining);
    await delay(next);
    remaining -= next;
  }
  await assertNotStopped?.();
}

export async function fetchWithRetry(url: string, options: any, label: string): Promise<Response> {
  const attempts = 4;
  let lastError: any;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(15000),
      });
    } catch (error: any) {
      lastError = error;
      if (attempt === attempts) {
        break;
      }
      await delay(1000 * attempt);
    }
  }

  throw new Error(`${label} fetch failed: ${lastError?.message || "unknown error"}`);
}
