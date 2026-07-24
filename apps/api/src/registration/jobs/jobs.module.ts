import { Module } from "@nestjs/common";

import { JobsController } from "./jobs.controller";
import { JobsService } from "./jobs.service";
import { JobWorkerService } from "./job-worker.service";
import { AutomationModule } from "../automation/automation.module";
import { CprImportModule } from "../../integrations/cpr/cpr-import.module";
import { Sub2ApiModule } from "../../integrations/sub2api/sub2api.module";
import { RuntimeSettingsModule } from "../configuration/runtime-settings.module";
import { RegistrationResourcesModule } from "../resources/registration-resources.module";

@Module({
  imports: [AutomationModule, CprImportModule, Sub2ApiModule, RuntimeSettingsModule, RegistrationResourcesModule],
  controllers: [JobsController],
  providers: [JobsService, JobWorkerService],
  exports: [JobsService, JobWorkerService],
})
export class JobsModule {}
