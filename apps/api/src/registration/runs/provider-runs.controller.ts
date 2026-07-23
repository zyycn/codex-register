import { Controller, Get, Param, Query } from "@nestjs/common";

import type { ApiRunRecord } from "./runs.service";
import { RunsService } from "./runs.service";

@Controller("providers/:providerId/runs")
export class ProviderRunsController {
  constructor(private readonly runs: RunsService) {}

  @Get()
  async list(
    @Param("providerId") providerId: string,
    @Query("limit") limit?: string,
  ): Promise<ApiRunRecord[]> {
    return this.runs.listByProvider(providerId, limit ? Number.parseInt(limit, 10) : undefined);
  }
}
