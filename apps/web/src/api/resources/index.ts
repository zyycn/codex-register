import request from "@/lib/request";

import type {
  MailboxEntryRecord,
  MailboxImportInput,
  PrivacyPortalMailboxGenerateInput,
  PrivacyPortalMailboxGenerateResult,
  Sub2ApiErrorMailboxRecord,
} from "./type";
import type { PaginatedResult, PaginationParams } from "@/types/pagination";

export async function listMailboxEntries(params: PaginationParams = {}): Promise<PaginatedResult<MailboxEntryRecord>> {
  return request<PaginatedResult<MailboxEntryRecord>>({
    method: "get",
    url: "/resources/mailboxes",
    params: {
      page: params.page,
      pageSize: params.pageSize,
      search: params.search,
    },
  });
}

export async function createMailboxEntry(email: string, note?: string): Promise<void> {
  await request<void>({
    method: "post",
    url: "/resources/mailboxes",
    data: { email, note },
  });
}

export async function importMailboxEntries(items: MailboxImportInput[]): Promise<{ items?: MailboxEntryRecord[] }> {
  return request<{ items?: MailboxEntryRecord[] }>({
    method: "post",
    url: "/resources/mailboxes/import",
    data: { items },
  });
}

export async function generatePrivacyPortalMailboxEntries(
  input: PrivacyPortalMailboxGenerateInput,
): Promise<PrivacyPortalMailboxGenerateResult> {
  return request<PrivacyPortalMailboxGenerateResult>({
    method: "post",
    url: "/resources/mailboxes/privacy-portal/generate",
    data: input,
  });
}

export async function updateMailboxEntryStatus(id: string, status: MailboxEntryRecord["status"]): Promise<void> {
  await request<void>({
    method: "patch",
    url: `/resources/mailboxes/${id}`,
    data: { status },
  });
}

export async function deleteMailboxEntry(id: string): Promise<void> {
  await request<void>({
    method: "delete",
    url: `/resources/mailboxes/${id}`,
  });
}

export async function listOAuthMailboxEntries(params: PaginationParams = {}): Promise<PaginatedResult<MailboxEntryRecord>> {
  return request<PaginatedResult<MailboxEntryRecord>>({
    method: "get",
    url: "/resources/oauth-mailboxes",
    params: {
      page: params.page,
      pageSize: params.pageSize,
      search: params.search,
    },
  });
}

export async function listSub2ApiErrorMailboxEntries(params: PaginationParams = {}): Promise<PaginatedResult<Sub2ApiErrorMailboxRecord>> {
  return request<PaginatedResult<Sub2ApiErrorMailboxRecord>>({
    method: "get",
    url: "/resources/sub2api-error-mailboxes",
    params: {
      page: params.page,
      pageSize: params.pageSize,
    },
  });
}

export async function disableSub2ApiErrorMailboxEntry(item: Pick<Sub2ApiErrorMailboxRecord, "id" | "email" | "errorMessage">): Promise<void> {
  await request<void>({
    method: "post",
    url: `/resources/sub2api-error-mailboxes/${item.id}/disabled`,
    data: {
      email: item.email,
      reason: item.errorMessage || "manual disabled",
    },
  });
}

export async function enableSub2ApiErrorMailboxEntry(id: number): Promise<void> {
  await request<void>({
    method: "delete",
    url: `/resources/sub2api-error-mailboxes/${id}/disabled`,
  });
}

export async function createOAuthMailboxEntry(email: string, note?: string): Promise<void> {
  await request<void>({
    method: "post",
    url: "/resources/oauth-mailboxes",
    data: { email, note },
  });
}

export async function importOAuthMailboxEntries(items: MailboxImportInput[]): Promise<{ items?: MailboxEntryRecord[] }> {
  return request<{ items?: MailboxEntryRecord[] }>({
    method: "post",
    url: "/resources/oauth-mailboxes/import",
    data: { items },
  });
}

export async function updateOAuthMailboxEntryStatus(id: string, status: MailboxEntryRecord["status"]): Promise<void> {
  await request<void>({
    method: "patch",
    url: `/resources/oauth-mailboxes/${id}`,
    data: { status },
  });
}

export async function deleteOAuthMailboxEntry(id: string): Promise<void> {
  await request<void>({
    method: "delete",
    url: `/resources/oauth-mailboxes/${id}`,
  });
}

export async function createSub2ApiRecoveryJob(accountId: number): Promise<void> {
  await request<void>({
    method: "post",
    url: "/jobs",
    data: {
      oauthOnly: true,
      mailboxSource: "sub2api-error",
      sub2apiAccountId: accountId,
    },
  });
}
