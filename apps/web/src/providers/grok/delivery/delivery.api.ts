import request from "@/lib/request";

import type {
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
