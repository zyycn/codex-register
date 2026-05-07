import { Module } from "@nestjs/common";

import { NodeProxyService } from "../integrations/node-proxy/node-proxy.service";
import { SettingsController } from "./settings.controller";
import { SettingsService } from "./settings.service";

@Module({
  controllers: [SettingsController],
  providers: [NodeProxyService, SettingsService],
  exports: [NodeProxyService, SettingsService],
})
export class SettingsModule {}
