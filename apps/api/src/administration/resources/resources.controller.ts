import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { IsArray, IsInt, IsOptional, IsString, Max, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

import type {
  MailboxPoolEntry,
  MailboxPoolEntryListPage,
  OAuthMailboxPoolEntry,
} from "../../registration/resources/registration-resources.service";
import { RegistrationResourcesService } from "../../registration/resources/registration-resources.service";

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

@Controller(["resources", "providers/:providerId/resources"])
export class ResourcesController {
  constructor(private readonly resources: RegistrationResourcesService) {}

  @Get("mailboxes")
  async listMailboxes(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
    @Param("providerId") providerId?: string,
  ): Promise<MailboxPoolEntryListPage> {
    return this.resources.listMailboxPoolEntries({
      page: Number(page || 1),
      pageSize: Number(pageSize || 20),
      search,
      providerId,
    });
  }

  @Post("mailboxes")
  async createMailbox(
    @Body() body: CreateMailboxPoolEntryDto,
    @Param("providerId") providerId?: string,
  ): Promise<MailboxPoolEntry> {
    return this.resources.createMailboxPoolEntry({ ...body, providerId });
  }

  @Post("mailboxes/import")
  async importMailboxes(
    @Body() body: ImportMailboxPoolEntriesDto,
    @Param("providerId") providerId?: string,
  ): Promise<{ items: MailboxPoolEntry[] }> {
    return {
      items: await this.resources.createMailboxPoolEntries((body.items || []).map(item => ({ ...item, providerId }))),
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
  async updateMailbox(
    @Param("id") id: string,
    @Body() body: UpdateMailboxPoolEntryDto,
    @Param("providerId") providerId?: string,
  ): Promise<MailboxPoolEntry> {
    const updated = await this.resources.updateMailboxPoolEntry(id, body, providerId);
    if (!updated) {
      throw new NotFoundException("Mailbox resource not found");
    }
    return updated;
  }

  @Delete("mailboxes/:id")
  async deleteMailbox(
    @Param("id") id: string,
    @Param("providerId") providerId?: string,
  ): Promise<{ ok: true }> {
    const deleted = await this.resources.deleteMailboxPoolEntry(id, providerId);
    if (!deleted) {
      throw new NotFoundException("Mailbox resource not found");
    }
    return { ok: true };
  }

  @Get("oauth-mailboxes")
  async listOAuthMailboxes(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
    @Param("providerId") providerId?: string,
  ): Promise<MailboxPoolEntryListPage<OAuthMailboxPoolEntry>> {
    return this.resources.listOAuthMailboxPoolEntries({
      page: Number(page || 1),
      pageSize: Number(pageSize || 20),
      search,
      providerId,
    });
  }

  @Post("oauth-mailboxes")
  async createOAuthMailbox(
    @Body() body: CreateMailboxPoolEntryDto,
    @Param("providerId") providerId?: string,
  ): Promise<OAuthMailboxPoolEntry> {
    return this.resources.createOAuthMailboxPoolEntry({ ...body, providerId });
  }

  @Post("oauth-mailboxes/import")
  async importOAuthMailboxes(
    @Body() body: ImportMailboxPoolEntriesDto,
    @Param("providerId") providerId?: string,
  ): Promise<{ items: OAuthMailboxPoolEntry[] }> {
    return {
      items: await this.resources.createOAuthMailboxPoolEntries((body.items || []).map(item => ({ ...item, providerId }))),
    };
  }

  @Patch("oauth-mailboxes/:id")
  async updateOAuthMailbox(
    @Param("id") id: string,
    @Body() body: UpdateMailboxPoolEntryDto,
    @Param("providerId") providerId?: string,
  ): Promise<OAuthMailboxPoolEntry> {
    const updated = await this.resources.updateOAuthMailboxPoolEntry(id, body, providerId);
    if (!updated) {
      throw new NotFoundException("OAuth mailbox resource not found");
    }
    return updated;
  }

  @Delete("oauth-mailboxes/:id")
  async deleteOAuthMailbox(
    @Param("id") id: string,
    @Param("providerId") providerId?: string,
  ): Promise<{ ok: true }> {
    const deleted = await this.resources.deleteOAuthMailboxPoolEntry(id, providerId);
    if (!deleted) {
      throw new NotFoundException("OAuth mailbox resource not found");
    }
    return { ok: true };
  }
}
