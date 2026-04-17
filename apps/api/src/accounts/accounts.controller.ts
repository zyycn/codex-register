import { Body, Controller, Get, NotFoundException, Param, Post, Query } from "@nestjs/common";

import {
  applyRuntimeOverrides,
  loadConfigFromEnv,
} from "../common/automation-config";
import type { AutomationConfig } from "../automation/automation.types";
import { Sub2ApiService } from "../integrations/sub2api/sub2api.service";
import { SettingsService } from "../settings/settings.service";
import { AccountsService } from "./accounts.service";

type UploadSub2ApiBody = {
  apiUrl?: string;
  apiKey?: string;
  groupIds?: string;
};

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
  ): Promise<any> {
    return this.accounts.list({
      page: page ? Number.parseInt(page, 10) : undefined,
      pageSize: pageSize ? Number.parseInt(pageSize, 10) : undefined,
      search,
    });
  }

  @Post(":id/upload-sub2api")
  async uploadSub2Api(
    @Param("id") id: string,
    @Body() body: UploadSub2ApiBody,
  ): Promise<{ ok: boolean; message: string }> {
    const account = await this.accounts.findById(id);
    if (!account) {
      throw new NotFoundException("Account not found");
    }

    const token = await this.accounts.findTokenByRunId(account.runId);
    if (!token) {
      throw new NotFoundException("Token not found");
    }

    let rawConfig: AutomationConfig | null = null;
    try {
      rawConfig = await this.resolveAutomationConfig();
    } catch (error) {
      rawConfig = null;
    }
    const baseConfig = this.sub2api.resolveConfig((rawConfig ?? {}) as Record<string, unknown>);
    const mergedConfig = {
      ...baseConfig,
      enabled: true,
      apiUrl: body.apiUrl?.trim() || baseConfig.apiUrl,
      apiKey: body.apiKey?.trim() || baseConfig.apiKey,
      groupIds: body.groupIds?.trim() || baseConfig.groupIds,
    };

    const result = await this.sub2api.uploadAccount({
      token: {
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
        idToken: token.idToken,
        accountId: token.accountId,
        email: token.email,
      },
      config: mergedConfig,
      force: true,
    });

    if (result.attempted) {
      await this.accounts.updateSub2ApiStatus(id, {
        status: result.ok ? "success" : "failed",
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
