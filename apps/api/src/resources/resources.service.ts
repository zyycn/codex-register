import { BadGatewayException, BadRequestException, Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { fetch as undiciFetch } from "undici";

import type { MailConfig } from "../automation/automation.types";
import { addMsToIso, nowIso, toIso } from "../common/datetime";
import { DrizzleService } from "../database/drizzle.service";
import { mailboxPoolEntries } from "../database/schema";

export type MailboxPoolEntry = typeof mailboxPoolEntries.$inferSelect;
export type PrivacyPortalGeneratedMailbox = {
  email: string;
};

type MailboxPoolEntryInput = {
  email: string;
  note?: string;
};

type PrivacyPortalGenerateInput = {
  authorization: string;
  refreshToken?: string;
  count: number;
};

type MailboxPoolEntryPatch = {
  email?: string;
  status?: string;
  note?: string;
  cooldownUntil?: string | null;
};

export type MailboxPoolEntryListPage = {
  items: MailboxPoolEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

const PRIVACY_PORTAL_NEW_ADDRESS_URL = "https://api.privacyportal.org/email-relay/addresses/new";
const PRIVACY_PORTAL_MAX_GENERATE_COUNT = 200;

@Injectable()
export class ResourcesService {
  constructor(private readonly drizzle: DrizzleService) {}

  async listMailboxPoolEntries(options?: {
    page?: number;
    pageSize?: number;
    search?: string;
  }): Promise<MailboxPoolEntryListPage> {
    const pageSize = clampPageSize(options?.pageSize);
    const page = Math.max(1, Math.round(Number(options?.page || 1)));
    const search = String(options?.search || "").trim().toLowerCase();
    const searchClause = search
      ? or(
          sql`lower(${mailboxPoolEntries.email}) like ${`%${search}%`}`,
          sql`lower(coalesce(${mailboxPoolEntries.note}, '')) like ${`%${search}%`}`,
        )
      : undefined;
    const totalResult = searchClause
      ? await this.drizzle.db
          .select({ count: sql<number>`count(*)` })
          .from(mailboxPoolEntries)
          .where(searchClause)
      : await this.drizzle.db
          .select({ count: sql<number>`count(*)` })
          .from(mailboxPoolEntries);
    const total = Number(totalResult[0]?.count || 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const currentPage = Math.min(page, totalPages);
    const offset = (currentPage - 1) * pageSize;
    const items = searchClause
      ? await this.drizzle.db
        .select()
        .from(mailboxPoolEntries)
        .where(searchClause)
        .orderBy(desc(mailboxPoolEntries.createdAt), desc(mailboxPoolEntries.updatedAt), asc(mailboxPoolEntries.email))
        .limit(pageSize)
        .offset(offset)
      : await this.drizzle.db
        .select()
        .from(mailboxPoolEntries)
        .orderBy(desc(mailboxPoolEntries.createdAt), desc(mailboxPoolEntries.updatedAt), asc(mailboxPoolEntries.email))
        .limit(pageSize)
        .offset(offset);

    return {
      items,
      total,
      page: currentPage,
      pageSize,
      totalPages,
    };
  }

  async createMailboxPoolEntry(input: MailboxPoolEntryInput): Promise<MailboxPoolEntry> {
    const now = nowIso();
    const email = normalizeEmail(input.email);
    const existing = await this.findMailboxPoolEntryByEmail(email);
    if (existing) {
      return existing;
    }
    try {
      await this.drizzle.db.insert(mailboxPoolEntries).values({
        id: randomUUID(),
        email,
        status: "active",
        note: normalizeOptionalText(input.note),
        cooldownUntil: null,
        lastUsedAt: null,
        createdAt: now,
        updatedAt: now,
      });
    } catch (error) {
      if (!isUniqueEmailConstraint(error)) {
        throw error;
      }
    }
    const entry = await this.findMailboxPoolEntryByEmail(email);
    if (!entry) {
      throw new Error("邮箱资源创建后未找到");
    }
    return entry;
  }

  async createMailboxPoolEntries(inputs: MailboxPoolEntryInput[]): Promise<MailboxPoolEntry[]> {
    const results = [];
    for (const input of inputs) {
      const email = String(input?.email || "").trim();
      if (!email) {
        continue;
      }
      results.push(await this.createMailboxPoolEntry({
        email,
        note: input?.note,
      }));
    }
    return results;
  }

  async generatePrivacyPortalMailboxes(input: PrivacyPortalGenerateInput): Promise<PrivacyPortalGeneratedMailbox[]> {
    let accessToken = normalizePrivacyPortalAuthorization(input.authorization);
    let refreshToken = normalizeOptionalText(input.refreshToken ?? "") ?? "";
    const count = normalizePrivacyPortalGenerateCount(input.count);
    const items: PrivacyPortalGeneratedMailbox[] = [];
    const seen = new Set<string>();
    let attempts = 0;

    while (items.length < count && attempts < count * 3) {
      attempts += 1;
      const response = await requestPrivacyPortalMailbox({
        accessToken,
        refreshToken,
      });
      accessToken = normalizePrivacyPortalAuthorization(response.accessToken || accessToken);
      refreshToken = normalizeOptionalText(response.refreshToken || refreshToken) ?? "";
      const email = normalizeEmail(response.email);
      if (seen.has(email)) {
        continue;
      }
      seen.add(email);
      items.push({ email });
    }

    if (items.length < count) {
      throw new BadGatewayException("Privacy Portal 返回重复邮箱过多，未能生成指定数量");
    }

    return items;
  }

  async updateMailboxPoolEntry(id: string, patch: MailboxPoolEntryPatch): Promise<MailboxPoolEntry | null> {
    const now = nowIso();
    await this.drizzle.db
      .update(mailboxPoolEntries)
      .set({
        ...(patch.email !== undefined ? { email: normalizeEmail(patch.email) } : {}),
        ...(patch.status !== undefined ? { status: normalizeStatus(patch.status) } : {}),
        ...(patch.note !== undefined ? { note: normalizeOptionalText(patch.note) } : {}),
        ...(patch.cooldownUntil !== undefined ? { cooldownUntil: normalizeOptionalText(patch.cooldownUntil ?? "") } : {}),
        updatedAt: now,
      })
      .where(eq(mailboxPoolEntries.id, id));

    const [row] = await this.drizzle.db.select().from(mailboxPoolEntries).where(eq(mailboxPoolEntries.id, id)).limit(1);
    return row ?? null;
  }

  async markMailboxPoolEntryUsedByEmail(emailInput: string): Promise<MailboxPoolEntry | null> {
    const email = normalizeEmail(emailInput);
    const now = nowIso();
    await this.drizzle.db
      .update(mailboxPoolEntries)
      .set({
        status: "used",
        cooldownUntil: null,
        lastUsedAt: now,
        updatedAt: now,
      })
      .where(eq(mailboxPoolEntries.email, email));

    return this.findMailboxPoolEntryByEmail(email);
  }

  async markMailboxPoolEntryCooldownByEmail(
    emailInput: string,
    options?: { cooldownMs?: number; reason?: string },
  ): Promise<MailboxPoolEntry | null> {
    const email = normalizeEmail(emailInput);
    const now = Date.now();
    const cooldownMs = Math.max(Number(options?.cooldownMs || 30 * 60 * 1000), 1000);
    const cooldownUntil = addMsToIso(cooldownMs, now);
    const reason = String(options?.reason || "").trim();
    const nextNote = reason ? `cooldown:${reason}` : "cooldown";
    await this.drizzle.db
      .update(mailboxPoolEntries)
      .set({
        note: nextNote,
        cooldownUntil,
        updatedAt: toIso(now),
      })
      .where(eq(mailboxPoolEntries.email, email));

    return this.findMailboxPoolEntryByEmail(email);
  }

  async markMailboxPoolEntryDisabledByEmail(
    emailInput: string,
    options?: { reason?: string },
  ): Promise<MailboxPoolEntry | null> {
    const email = normalizeEmail(emailInput);
    const now = nowIso();
    const reason = String(options?.reason || "").trim();
    const nextNote = reason ? `disabled:${reason}` : "disabled";
    await this.drizzle.db
      .update(mailboxPoolEntries)
      .set({
        status: "disabled",
        note: nextNote,
        cooldownUntil: null,
        updatedAt: now,
      })
      .where(eq(mailboxPoolEntries.email, email));

    return this.findMailboxPoolEntryByEmail(email);
  }

  async deleteMailboxPoolEntry(id: string): Promise<boolean> {
    const [existing] = await this.drizzle.db
      .select({ id: mailboxPoolEntries.id })
      .from(mailboxPoolEntries)
      .where(eq(mailboxPoolEntries.id, id))
      .limit(1);
    if (!existing) {
      return false;
    }
    await this.drizzle.db.delete(mailboxPoolEntries).where(eq(mailboxPoolEntries.id, id));
    return true;
  }

  async applyMailInventory(baseMail: MailConfig): Promise<MailConfig> {
    const now = nowIso();
    const mailboxes = await this.drizzle.db
      .select()
      .from(mailboxPoolEntries)
      .where(and(
        eq(mailboxPoolEntries.status, "active"),
        or(
          isNull(mailboxPoolEntries.cooldownUntil),
          lte(mailboxPoolEntries.cooldownUntil, now),
        ),
      ))
      .orderBy(asc(mailboxPoolEntries.createdAt), asc(mailboxPoolEntries.email));

    return {
      ...baseMail,
      mailPoolEmail: mailboxes.map((item) => String(item.email || "").trim()).filter(Boolean).join("\n"),
    };
  }

  private async findMailboxPoolEntryByEmail(email: string): Promise<MailboxPoolEntry | null> {
    const rows = await this.drizzle.db.select().from(mailboxPoolEntries).where(eq(mailboxPoolEntries.email, email)).limit(1);
    return rows[0] ?? null;
  }
}

function normalizeEmail(value: string): string {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) {
    throw new Error("邮箱不能为空");
  }
  return normalized;
}

function normalizeOptionalText(value?: string): string | null {
  const normalized = String(value || "").trim();
  return normalized || null;
}

function normalizeStatus(value: string): string {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "disabled") {
    return "disabled";
  }
  if (normalized === "used") {
    return "used";
  }
  return "active";
}

function normalizePrivacyPortalAuthorization(value: string): string {
  const normalized = String(value || "").trim().replace(/^Bearer\s+/i, "").trim();
  if (!normalized) {
    throw new BadRequestException("Privacy Portal authorization 不能为空");
  }
  return normalized;
}

function normalizePrivacyPortalGenerateCount(value: unknown): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new BadRequestException("生成数量必须大于 0");
  }
  if (parsed > PRIVACY_PORTAL_MAX_GENERATE_COUNT) {
    throw new BadRequestException(`生成数量不能超过 ${PRIVACY_PORTAL_MAX_GENERATE_COUNT}`);
  }
  return parsed;
}

