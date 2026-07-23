import request from "@/lib/request";

import type {
  MailboxEntryRecord,
  MailboxImportInput,
  PrivacyPortalMailboxGenerateInput,
  PrivacyPortalMailboxGenerateResult,
} from "./type";
import type { PaginatedResult, PaginationParams } from "@/types/pagination";

export async function listMailboxEntries(params: PaginationParams = {}, providerId?: string): Promise<PaginatedResult<MailboxEntryRecord>> {
  return request<PaginatedResult<MailboxEntryRecord>>({
    method: "get",
    url: resourcesPath(providerId, "mailboxes"),
    params: {
      page: params.page,
      pageSize: params.pageSize,
      search: params.search,
    },
  });
}

export async function createMailboxEntry(email: string, note?: string, providerId?: string): Promise<void> {
  await request<void>({
    method: "post",
    url: resourcesPath(providerId, "mailboxes"),
    data: { email, note },
  });
}

export async function importMailboxEntries(items: MailboxImportInput[], providerId?: string): Promise<{ items?: MailboxEntryRecord[] }> {
  return request<{ items?: MailboxEntryRecord[] }>({
    method: "post",
    url: resourcesPath(providerId, "mailboxes/import"),
    data: { items },
  });
}

export async function generatePrivacyPortalMailboxEntries(
  input: PrivacyPortalMailboxGenerateInput,
  providerId?: string,
): Promise<PrivacyPortalMailboxGenerateResult> {
  return request<PrivacyPortalMailboxGenerateResult>({
    method: "post",
    url: resourcesPath(providerId, "mailboxes/privacy-portal/generate"),
    data: input,
  });
}

export async function updateMailboxEntryStatus(id: string, status: MailboxEntryRecord["status"], providerId?: string): Promise<void> {
  await request<void>({
    method: "patch",
    url: `${resourcesPath(providerId, "mailboxes")}/${id}`,
    data: { status },
  });
}

export async function deleteMailboxEntry(id: string, providerId?: string): Promise<void> {
  await request<void>({
    method: "delete",
    url: `${resourcesPath(providerId, "mailboxes")}/${id}`,
  });
}

export async function listOAuthMailboxEntries(params: PaginationParams = {}, providerId?: string): Promise<PaginatedResult<MailboxEntryRecord>> {
  return request<PaginatedResult<MailboxEntryRecord>>({
    method: "get",
    url: resourcesPath(providerId, "oauth-mailboxes"),
    params: {
      page: params.page,
      pageSize: params.pageSize,
      search: params.search,
    },
  });
}

export async function createOAuthMailboxEntry(email: string, note?: string, providerId?: string): Promise<void> {
  await request<void>({
    method: "post",
    url: resourcesPath(providerId, "oauth-mailboxes"),
    data: { email, note },
  });
}

export async function importOAuthMailboxEntries(items: MailboxImportInput[], providerId?: string): Promise<{ items?: MailboxEntryRecord[] }> {
  return request<{ items?: MailboxEntryRecord[] }>({
    method: "post",
    url: resourcesPath(providerId, "oauth-mailboxes/import"),
    data: { items },
  });
}

export async function updateOAuthMailboxEntryStatus(id: string, status: MailboxEntryRecord["status"], providerId?: string): Promise<void> {
  await request<void>({
    method: "patch",
    url: `${resourcesPath(providerId, "oauth-mailboxes")}/${id}`,
    data: { status },
  });
}

export async function deleteOAuthMailboxEntry(id: string, providerId?: string): Promise<void> {
  await request<void>({
    method: "delete",
    url: `${resourcesPath(providerId, "oauth-mailboxes")}/${id}`,
  });
}

function resourcesPath(providerId: string | undefined, suffix: string): string {
  const scope = String(providerId || "").trim().toLowerCase();
  return scope === "openai" || scope === "grok"
    ? `/providers/${scope}/resources/${suffix}`
    : `/resources/${suffix}`;
}
