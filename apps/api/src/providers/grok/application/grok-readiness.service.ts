import { Inject, Injectable } from "@nestjs/common";

import {
  GROK_READINESS_PORT,
  type GrokReadinessFlow,
  type GrokReadinessPort,
} from "./ports/grok-readiness.port";

@Injectable()
export class GrokReadinessService {
  constructor(
    @Inject(GROK_READINESS_PORT)
    private readonly readiness: GrokReadinessPort,
  ) {}

  inspect(flow: GrokReadinessFlow) {
    return this.readiness.inspect(flow);
  }
}
