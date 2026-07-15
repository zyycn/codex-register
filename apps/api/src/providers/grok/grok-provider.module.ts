import { Module } from "@nestjs/common";

import { Sub2ApiModule } from "../../integrations/sub2api/sub2api.module";
import { RuntimeSettingsModule } from "../../registration/configuration/runtime-settings.module";
import { GrokAccountPoolService } from "./application/grok-account-pool.service";
import { GrokDeliveryService } from "./application/grok-delivery.service";
import { GROK_CREDENTIAL_DELIVERY_PORT } from "./application/ports/grok-credential-delivery.port";
import { GrokReadinessService } from "./application/grok-readiness.service";
import { GROK_READINESS_PORT } from "./application/ports/grok-readiness.port";
import { GrokProviderPlugin } from "./grok-provider.plugin";
import { GrokAccountRepository } from "./infrastructure/persistence/grok-account.repository";
import { GrokAccountsController } from "./presentation/http/grok-accounts.controller";
import { GrokAccountImportsController } from "./presentation/http/grok-account-imports.controller";
import { GrokSub2ApiDeliveryAdapter } from "./infrastructure/delivery/grok-sub2api-delivery.adapter";
import { GrokDeliveryController } from "./presentation/http/grok-delivery.controller";
import { GrokReadinessAdapter } from "./infrastructure/readiness/grok-readiness.adapter";
import { GrokReadinessController } from "./presentation/http/grok-readiness.controller";
import { GrokApiAccessProbeService } from "./infrastructure/access/grok-api-access-probe.service";

@Module({
  imports: [RuntimeSettingsModule, Sub2ApiModule],
  controllers: [
    GrokAccountsController,
    GrokAccountImportsController,
    GrokDeliveryController,
    GrokReadinessController,
  ],
  providers: [
    GrokAccountPoolService,
    GrokDeliveryService,
    GrokReadinessService,
    GrokApiAccessProbeService,
    GrokAccountRepository,
    GrokSub2ApiDeliveryAdapter,
    GrokReadinessAdapter,
    {
      provide: GROK_CREDENTIAL_DELIVERY_PORT,
      useExisting: GrokSub2ApiDeliveryAdapter,
    },
    {
      provide: GROK_READINESS_PORT,
      useExisting: GrokReadinessAdapter,
    },
    GrokProviderPlugin,
  ],
  exports: [GrokAccountPoolService],
})
export class GrokProviderModule {}
