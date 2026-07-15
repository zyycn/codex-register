import { Module } from "@nestjs/common";

import { AutomationService } from "./automation.service";
import { AutomationRunPipeline } from "./run/run-pipeline";
import { MailProviderService } from "./mail-provider.service";
import { SmsProviderService } from "./sms-provider.service";
import { IdentityService } from "./identity.service";
import { RegistrationResourcesModule } from "../resources/registration-resources.module";

@Module({
  imports: [RegistrationResourcesModule],
  providers: [
    AutomationService,
    AutomationRunPipeline,
    MailProviderService,
    SmsProviderService,
    IdentityService,
  ],
  exports: [AutomationService, SmsProviderService],
})
export class AutomationModule {}
