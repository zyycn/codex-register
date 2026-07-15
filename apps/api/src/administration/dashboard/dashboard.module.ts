import { Module } from "@nestjs/common";

import { JobsModule } from "../../registration/jobs/jobs.module";
import { RunsModule } from "../../registration/runs/runs.module";
import { DashboardController } from "./dashboard.controller";

@Module({
  imports: [JobsModule, RunsModule],
  controllers: [DashboardController],
})
export class DashboardModule {}
