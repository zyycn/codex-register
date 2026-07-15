import { Module } from "@nestjs/common";

import { AutomationModule } from "./automation/automation.module";
import { OAuthCallbackModule } from "./callbacks/oauth-callback.module";
import { RuntimeSettingsModule } from "./configuration/runtime-settings.module";
import { JobsModule } from "./jobs/jobs.module";
import { RegistrationResourcesModule } from "./resources/registration-resources.module";
import { RunsModule } from "./runs/runs.module";

@Module({
  imports: [
    RuntimeSettingsModule,
    RegistrationResourcesModule,
    AutomationModule,
    JobsModule,
    RunsModule,
    OAuthCallbackModule,
  ],
})
export class RegistrationModule {}
