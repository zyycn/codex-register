import { Module } from "@nestjs/common";

import { JobsController } from "./jobs.controller";
import { JobsService } from "./jobs.service";
import { JobWorkerService } from "./job-worker.service";
import { AutomationModule } from "../automation/automation.module";
import { Sub2ApiModule } from "../integrations/sub2api/sub2api.module";
import { ResourcesModule } from "../resources/resources.module";
import { SettingsModule } from "../settings/settings.module";

@Module({
  imports: [AutomationModule, Sub2ApiModule, SettingsModule, ResourcesModule],
  controllers: [JobsController],
  providers: [JobsService, JobWorkerService],
  exports: [JobsService],
})
export class JobsModule {}
