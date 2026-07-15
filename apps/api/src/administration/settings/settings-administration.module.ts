import { Module } from "@nestjs/common";

import { Sub2ApiModule } from "../../integrations/sub2api/sub2api.module";
import { RuntimeSettingsModule } from "../../registration/configuration/runtime-settings.module";
import { SettingsController } from "./settings.controller";

@Module({
  imports: [RuntimeSettingsModule, Sub2ApiModule],
  controllers: [SettingsController],
})
export class SettingsAdministrationModule {}
