import { Module } from "@nestjs/common";

import { NodeProxyService } from "../integrations/node-proxy/node-proxy.service";
import { Sub2ApiModule } from "../integrations/sub2api/sub2api.module";
import { SettingsController } from "./settings.controller";
import { SettingsService } from "./settings.service";

@Module({
  imports: [Sub2ApiModule],
  controllers: [SettingsController],
  providers: [NodeProxyService, SettingsService],
  exports: [NodeProxyService, SettingsService],
})
export class SettingsModule {}
