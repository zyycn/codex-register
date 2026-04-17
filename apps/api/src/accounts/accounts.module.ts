import { Module } from "@nestjs/common";

import { Sub2ApiModule } from "../integrations/sub2api/sub2api.module";
import { SettingsModule } from "../settings/settings.module";
import { AccountsController } from "./accounts.controller";
import { AccountsService } from "./accounts.service";

@Module({
  imports: [Sub2ApiModule, SettingsModule],
  controllers: [AccountsController],
  providers: [AccountsService],
  exports: [AccountsService],
})
export class AccountsModule {}
