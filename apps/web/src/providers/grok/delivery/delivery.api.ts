import request from "@/lib/request";

import type {
  GrokCprPayload,
  GrokDeliveryUploadResult,
  GrokSub2ApiPayload,
} from "../shared/grok.types";

export async function exportGrokSub2Api(accountIds?: string[]): Promise<GrokSub2ApiPayload> {
  return request<GrokSub2ApiPayload>({
    method: "post",
    url: "/providers/grok/deliveries/sub2api/export",
    data: accountIds?.length ? { accountIds } : {},
  });
}

export async function uploadGrokSub2Api(accountIds?: string[]): Promise<GrokDeliveryUploadResult> {
  return request<GrokDeliveryUploadResult>({
    method: "post",
    url: "/providers/grok/deliveries/sub2api/upload",
    data: accountIds?.length ? { accountIds } : {},
  });
}

export async function uploadGrokCpr(accountIds?: string[]): Promise<GrokDeliveryUploadResult> {
  return request<GrokDeliveryUploadResult>({
    method: "post",
    url: "/providers/grok/deliveries/cpr/upload",
    data: accountIds?.length ? { accountIds } : {},
  });
}

export async function exportGrokCpr(accountIds?: string[]): Promise<GrokCprPayload> {
  return request<GrokCprPayload>({
    method: "post",
    url: "/providers/grok/deliveries/cpr/export",
    data: accountIds?.length ? { accountIds } : {},
  });
}
