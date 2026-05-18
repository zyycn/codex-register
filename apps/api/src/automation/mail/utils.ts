import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);

type FakerModule = Awaited<ReturnType<typeof importFakerModule>>;
type FakerLike = InstanceType<FakerModule["Faker"]>;

let fakerModulePromise: ReturnType<typeof importFakerModule> | null = null;
const generatedReadableLocalParts = new Set<string>();

export type MailMessage = {
  emailId?: unknown;
  id?: unknown;
  mailId?: unknown;
  messageId?: unknown;
  source?: unknown;
  subject?: unknown;
  sendEmail?: unknown;
  sendName?: unknown;
  fromEmail?: unknown;
  from?: unknown;
  address?: unknown;
  toEmail?: unknown;
  to?: unknown;
  text?: unknown;
  content?: unknown;
  html?: unknown;
  raw?: unknown;
  replyTo?: unknown;
  createdAt?: unknown;
  created_at?: unknown;
  receivedAt?: unknown;
  received_at?: unknown;
  sentAt?: unknown;
  sent_at?: unknown;
  date?: unknown;
  timestamp?: unknown;
};

export type InspectVerificationOptions = {
  beforeIds?: Iterable<unknown>;
  senderHint?: string;
  codePattern?: string;
  emailHint?: string;
  addressFiltered?: boolean;
  notBeforeMs?: number | (() => number);
  subjectAllowPatterns?: Array<string | RegExp>;
  subjectIgnorePatterns?: Array<string | RegExp>;
};

export function normalizeMailList(payload: unknown): MailMessage[] {
  const source = readObject(payload);
  if (!source) {
    return [];
  }

  const data = source.data;
  if (!Array.isArray(data)) {
    return [];
  }

  return data.filter(isMailMessage);
}

