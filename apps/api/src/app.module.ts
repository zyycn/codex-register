import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";

import { HealthModule } from "./health/health.module";
import { AuthModule } from "./auth/auth.module";
import { UiModule } from "./ui/ui.module";
import { AutomationModule } from "./automation/automation.module";
import { AccountsModule } from "./accounts/accounts.module";
import { JobsModule } from "./jobs/jobs.module";
import { RunsModule } from "./runs/runs.module";
import { DatabaseModule } from "./database/database.module";
import { CommonModule } from "./common/common.module";
import { SettingsModule } from "./settings/settings.module";
import { ResourcesModule } from "./resources/resources.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { MetaModule } from "./meta/meta.module";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    DatabaseModule,
    CommonModule,
    AuthModule,
    HealthModule,
    UiModule,
    AutomationModule,
    AccountsModule,
    JobsModule,
    RunsModule,
    SettingsModule,
    ResourcesModule,
    DashboardModule,
    MetaModule,
  ],
})
export class AppModule {}
