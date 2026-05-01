import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { IsArray, IsInt, IsOptional, IsString, Max, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

import type { MailboxPoolEntry, MailboxPoolEntryListPage } from "./resources.service";
import { ResourcesService } from "./resources.service";

class CreateMailboxPoolEntryDto {
  @IsString()
  email!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

class UpdateMailboxPoolEntryDto {
  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

class ImportMailboxPoolEntryItemDto {
  @IsString()
  email!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

class ImportMailboxPoolEntriesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportMailboxPoolEntryItemDto)
  items!: ImportMailboxPoolEntryItemDto[];
}

class GeneratePrivacyPortalMailboxDto {
  @IsString()
  authorization!: string;

  @IsOptional()
  @IsString()
  refreshToken?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  count!: number;
}

@Controller("resources")
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get("mailboxes")
  async listMailboxes(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
  ): Promise<MailboxPoolEntryListPage> {
    return this.resources.listMailboxPoolEntries({
      page: Number(page || 1),
      pageSize: Number(pageSize || 20),
      search,
    });
  }

  @Post("mailboxes")
  async createMailbox(@Body() body: CreateMailboxPoolEntryDto): Promise<MailboxPoolEntry> {
    return this.resources.createMailboxPoolEntry(body);
  }

  @Post("mailboxes/import")
  async importMailboxes(@Body() body: ImportMailboxPoolEntriesDto): Promise<{ items: MailboxPoolEntry[] }> {
    return {
      items: await this.resources.createMailboxPoolEntries(body.items || []),
    };
  }

  @Post("mailboxes/privacy-portal/generate")
  async generatePrivacyPortalMailboxes(
    @Body() body: GeneratePrivacyPortalMailboxDto,
  ): Promise<{ items: Array<{ email: string }> }> {
    return {
      items: await this.resources.generatePrivacyPortalMailboxes({
        authorization: body.authorization,
        refreshToken: body.refreshToken,
        count: body.count,
      }),
    };
  }

  @Patch("mailboxes/:id")
  async updateMailbox(@Param("id") id: string, @Body() body: UpdateMailboxPoolEntryDto): Promise<MailboxPoolEntry> {
    const updated = await this.resources.updateMailboxPoolEntry(id, body);
    if (!updated) {
      throw new NotFoundException("Mailbox resource not found");
    }
    return updated;
  }

  @Delete("mailboxes/:id")
  async deleteMailbox(@Param("id") id: string): Promise<{ ok: true }> {
    const deleted = await this.resources.deleteMailboxPoolEntry(id);
    if (!deleted) {
      throw new NotFoundException("Mailbox resource not found");
    }
    return { ok: true };
  }
}
