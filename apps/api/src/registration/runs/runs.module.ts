import { Module } from "@nestjs/common";

import { RunsController } from "./runs.controller";
import { ProviderRunsController } from "./provider-runs.controller";
import { RunsService } from "./runs.service";

@Module({
  controllers: [RunsController, ProviderRunsController],
  providers: [RunsService],
  exports: [RunsService],
})
export class RunsModule {}
