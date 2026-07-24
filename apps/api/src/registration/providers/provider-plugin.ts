import { DiscoveryService } from "@nestjs/core";

import type {
  AutomationConfig,
  SourceCredentialSnapshot,
} from "../automation/automation.types";
import type { AutomationSourceDriver } from "../automation/sources/types";

export const RegistrationProvider = DiscoveryService.createDecorator<void>();

export type RegistrationProviderFlow = {
  id: string;
  label: string;
  description: string;
  credentialKind: string;
};

export type RegistrationProviderManifest = {
  id: string;
  label: string;
  description: string;
  defaultFlowId: string;
  flows: RegistrationProviderFlow[];
  capabilities: {
    accountPool: boolean;
    credentialVault: boolean;
    browserAutomation: boolean;
    fingerprintBrowser: boolean;
    proxyPolicy: "optional" | "required";
    exportFormats: string[];
  };
};

export type ClaimedProviderAccount = {
  id: string;
  providerId: string;
  email: string;
  password: string;
  secrets: Record<string, string>;
};

export interface ProviderAccountPool {
  claim(input: {
    runId: string;
    accountId?: string;
  }): Promise<ClaimedProviderAccount | null>;
  release(input: {
    accountId: string;
    runId: string;
  }): Promise<boolean>;
  disable?(input: {
    accountId: string;
    runId: string;
  }): Promise<boolean>;
}

export interface ProviderCredentialVault {
  save(snapshot: SourceCredentialSnapshot): Promise<{ sourceAccountId: string }>;
}

export type ProviderCredentialDeliveryTarget = "sub2api" | "cpr";

export type ProviderCredentialDeliveryResult = {
  ok: boolean;
  count: number;
  message: string;
};

export interface ProviderCredentialDelivery {
  deliver(input: {
    snapshot: SourceCredentialSnapshot;
    sourceAccountId: string;
    target: ProviderCredentialDeliveryTarget;
  }): Promise<ProviderCredentialDeliveryResult>;
}

export interface RegistrationProviderPlugin {
  readonly manifest: RegistrationProviderManifest;
  resolveDriver(flowId: string): AutomationSourceDriver;
  readonly accountPool?: ProviderAccountPool;
  readonly credentialVault?: ProviderCredentialVault;
  readonly credentialDelivery?: ProviderCredentialDelivery;
}

export type ResolvedRegistrationProvider = {
  plugin: RegistrationProviderPlugin;
  manifest: RegistrationProviderManifest;
  flow: RegistrationProviderFlow;
  driver: AutomationSourceDriver;
};

export function resolveProviderSelection(config: AutomationConfig): {
  providerId: string;
  flowId: string;
} {
  return {
    providerId: String(config.providerId || "").trim(),
    flowId: String(config.providerFlow || "").trim(),
  };
}
