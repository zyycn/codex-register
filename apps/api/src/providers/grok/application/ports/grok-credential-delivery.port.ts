import type { GrokSub2ApiDataPayload } from "../../infrastructure/delivery/grok-sub2api.mapper";

export const GROK_CREDENTIAL_DELIVERY_PORT = Symbol("GROK_CREDENTIAL_DELIVERY_PORT");

export type GrokAccountSelection = {
  accountIds?: string[];
};

export type GrokDeliveryUploadResult = {
  ok: boolean;
  count: number;
  message: string;
};

export interface GrokCredentialDeliveryPort {
  exportSub2Api(selection: GrokAccountSelection): Promise<GrokSub2ApiDataPayload>;
  exportCpr(selection: GrokAccountSelection): Promise<Record<string, unknown>>;
  uploadSub2Api(selection: GrokAccountSelection): Promise<GrokDeliveryUploadResult>;
  uploadCpr(selection: GrokAccountSelection): Promise<GrokDeliveryUploadResult>;
}
