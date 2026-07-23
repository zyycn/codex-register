import request from "@/lib/request";

import type { RunEvent, RunLogEntry, RunRecord } from "./type";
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

export async function listProviderRuns(
  providerId: "openai" | "grok",
  limit = 12,
  signal?: AbortSignal,
): Promise<RunRecord[]> {
  return request<RunRecord[]>({
    method: "get",
    url: `/providers/${providerId}/runs`,
    params: { limit },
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

export async function getRunEvents(runId: string, signal?: AbortSignal): Promise<RunEvent[]> {
  return request<RunEvent[]>({
    method: "get",
    url: `/runs/${runId}/events`,
    signal,
  });
}
