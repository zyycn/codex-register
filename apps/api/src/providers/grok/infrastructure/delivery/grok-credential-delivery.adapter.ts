import { Injectable } from "@nestjs/common";

import { CprImportService } from "../../../../integrations/cpr/cpr-import.service";
import { Sub2ApiService } from "../../../../integrations/sub2api/sub2api.service";
import { RuntimeSettingsService } from "../../../../registration/configuration/runtime-settings.service";
import type {
  GrokAccountSelection,
  GrokCredentialDeliveryPort,
  GrokDeliveryUploadResult,
} from "../../application/ports/grok-credential-delivery.port";
import { GrokAccountRepository } from "../persistence/grok-account.repository";
import {
  serializeGrokOAuthBatchToSub2Api,
  type GrokOAuthCredential,
  type GrokSub2ApiDataPayload,
} from "./grok-sub2api.mapper";

@Injectable()
export class GrokCredentialDeliveryAdapter implements GrokCredentialDeliveryPort {
  constructor(
    private readonly accounts: GrokAccountRepository,
    private readonly sub2api: Sub2ApiService,
    private readonly cpr: CprImportService,
    private readonly settings: RuntimeSettingsService,
  ) {}

  async exportSub2Api(selection: GrokAccountSelection): Promise<GrokSub2ApiDataPayload> {
    const rows = await this.accounts.listValidOAuthCredentials(selection.accountIds);
    if (rows.length === 0) {
      throw new Error("没有可交付的 Grok OAuth 凭据");
    }
    const runtime = await this.settings.ensureProviderRuntimeOverrides("grok");
    const config = this.sub2api.resolveConfig(runtime as Record<string, unknown>);
    return serializeGrokOAuthBatchToSub2Api(rows.map(toSerializableCredential), {
      priority: config.accountPriority,
    });
  }

  async exportCpr(selection: GrokAccountSelection): Promise<Record<string, unknown>> {
    const rows = await this.accounts.listValidOAuthCredentials(selection.accountIds);
    if (rows.length === 0) {
      throw new Error("没有可交付的 Grok OAuth 凭据");
    }
    const payload = serializeGrokOAuthBatchToSub2Api(rows.map(toSerializableCredential), {
      priority: 1,
    });
    return this.cpr.toXaiOAuthDocument(payload as unknown as Record<string, unknown>);
  }

  async uploadSub2Api(selection: GrokAccountSelection): Promise<GrokDeliveryUploadResult> {
    const rows = await this.accounts.listValidOAuthCredentials(selection.accountIds);
    if (rows.length === 0) {
      return { ok: false, count: 0, message: "没有可交付的 Grok OAuth 凭据" };
    }
    const runtime = await this.settings.ensureProviderRuntimeOverrides("grok");
    const config = this.sub2api.resolveConfig(runtime as Record<string, unknown>);
    const payload = serializeGrokOAuthBatchToSub2Api(rows.map(toSerializableCredential), {
      priority: config.accountPriority,
    });
    const result = await this.sub2api.importDataPayload({
      data: payload,
      config,
      skipDefaultGroupBind: true,
    });
    await this.accounts.recordDeliveries({
      accountIds: rows.map((row) => row.accountId),
      target: "sub2api",
      status: result.ok ? "completed" : "failed",
      errorText: result.ok ? "" : result.message,
    });
    return {
      ok: result.ok,
      count: rows.length,
      message: result.message,
    };
  }

  async uploadCpr(selection: GrokAccountSelection): Promise<GrokDeliveryUploadResult> {
    const rows = await this.accounts.listValidOAuthCredentials(selection.accountIds);
    if (rows.length === 0) {
      return { ok: false, count: 0, message: "没有可交付的 Grok OAuth 凭据" };
    }
    const runtime = await this.settings.ensureProviderRuntimeOverrides("grok");
    const config = this.cpr.resolveConfig(runtime as Record<string, unknown>);
    const payload = serializeGrokOAuthBatchToSub2Api(rows.map(toSerializableCredential), {
      priority: 1,
    });
    const result = await this.cpr.importXaiOAuth({
      document: payload as unknown as Record<string, unknown>,
      config,
    });
    await this.accounts.recordDeliveries({
      accountIds: rows.map(row => row.accountId),
      target: "cpr",
      status: result.ok ? "completed" : "failed",
      errorText: result.ok ? "" : result.message,
    });
    return {
      ok: result.ok,
      count: result.ok ? (result.imported ?? rows.length) : 0,
      message: result.message,
    };
  }
}

function toSerializableCredential(row: {
  email: string;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  expiresAt: string;
  tokenType: string;
  clientId: string;
  scope: string;
  baseUrl: string;
  headersJson: string;
}): GrokOAuthCredential {
  return {
    email: row.email,
    access: row.accessToken,
    refresh: row.refreshToken,
    id: row.idToken,
    expiresAt: row.expiresAt,
    tokenType: row.tokenType,
    clientId: row.clientId,
    scope: row.scope,
    baseUrl: row.baseUrl,
    headers: parseHeaders(row.headersJson),
  };
}

function parseHeaders(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
  } catch {
    return {};
  }
}
