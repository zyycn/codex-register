import { Injectable } from "@nestjs/common";

import { grokDriver } from "./automation/grok.driver";
import type { SourceCredentialSnapshot } from "../../registration/automation/automation.types";
import { GrokAccountPoolService } from "./application/grok-account-pool.service";
import type { GrokOAuthCredentialSnapshot } from "./domain/grok-account.types";
import type {
  ClaimedProviderAccount,
  ProviderAccountPool,
  ProviderCredentialDelivery,
  ProviderCredentialDeliveryTarget,
  ProviderCredentialVault,
  RegistrationProviderManifest,
  RegistrationProviderPlugin,
} from "../../registration/providers/provider-plugin";
import { RegistrationProvider } from "../../registration/providers/provider-plugin";
import { GrokApiAccessProbeService } from "./infrastructure/access/grok-api-access-probe.service";
import { GrokDeliveryService } from "./application/grok-delivery.service";

@RegistrationProvider()
@Injectable()
export class GrokProviderPlugin implements
RegistrationProviderPlugin,
ProviderAccountPool,
ProviderCredentialVault,
ProviderCredentialDelivery {
  readonly manifest: RegistrationProviderManifest = {
    id: "grok",
    label: "Grok",
    description: "真实指纹浏览器注册、登录与 Sub2API xAI PKCE OAuth",
    defaultFlowId: "oauth-only",
    flows: [
      {
        id: "oauth-only",
        label: "仅 OAuth",
        description: "从 Grok 账号池领取邮箱密码，在真实浏览器完成登录与授权",
        credentialKind: "grok-oauth",
      },
      {
        id: "full",
        label: "注册 + OAuth",
        description: "通过邮箱完成 Grok 注册，随后在同一浏览器完成 OAuth",
        credentialKind: "grok-oauth",
      },
    ],
    capabilities: {
      accountPool: true,
      credentialVault: true,
      browserAutomation: true,
      fingerprintBrowser: true,
      proxyPolicy: "optional",
      exportFormats: ["sub2api-data-v1", "cpr-xai-oauth-v1"],
    },
  };

  readonly accountPool: ProviderAccountPool = this;
  readonly credentialVault: ProviderCredentialVault = this;
  readonly credentialDelivery: ProviderCredentialDelivery = this;

  constructor(
    private readonly accounts: GrokAccountPoolService,
    private readonly apiAccess: GrokApiAccessProbeService,
    private readonly deliveries: GrokDeliveryService,
  ) {}

  resolveDriver(flowId: string) {
    if (!this.manifest.flows.some((flow) => flow.id === flowId)) {
      throw new Error(`Grok flow 未注册: ${flowId}`);
    }
    return grokDriver;
  }

  async claim(input: {
    runId: string;
    accountId?: string;
  }): Promise<ClaimedProviderAccount | null> {
    const account = await this.accounts.claimNextAccount(input.runId, input.accountId);
    return account ? {
      id: account.id,
      providerId: "grok",
      email: account.email,
      password: account.password,
      secrets: {
        ssoCookie: account.ssoCookie,
      },
    } : null;
  }

  async release(input: {
    accountId: string;
    runId: string;
  }): Promise<boolean> {
    return this.accounts.releaseClaim(input.accountId, input.runId);
  }

  async save(snapshot: SourceCredentialSnapshot): Promise<{ sourceAccountId: string }> {
    if (snapshot.source !== "grok" || snapshot.kind !== "oauth") {
      throw new Error(`Grok 凭据类型无效: ${snapshot.kind}`);
    }
    const credential = parseGrokOAuthSnapshot(snapshot);
    const sourceAccountId = await this.accounts.saveOAuthCredential(credential);
    const apiAccess = await this.apiAccess.probe({
      accessToken: credential.accessToken,
      baseUrl: credential.baseUrl,
    });
    await this.accounts.updateApiAccessStatus(sourceAccountId, apiAccess);
    return { sourceAccountId };
  }

  async deliver(input: {
    snapshot: SourceCredentialSnapshot;
    sourceAccountId: string;
    target: ProviderCredentialDeliveryTarget;
  }) {
    if (input.snapshot.source !== "grok" || input.snapshot.kind !== "oauth") {
      throw new Error(`Grok 凭据类型无效: ${input.snapshot.kind}`);
    }
    const selection = { accountIds: [input.sourceAccountId] };
    return input.target === "cpr"
      ? this.deliveries.uploadCpr(selection)
      : this.deliveries.uploadSub2Api(selection);
  }
}

function parseGrokOAuthSnapshot(snapshot: SourceCredentialSnapshot): GrokOAuthCredentialSnapshot {
  const payload = snapshot.payload;
  return {
    accountId: snapshot.sourceAccountId,
    runId: snapshot.runId,
    flowId: requireString(snapshot.flowId, "flowId"),
    runStatus: parseRunStatus(snapshot.runStatus),
    startedAt: requireString(snapshot.startedAt, "startedAt"),
    finishedAt: normalizeOptionalString(snapshot.finishedAt),
    errorText: normalizeOptionalString(snapshot.errorText),
    email: snapshot.email,
    password: requireString(payload.password, "password"),
    ssoCookie: String(payload.ssoCookie || ""),
    accessToken: requireString(payload.accessToken, "accessToken"),
    refreshToken: requireString(payload.refreshToken, "refreshToken"),
    idToken: String(payload.idToken || ""),
    tokenType: requireString(payload.tokenType || "Bearer", "tokenType"),
    expiresIn: requireNonNegativeInteger(payload.expiresIn, "expiresIn"),
    expiresAt: requireString(payload.expiresAt, "expiresAt"),
    clientId: requireString(payload.clientId, "clientId"),
    scope: requireString(payload.scope, "scope"),
    baseUrl: requireString(payload.baseUrl, "baseUrl"),
    headers: readStringMap(payload.headers),
  };
}

function parseRunStatus(value: unknown): "completed" | "warning" | "failed" {
  if (value === "completed" || value === "warning" || value === "failed") {
    return value;
  }
  throw new Error("Grok 凭据字段无效: runStatus");
}

function normalizeOptionalString(value: unknown): string | null {
  const normalized = String(value || "").trim();
  return normalized || null;
}

function requireString(value: unknown, field: string): string {
  const normalized = String(value || "").trim();
  if (!normalized) {
    throw new Error(`Grok 凭据字段缺失: ${field}`);
  }
  return normalized;
}

function requireNonNegativeInteger(value: unknown, field: string): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Grok 凭据字段无效: ${field}`);
  }
  return parsed;
}

function readStringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, item]) => [String(key).trim(), String(item || "").trim()])
      .filter(([key, item]) => Boolean(key && item)),
  );
}