export function summarizeMailMessages(messages: MailMessage[], limit = 3): Array<Record<string, unknown>> {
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

export function inspectVerificationMessages(messages: MailMessage[], options: InspectVerificationOptions): {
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
  const knownIds = new Set(Array.from(beforeIds ?? []).map((item) => String(item || "").trim()).filter(Boolean));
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
    const visibleContent = cleanupText(
      message.text
      || message.content
      || extractRawBody(message.raw)
      || message.html
      || "",
    );
    const terminalSearchable = [
      from,
      message.sendName,
      to,
      subject,
      replyTo,
      visibleContent,
      message.address,
    ].join(" ");
    const searchable = buildMailRoutingSearchableText(message, {
      from,
      to,
      subject,
      replyTo,
      visibleContent,
    });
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

    const terminalReason = detectTerminalMailReason(
      terminalSearchable.toLowerCase().replace(/\s+/g, " ").trim(),
    );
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

export function extractCodeFromMessages(messages: MailMessage[], options: InspectVerificationOptions): string {
  return inspectVerificationMessages(messages, options).code;
}

export function findVerificationCode(message: MailMessage, matcher: RegExp): string {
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

export function extractRawHeader(raw: unknown, headerName: string): string {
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

export function decodeMimeHeaderValue(value: unknown): string {
  const source = String(value || "");
  if (!source || !source.includes("=?")) {
    return source.trim();
  }

  const normalizedSource = source.replace(/\?=\s+=\?/g, "?==?");

  return normalizedSource.replace(/=\?([^?]+)\?([bqBQ])\?([^?]+)\?=/g, (_full, charset, encoding, encoded) => {
    try {
      const normalizedCharset = normalizeMimeCharset(charset);
      if (String(encoding).toUpperCase() === "B") {
        return decodeBufferWithCharset(Buffer.from(String(encoded), "base64"), normalizedCharset);
      }

      const bytes = [];
      const text = String(encoded).replace(/_/g, " ");
      for (let index = 0; index < text.length; index += 1) {
        const current = text[index];
        if (current === "=" && /^[0-9A-Fa-f]{2}$/.test(text.slice(index + 1, index + 3))) {
          bytes.push(Number.parseInt(text.slice(index + 1, index + 3), 16));
          index += 2;
          continue;
        }
        bytes.push(current.charCodeAt(0));
      }
      return decodeBufferWithCharset(Buffer.from(bytes), normalizedCharset);
    } catch {
      return String(encoded);
    }
  }).trim();
}

export function cleanupText(value: unknown): string {
  return String(value || "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function resolveMessageId(message: MailMessage, index: number): string {
  return String(
    message.emailId
    || message.id
    || message.mailId
    || message.messageId
    || `idx-${index}-${message.subject || ""}`,
  ).trim();
}

export function extractRawBody(raw: unknown): string {
  const source = String(raw || "");
  if (!source) {
    return "";
  }

  const parts = source.split(/\r?\n\r?\n/);
  return parts.length > 1 ? parts.slice(1).join("\n\n") : source;
}

function resolveDynamicTimestamp(value: InspectVerificationOptions["notBeforeMs"]): number {
  const raw = typeof value === "function" ? value() : value;
  return normalizeTimestampMs(raw);
}

function resolveMessageTimestampMs(message: MailMessage): number {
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

function normalizeTimestampMs(value: unknown): number {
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

  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/.test(text)) {
    const normalized = text.replace(" ", "T");
    const parsedUtc = dayjs.utc(`${normalized}Z`);
    return parsedUtc.isValid() ? parsedUtc.valueOf() : 0;
  }

  const parsed = dayjs(text);
  return parsed.isValid() ? parsed.valueOf() : 0;
}

function normalizePatternList(value: unknown): Array<string | RegExp> {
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

function buildMailRoutingSearchableText(
  message: MailMessage,
  context: {
    from: string;
    to: string;
    subject: string;
    replyTo: string;
    visibleContent: string;
  },
): string {
  return [
    context.from,
    context.to,
    context.subject,
    context.replyTo,
    context.visibleContent,
    message.sendName,
    message.address,
    message.source,
    extractRawHeader(message.raw, "From"),
    extractRawHeader(message.raw, "To"),
    extractRawHeader(message.raw, "Sender"),
    extractRawHeader(message.raw, "Return-Path"),
    extractRawHeader(message.raw, "X-AnonAddy-Original-Sender"),
    extractRawHeader(message.raw, "X-AnonAddy-Original-Envelope-From"),
    extractRawHeader(message.raw, "X-AnonAddy-Original-From-Header"),
    extractRawHeader(message.raw, "X-AnonAddy-Original-To"),
  ]
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeMimeCharset(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, "")
    || "utf-8";
}

function decodeBufferWithCharset(buffer: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return buffer.toString("utf8");
  }
}

export function normalizeDomain(value: unknown): string {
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

export function reserveReadableLocalPart(value: string): boolean {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized || generatedReadableLocalParts.has(normalized)) {
    return false;
  }
  generatedReadableLocalParts.add(normalized);
  return true;
}

export async function generateReadableLocalPart(): Promise<string> {
  try {
    const { Faker, en_US, en, base } = await loadFakerModule();
    const faker = new Faker({ locale: [en_US, en, base] });
    const options = { length: { min: 4, max: 8 }, strategy: "closest" as const };

    for (let attempt = 0; attempt < 100; attempt += 1) {
      const words = [
        normalizeLocalPartWord(faker.word.noun(options)),
        normalizeLocalPartWord(faker.word.noun(options)),
        normalizeLocalPartWord(faker.word.verb(options)),
      ];
      const localPart = words.join("-");
      if (
        words.every(Boolean)
        && new Set(words).size === words.length
        && reserveReadableLocalPart(localPart)
      ) {
        return localPart;
      }
    }
  } catch {
    return generateUniqueFallbackLocalPart();
  }

  return generateUniqueFallbackLocalPart();
}

async function loadFakerModule(): Promise<FakerModule> {
  fakerModulePromise ??= importFakerModule();
  return fakerModulePromise;
}

async function importFakerModule() {
  return import("@faker-js/faker");
}

function normalizeLocalPartWord(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .slice(0, 12);
}

function generateUniqueFallbackLocalPart(): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const localPart = generateLocalPart();
    if (reserveReadableLocalPart(localPart)) {
      return localPart;
    }
  }
  return `${generateLocalPart()}${Date.now().toString(36).slice(-4)}`;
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

export async function fetchWithRetry(url: string, options: RequestInit, label: string): Promise<Response> {
  const attempts = 4;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      lastError = error;
      if (attempt === attempts) {
        break;
      }
      await delay(1000 * attempt);
    }
  }

  throw new Error(`${label} fetch failed: ${formatError(lastError) || "unknown error"}`);
}

function isMailMessage(value: unknown): value is MailMessage {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function readObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error || "");
}
