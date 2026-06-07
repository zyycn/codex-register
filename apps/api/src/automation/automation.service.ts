import { Injectable } from "@nestjs/common";

import { AutomationRunPipeline } from "./run/run-pipeline";
import type { AutomationRunOptions } from "./run/run.types";
import type { AutomationRunResult } from "./automation.types";

@Injectable()
export class AutomationService {
  constructor(private readonly pipeline: AutomationRunPipeline) {}

  async runOnce(options: AutomationRunOptions): Promise<AutomationRunResult> {
    return this.pipeline.runOnce(options);
  }

  async stopAllActiveRuns(reason = "manual"): Promise<number> {
    return this.pipeline.stopAllActiveRuns(reason);
  }

  getActiveRunIds(): string[] {
    return this.pipeline.getActiveRunIds();
  }
}
