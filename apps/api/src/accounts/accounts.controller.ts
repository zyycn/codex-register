import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query } from "@nestjs/common";

import {
  applyRuntimeOverrides,
  loadConfigFromEnv,
} from "../common/automation-config";
import type { AutomationConfig } from "../automation/automation.types";
import { Sub2ApiService } from "../integrations/sub2api/sub2api.service";
import { SettingsService } from "../settings/settings.service";
import type { AccountListPage, Sub2ApiImportPayload } from "./accounts.service";
import { AccountsService } from "./accounts.service";
import { ExportSub2ApiDto } from "./dto/export-sub2api.dto";
import { UploadSub2ApiDto } from "./dto/upload-sub2api.dto";

@Controller("accounts")
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly sub2api: Sub2ApiService,
    private readonly settings: SettingsService,
  ) {}

  @Get()
  async list(
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
  ): Promise<AccountListPage> {
    return this.accounts.list({
      page: page ? Number.parseInt(page, 10) : undefined,
      pageSize: pageSize ? Number.parseInt(pageSize, 10) : undefined,
      search,
    });
  }

  @Post("export-sub2api")
  async exportSub2Api(
    @Body() body: ExportSub2ApiDto,
  ): Promise<Sub2ApiImportPayload> {
    const accountIds = Array.isArray(body.accountIds) ? body.accountIds.map((id) => String(id)) : [];
    return this.accounts.exportSub2ApiAccounts(accountIds);
  }

  @Post(":id/upload-sub2api")
  async uploadSub2Api(
    @Param("id") id: string,
    @Body() body: UploadSub2ApiDto,
  ): Promise<{ ok: boolean; message: string }> {
    const account = await this.accounts.findById(id);
    if (!account) {
      throw new NotFoundException("Account not found");
    }
    if (!isSub2ApiUploadSupportedAccount(account)) {
      throw new BadRequestException("只有 OpenAI 账号可以上传到 Sub2API");
    }

    const token = await this.accounts.findTokenByRunId(account.runId);
    if (!token) {
      throw new NotFoundException("Token not found");
    }

    const baseConfig = this.sub2api.resolveConfig(
      ((await this.resolveAutomationConfig().catch(() => null)) ?? {}) as Record<string, unknown>,
    );
    const mergedConfig = {
      ...baseConfig,
      enabled: true,
      apiUrl: body.apiUrl?.trim() || baseConfig.apiUrl,
      apiKey: body.apiKey?.trim() || baseConfig.apiKey,
      groupIds: body.groupIds?.trim() || baseConfig.groupIds,
      accountPriority: normalizeAccountPriority(body.accountPriority, baseConfig.accountPriority),
    };

    const result = await this.sub2api.uploadAccount({
      token: {
        accessToken: token.accessToken,
        refreshToken: account.credentialType === "session_access_token" ? "" : token.refreshToken,
        idToken: token.idToken,
        accountId: token.accountId,
        email: token.email,
      },
      config: mergedConfig,
      force: true,
    });

    if (result.attempted) {
      await this.accounts.updateSub2ApiStatus(id, {
        status: result.syncStatus ?? (result.ok ? "uploaded" : "failed"),
        message: result.message,
      });
    }

    return { ok: result.ok, message: result.message };
  }

  @Post(":id/import-cpr")
  async importCpr(
    @Param("id") id: string,
  ): Promise<{ ok: boolean; message: string }> {
    const account = await this.accounts.findById(id);
    if (!account) {
      throw new NotFoundException("Account not found");
    }
    if (!isSub2ApiUploadSupportedAccount(account)) {
      throw new BadRequestException("只有 OpenAI 账号可以导入 CPR");
    }

    const token = await this.accounts.findTokenByRunId(account.runId);
    if (!token) {
      throw new NotFoundException("Token not found");
    }

    const rawConfig = await this.resolveAutomationConfig();
    const config = {
      ...this.sub2api.resolveConfig(rawConfig as unknown as Record<string, unknown>),
      enabled: Boolean(rawConfig.cprImportEnabled),
      apiUrl: String(rawConfig.cprImportApiUrl || "").trim(),
      apiKey: String(rawConfig.cprImportAdminKey || "").trim(),
    };
    const result = await this.sub2api.importCprAccount({
      token: {
        accessToken: token.accessToken,
        refreshToken: account.credentialType === "session_access_token" ? "" : token.refreshToken,
        idToken: token.idToken,
        accountId: token.accountId,
        email: token.email,
      },
      config,
      force: true,
    });

    if (result.attempted) {
      await this.accounts.updateSub2ApiStatus(id, {
        status: result.syncStatus ?? (result.ok ? "uploaded" : "failed"),
        message: result.message,
      });
    }

    return { ok: result.ok, message: result.message };
  }

  private async resolveAutomationConfig(): Promise<AutomationConfig> {
    const config = loadConfigFromEnv();
    const overrides = await this.settings.ensureRuntimeOverrides();
    return applyRuntimeOverrides(config, overrides);
  }
}

function isSub2ApiUploadSupportedAccount(account: { source: string; credentialType: string }): boolean {
  return (
    (account.source === "openai-codex" && account.credentialType === "oauth_refresh_token")
    || (account.source === "openai-chatgpt" && account.credentialType === "session_access_token")
  );
}

function normalizeAccountPriority(value: unknown, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(0, parsed);
}
