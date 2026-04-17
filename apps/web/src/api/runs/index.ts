import request from "@/lib/request";

import type { RunLogEntry, RunRecord } from "./type";
import type { PaginatedResult, PaginationParams } from "@/types/pagination";

export async function listRuns(
  params: PaginationParams = {},
  signal?: AbortSignal,
): Promise<PaginatedResult<RunRecord>> {
  return request<PaginatedResult<RunRecord>>({
    method: "get",
    url: "/runs",
    params: {
      page: params.page,
      pageSize: params.pageSize,
      search: params.search,
    },
    signal,
  });
}

export async function getRunLogs(runId: string, signal?: AbortSignal): Promise<RunLogEntry[]> {
  return request<RunLogEntry[]>({
    method: "get",
    url: `/runs/${runId}/logs`,
    signal,
  });
}
