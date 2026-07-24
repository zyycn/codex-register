import { Injectable, type OnModuleInit } from "@nestjs/common";
import { DiscoveryService } from "@nestjs/core";

import type { AutomationConfig, SourceCredentialSnapshot } from "../automation/automation.types";
import {
  RegistrationProvider,
  resolveProviderSelection,
  type ClaimedProviderAccount,
  type ProviderCredentialDeliveryResult,
  type ProviderCredentialDeliveryTarget,
  type RegistrationProviderManifest,
  type RegistrationProviderPlugin,
  type ResolvedRegistrationProvider,
} from "./provider-plugin";

@Injectable()
export class ProviderRegistryService implements OnModuleInit {
  private readonly plugins = new Map<string, RegistrationProviderPlugin>();

  constructor(private readonly discovery: DiscoveryService) {}

  onModuleInit(): void {
    const plugins = this.discovery
      .getProviders({ metadataKey: RegistrationProvider.KEY })
      .map(wrapper => wrapper.instance)
      .filter(isRegistrationProviderPlugin);
    for (const plugin of plugins) {
      const id = normalizeId(plugin.manifest.id, "provider id");
      if (this.plugins.has(id)) {
        throw new Error(`Provider 重复注册: ${id}`);
      }
      validateManifest(plugin.manifest);
      this.plugins.set(id, plugin);
    }
    if (this.plugins.size === 0) {
      throw new Error("至少需要注册一个 provider");
    }
  }

  listManifests(): RegistrationProviderManifest[] {
    return [...this.plugins.values()].map((plugin) => structuredClone(plugin.manifest));
  }

  resolve(config: AutomationConfig): ResolvedRegistrationProvider {
    const selection = resolveProviderSelection(config);
    const plugin = this.requirePlugin(selection.providerId);
    const flowId = selection.flowId || plugin.manifest.defaultFlowId;
    const flow = plugin.manifest.flows.find((item) => item.id === flowId);
    if (!flow) {
      throw new Error(`Provider ${plugin.manifest.id} 未注册 flow: ${flowId}`);
    }
    return {
      plugin,
      manifest: plugin.manifest,
      flow,
      driver: plugin.resolveDriver(flow.id),
    };
  }

  resolveDriver(config: AutomationConfig) {
    return this.resolve(config).driver;
  }

  async claimAccount(input: {
    providerId: string;
    runId: string;
    accountId?: string;
  }): Promise<ClaimedProviderAccount | null> {
    const plugin = this.requirePlugin(input.providerId);
    if (!plugin.accountPool) {
      throw new Error(`Provider ${plugin.manifest.id} 未提供账号池`);
    }
    return plugin.accountPool.claim({
      runId: input.runId,
      accountId: input.accountId,
    });
  }

  async releaseAccount(input: {
    providerId: string;
    accountId: string;
    runId: string;
  }): Promise<boolean> {
    const plugin = this.requirePlugin(input.providerId);
    if (!plugin.accountPool) {
      throw new Error(`Provider ${plugin.manifest.id} 未提供账号池`);
    }
    return plugin.accountPool.release({
      accountId: input.accountId,
      runId: input.runId,
    });
  }

  async disableAccount(input: {
    providerId: string;
    accountId: string;
    runId: string;
  }): Promise<boolean> {
    const plugin = this.requirePlugin(input.providerId);
    if (!plugin.accountPool?.disable) {
      return false;
    }
    return plugin.accountPool.disable({
      accountId: input.accountId,
      runId: input.runId,
    });
  }

  async saveCredential(snapshot: SourceCredentialSnapshot): Promise<{ sourceAccountId: string }> {
    const plugin = this.requirePlugin(snapshot.source);
    if (!plugin.credentialVault) {
      throw new Error(`Provider ${plugin.manifest.id} 未提供凭据库`);
    }
    return plugin.credentialVault.save(snapshot);
  }

  async deliverCredential(input: {
    snapshot: SourceCredentialSnapshot;
    sourceAccountId: string;
    target: ProviderCredentialDeliveryTarget;
  }): Promise<ProviderCredentialDeliveryResult> {
    const plugin = this.requirePlugin(input.snapshot.source);
    if (!plugin.credentialDelivery) {
      throw new Error(`Provider ${plugin.manifest.id} 未提供凭据交付`);
    }
    return plugin.credentialDelivery.deliver(input);
  }

  private requirePlugin(providerIdInput: string): RegistrationProviderPlugin {
    const providerId = normalizeId(providerIdInput, "provider id");
    const plugin = this.plugins.get(providerId);
    if (!plugin) {
      throw new Error(`Provider 未注册: ${providerId}`);
    }
    return plugin;
  }
}

function isRegistrationProviderPlugin(value: unknown): value is RegistrationProviderPlugin {
  if (!value || typeof value !== "object") {
    return false;
  }
  const plugin = value as Partial<RegistrationProviderPlugin>;
  return Boolean(plugin.manifest && typeof plugin.resolveDriver === "function");
}

function validateManifest(manifest: RegistrationProviderManifest): void {
  const defaultFlowId = normalizeId(manifest.defaultFlowId, "default flow id");
  const flowIds = new Set<string>();
  for (const flow of manifest.flows) {
    const flowId = normalizeId(flow.id, "flow id");
    if (flowIds.has(flowId)) {
      throw new Error(`Provider ${manifest.id} 的 flow 重复: ${flowId}`);
    }
    flowIds.add(flowId);
  }
  if (!flowIds.has(defaultFlowId)) {
    throw new Error(`Provider ${manifest.id} 的默认 flow 未注册: ${defaultFlowId}`);
  }
}

function normalizeId(value: unknown, field: string): string {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized || !/^[a-z0-9][a-z0-9-]*$/.test(normalized)) {
    throw new Error(`${field} 无效`);
  }
  return normalized;
}
