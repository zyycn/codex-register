import { Module } from "@nestjs/common";

import { AutomationService } from "./automation.service";
import { BrowserService } from "./browser.service";
import { MailProviderService } from "./mail-provider.service";
import { IdentityService } from "./identity.service";
import { ResourcesModule } from "../resources/resources.module";

@Module({
  imports: [ResourcesModule],
  providers: [
    AutomationService,
    BrowserService,
    MailProviderService,
    IdentityService,
  ],
  exports: [AutomationService],
})
export class AutomationModule {}
