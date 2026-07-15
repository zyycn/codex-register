import { Module } from "@nestjs/common";

import { Sub2ApiModule } from "../../integrations/sub2api/sub2api.module";
import { RuntimeSettingsModule } from "../../registration/configuration/runtime-settings.module";
import { RegistrationResourcesModule } from "../../registration/resources/registration-resources.module";
import { ResourcesController } from "./resources.controller";

@Module({
  imports: [RegistrationResourcesModule, RuntimeSettingsModule, Sub2ApiModule],
  controllers: [ResourcesController],
})
export class ResourcesAdministrationModule {}
