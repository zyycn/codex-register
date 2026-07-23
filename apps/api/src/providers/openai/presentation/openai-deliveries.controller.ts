import { Controller, Get, NotFoundException, Param, Query } from "@nestjs/common";

import type {
  OpenAiDeliveryDetail,
  OpenAiDeliveryListPage,
} from "../infrastructure/openai-credential-vault.service";
import { OpenAiCredentialVaultService } from "../infrastructure/openai-credential-vault.service";

@Controller("providers/openai/deliveries")
export class OpenAiDeliveriesController {
  constructor(private readonly deliveries: OpenAiCredentialVaultService) {}

  @Get()
  list(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
  ): Promise<OpenAiDeliveryListPage> {
    return this.deliveries.listDeliveries({
      page: page ? Number.parseInt(page, 10) : undefined,
      pageSize: pageSize ? Number.parseInt(pageSize, 10) : undefined,
      search,
    });
  }

  @Get(":runId")
  async get(@Param("runId") runId: string): Promise<OpenAiDeliveryDetail> {
    const delivery = await this.deliveries.getDelivery(runId);
    if (!delivery) {
      throw new NotFoundException("OpenAI delivery not found");
    }
    return delivery;
  }
}
