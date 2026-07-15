import { Module } from "@nestjs/common";

import { AdministrationAccessModule } from "./access/administration-access.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { ResourcesAdministrationModule } from "./resources/resources-administration.module";
import { SettingsAdministrationModule } from "./settings/settings-administration.module";
import { SystemAdministrationModule } from "./system/system.module";

@Module({
  imports: [
    AdministrationAccessModule,
    DashboardModule,
    ResourcesAdministrationModule,
    SettingsAdministrationModule,
    SystemAdministrationModule,
  ],
})
export class AdministrationModule {}
