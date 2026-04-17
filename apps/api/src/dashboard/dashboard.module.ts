import { Module } from "@nestjs/common";

import { JobsModule } from "../jobs/jobs.module";
import { RunsModule } from "../runs/runs.module";
import { DashboardController } from "./dashboard.controller";
import { DashboardService } from "./dashboard.service";

@Module({
  imports: [JobsModule, RunsModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
