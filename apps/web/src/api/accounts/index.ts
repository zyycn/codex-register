import request from "@/lib/request";

import type { AccountRecord } from "./type";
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
