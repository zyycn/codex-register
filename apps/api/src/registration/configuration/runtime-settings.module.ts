import { Module } from "@nestjs/common";

import { NodeProxyService } from "../../integrations/node-proxy/node-proxy.service";
import { RuntimeSettingsService } from "./runtime-settings.service";

@Module({
  providers: [NodeProxyService, RuntimeSettingsService],
  exports: [NodeProxyService, RuntimeSettingsService],
})
export class RuntimeSettingsModule {}
