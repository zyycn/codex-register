import request from "@/lib/request";

import type { AccountExportPayload, AccountRecord } from "./type";
import type { PaginatedResult, PaginationParams } from "@/types/pagination";

export async function listAccounts(params: PaginationParams): Promise<PaginatedResult<AccountRecord>> {
  return request<PaginatedResult<AccountRecord>>({
    method: "get",
    url: "/accounts",
    params: {
      page: params.page,
      pageSize: params.pageSize,
      search: params.search,
    },
  });
}

export async function uploadAccountSub2Api(id: string): Promise<void> {
  await request<void>({
    method: "post",
    url: `/accounts/${id}/upload-sub2api`,
    data: {},
  });
}

export async function importAccountCpr(id: string): Promise<void> {
  await request<void>({
    method: "post",
    url: `/accounts/${id}/import-cpr`,
    data: {},
  });
}

export async function exportSub2ApiAccounts(accountIds: string[]): Promise<AccountExportPayload> {
  return request<AccountExportPayload>({
    method: "post",
    url: "/accounts/export-sub2api",
    data: { accountIds },
  });
}
