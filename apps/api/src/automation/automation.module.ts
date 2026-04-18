import { Module } from "@nestjs/common";

import { AutomationService } from "./automation.service";
import { MailProviderService } from "./mail-provider.service";
import { IdentityService } from "./identity.service";
import { ResourcesModule } from "../resources/resources.module";

@Module({
  imports: [ResourcesModule],
  providers: [
    AutomationService,
    MailProviderService,
    IdentityService,
  ],
  exports: [AutomationService],
})
export class AutomationModule {}
