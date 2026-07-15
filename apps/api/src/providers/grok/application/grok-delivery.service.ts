import { Inject, Injectable } from "@nestjs/common";

import {
  GROK_CREDENTIAL_DELIVERY_PORT,
  type GrokAccountSelection,
  type GrokCredentialDeliveryPort,
  type GrokDeliveryUploadResult,
} from "./ports/grok-credential-delivery.port";

@Injectable()
export class GrokDeliveryService {
  constructor(
    @Inject(GROK_CREDENTIAL_DELIVERY_PORT)
    private readonly delivery: GrokCredentialDeliveryPort,
  ) {}

  exportSub2Api(selection: GrokAccountSelection) {
    return this.delivery.exportSub2Api(selection);
  }

  uploadSub2Api(selection: GrokAccountSelection): Promise<GrokDeliveryUploadResult> {
    return this.delivery.uploadSub2Api(selection);
  }
}