async function requestPrivacyPortalMailbox(input: {
  accessToken: string;
  refreshToken?: string;
}): Promise<{ email: string; accessToken?: string; refreshToken?: string }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Bearer ${input.accessToken}`,
    Origin: "https://app.privacyportal.org",
    Referer: "https://app.privacyportal.org/",
  };
  const refreshToken = String(input.refreshToken || "").trim();
  if (refreshToken) {
    headers["X-PP-RT"] = refreshToken;
  }

  const response = await undiciFetch(PRIVACY_PORTAL_NEW_ADDRESS_URL, {
    method: "GET",
    headers,
  });
  const payload = await readPrivacyPortalPayload(response);
  if (response.status === 401) {
    throw new BadRequestException("Privacy Portal authorization 无效或已过期，请填写最新 Authorization 和 X-PP-RT");
  }
  if (!response.ok) {
    throw new BadGatewayException(`Privacy Portal 生成邮箱失败: ${formatPrivacyPortalPayload(payload)}`);
  }
  if (!isRecord(payload) || typeof payload.address !== "string" || !payload.address.trim()) {
    throw new BadGatewayException(`Privacy Portal 返回缺少 address: ${formatPrivacyPortalPayload(payload)}`);
  }

  return {
    email: payload.address,
    accessToken: response.headers.get("x-pp-at") ?? undefined,
    refreshToken: response.headers.get("x-pp-rt") ?? undefined,
  };
}

async function readPrivacyPortalPayload(response: { text(): Promise<string> }): Promise<unknown> {
  const text = (await response.text()).trim();
  if (!text) {
    return "";
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function formatPrivacyPortalPayload(payload: unknown): string {
  if (typeof payload === "string") {
    return payload;
  }
  if (isRecord(payload)) {
    const message = String(payload.message ?? payload.error ?? "").trim();
    if (message) {
      return message;
    }
  }
  try {
    return JSON.stringify(payload);
  } catch {
    return String(payload);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isUniqueEmailConstraint(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || "");
  return message.includes("UNIQUE constraint failed: mailbox_pool_entries.email");
}

function clampPageSize(value: unknown): number {
  const parsed = Math.round(Number(value || 20));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 20;
  }
  return Math.min(parsed, 200);
}
