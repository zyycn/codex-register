import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";

import { GrokAccountPoolService } from "../../application/grok-account-pool.service";
import type {
  GrokAccountListPage,
  GrokImportResult,
} from "../../domain/grok-account.types";
import {
  GrokAccountImportDto,
  GrokAccountAvailabilityDto,
  GrokAccountAccessTestDto,
} from "./dto/grok-account.dto";

@Controller("providers/grok/accounts")
export class GrokAccountsController {
  constructor(private readonly grokAccounts: GrokAccountPoolService) {}

  @Get()
  async list(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
    @Query("availability") availability?: string,
  ): Promise<GrokAccountListPage> {
    return this.grokAccounts.list({
      page: Number(page || 1),
      pageSize: Number(pageSize || 20),
      search,
      availability,
    });
  }

  @Post("import")
  async import(@Body() body: GrokAccountImportDto): Promise<GrokImportResult> {
    return this.grokAccounts.importAccounts(body.items || [], "admin-import");
  }

  @Post("test-access")
  testAccessBatch(@Body() body: GrokAccountAccessTestDto) {
    return this.grokAccounts.testApiAccessBatch(body.accountIds || []);
  }

  @Post(":id/test-access")
  testAccess(@Param("id") id: string) {
    return this.grokAccounts.testApiAccess(id);
  }

  @Patch(":id/availability")
  async updateAvailability(
    @Param("id") id: string,
    @Body() body: GrokAccountAvailabilityDto,
  ): Promise<{ ok: true }> {
    if (!await this.grokAccounts.updateAvailability(id, body.availability)) {
      throw new NotFoundException("Grok account not found");
    }
    return { ok: true };
  }

  @Delete(":id")
  async delete(@Param("id") id: string): Promise<{ ok: true }> {
    if (!await this.grokAccounts.delete(id)) {
      throw new NotFoundException("Grok account not found");
    }
    return { ok: true };
  }
}
