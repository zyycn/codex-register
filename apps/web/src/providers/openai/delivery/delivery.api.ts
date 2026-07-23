import request from "@/lib/request";
import type { PaginationParams } from "@/types/pagination";

import type {
  OpenAiDeliveryDetail,
  OpenAiDeliveryListPage,
} from "./delivery.types";

export async function listOpenAiDeliveries(
  params: PaginationParams = {},
  signal?: AbortSignal,
): Promise<OpenAiDeliveryListPage> {
  return request<OpenAiDeliveryListPage>({
    method: "get",
    url: "/providers/openai/deliveries",
    params,
    signal,
  });
}

export async function getOpenAiDelivery(runId: string, signal?: AbortSignal): Promise<OpenAiDeliveryDetail> {
  return request<OpenAiDeliveryDetail>({
    method: "get",
    url: `/providers/openai/deliveries/${encodeURIComponent(runId)}`,
    signal,
  });
}
