import { BadRequestException, Controller, Get, Query } from "@nestjs/common";

import { GrokReadinessService } from "../../application/grok-readiness.service";
import type { GrokReadinessFlow } from "../../application/ports/grok-readiness.port";

@Controller("providers/grok/readiness")
export class GrokReadinessController {
  constructor(private readonly readiness: GrokReadinessService) {}

  @Get()
  inspect(@Query("flow") flowInput?: string) {
    const flow = String(flowInput || "oauth-only").trim();
    if (flow !== "oauth-only" && flow !== "full") {
      throw new BadRequestException("flow 仅支持 oauth-only / full");
    }
    return this.readiness.inspect(flow as GrokReadinessFlow);
  }
}
