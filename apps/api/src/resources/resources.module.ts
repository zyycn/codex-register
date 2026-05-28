import { Module } from "@nestjs/common";

import { ResourcesController } from "./resources.controller";
import { ResourcesService } from "./resources.service";
import { Sub2ApiModule } from "../integrations/sub2api/sub2api.module";
import { SettingsModule } from "../settings/settings.module";

@Module({
  imports: [Sub2ApiModule, SettingsModule],
  controllers: [ResourcesController],
  providers: [ResourcesService],
  exports: [ResourcesService],
})
export class ResourcesModule {}
