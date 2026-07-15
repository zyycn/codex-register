import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { IsArray, IsInt, IsOptional, IsString, Max, Min, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

import type {
  MailboxPoolEntry,
  MailboxPoolEntryListPage,
  OAuthMailboxPoolEntry,
  Sub2ApiDisabledAccount,
  Sub2ApiErrorMailboxListPage,
} from "../../registration/resources/registration-resources.service";
import { RegistrationResourcesService } from "../../registration/resources/registration-resources.service";
import { RuntimeSettingsService } from "../../registration/configuration/runtime-settings.service";
import { Sub2ApiService } from "../../integrations/sub2api/sub2api.service";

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

class DisableSub2ApiErrorMailboxDto {
  @IsString()
  email!: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

@Controller("resources")
export class ResourcesController {
  constructor(
    private readonly resources: RegistrationResourcesService,
    private readonly settings: RuntimeSettingsService,
    private readonly sub2api: Sub2ApiService,
  ) {}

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

  @Get("oauth-mailboxes")
  async listOAuthMailboxes(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
  ): Promise<MailboxPoolEntryListPage<OAuthMailboxPoolEntry>> {
    return this.resources.listOAuthMailboxPoolEntries({
      page: Number(page || 1),
      pageSize: Number(pageSize || 20),
      search,
    });
  }

  @Get("sub2api-error-mailboxes")
  async listSub2ApiErrorMailboxes(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ): Promise<Sub2ApiErrorMailboxListPage> {
    const runtimeOverrides = await this.settings.ensureRuntimeOverrides();
    const config = this.sub2api.resolveConfig(runtimeOverrides as Record<string, unknown>);
    return this.resources.listSub2ApiErrorMailboxEntries({
      apiUrl: config.apiUrl,
      apiKey: config.apiKey,
      page: Number(page || 1),
      pageSize: Number(pageSize || 20),
    });
  }

  @Post("sub2api-error-mailboxes/:id/disabled")
  async disableSub2ApiErrorMailbox(
    @Param("id") id: string,
    @Body() body: DisableSub2ApiErrorMailboxDto,
  ): Promise<Sub2ApiDisabledAccount> {
    return this.resources.markSub2ApiErrorAccountDisabled({
      accountId: Number(id),
      email: body.email,
      reason: body.reason,
    });
  }

  @Delete("sub2api-error-mailboxes/:id/disabled")
  async enableSub2ApiErrorMailbox(@Param("id") id: string): Promise<{ ok: true }> {
    await this.resources.markSub2ApiErrorAccountEnabled(Number(id));
    return { ok: true };
  }

  @Post("oauth-mailboxes")
  async createOAuthMailbox(@Body() body: CreateMailboxPoolEntryDto): Promise<OAuthMailboxPoolEntry> {
    return this.resources.createOAuthMailboxPoolEntry(body);
  }

  @Post("oauth-mailboxes/import")
  async importOAuthMailboxes(@Body() body: ImportMailboxPoolEntriesDto): Promise<{ items: OAuthMailboxPoolEntry[] }> {
    return {
      items: await this.resources.createOAuthMailboxPoolEntries(body.items || []),
    };
  }

  @Patch("oauth-mailboxes/:id")
  async updateOAuthMailbox(
    @Param("id") id: string,
    @Body() body: UpdateMailboxPoolEntryDto,
  ): Promise<OAuthMailboxPoolEntry> {
    const updated = await this.resources.updateOAuthMailboxPoolEntry(id, body);
    if (!updated) {
      throw new NotFoundException("OAuth mailbox resource not found");
    }
    return updated;
  }

  @Delete("oauth-mailboxes/:id")
  async deleteOAuthMailbox(@Param("id") id: string): Promise<{ ok: true }> {
    const deleted = await this.resources.deleteOAuthMailboxPoolEntry(id);
    if (!deleted) {
      throw new NotFoundException("OAuth mailbox resource not found");
    }
    return { ok: true };
  }
}
