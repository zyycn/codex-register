import type { DiscoveryService } from "@nestjs/core";

import type { AutomationConfig } from "../../../src/registration/automation/automation.types";
import type { AutomationSourceDriver } from "../../../src/registration/automation/sources/types";
import type { RegistrationProviderPlugin } from "../../../src/registration/providers/provider-plugin";
import { ProviderRegistryService } from "../../../src/registration/providers/provider-registry.service";

const driver = {
  id: "browser-flow",
  providerId: "grok",
  defaultStartUrl: "https://example.com",
  buildRunPlan: () => ({ stages: [] }),
  run: jest.fn(),
} satisfies AutomationSourceDriver;

function plugin(overrides: Partial<RegistrationProviderPlugin> = {}): RegistrationProviderPlugin {
  return {
    manifest: {
      id: "grok",
      label: "Grok",
      description: "test",
      defaultFlowId: "oauth-only",
      flows: [{
        id: "oauth-only",
        label: "OAuth",
        description: "test",
        credentialKind: "grok-oauth",
      }],
      capabilities: {
        accountPool: false,
        credentialVault: false,
        browserAutomation: true,
        fingerprintBrowser: true,
        proxyPolicy: "required",
        exportFormats: [],
      },
    },
    resolveDriver: () => driver,
    ...overrides,
  };
}

function createRegistry(plugins: RegistrationProviderPlugin[]): ProviderRegistryService {
  const discovery = {
    getProviders: jest.fn().mockReturnValue(
      plugins.map((instance) => ({ instance })),
    ),
  } as unknown as DiscoveryService;
  const registry = new ProviderRegistryService(discovery);
  registry.onModuleInit();
  return registry;
}

describe("ProviderRegistryService", () => {
  it("resolves a driver from provider and flow without a source switch", () => {
    const registry = createRegistry([plugin()]);
    const resolved = registry.resolve({
      providerId: "grok",
      providerFlow: "oauth-only",
    } as AutomationConfig);

    expect(resolved.manifest.id).toBe("grok");
    expect(resolved.flow.id).toBe("oauth-only");
    expect(resolved.driver).toBe(driver);
  });

  it("rejects duplicate providers during composition", () => {
    expect(() => createRegistry([plugin(), plugin()]))
      .toThrow("Provider 重复注册: grok");
  });

  it("delegates account leases, persistence, and delivery to the plugin", async () => {
    const accountPool = {
      claim: jest.fn().mockResolvedValue({
        id: "account-1",
        providerId: "grok",
        email: "redacted@example.com",
        password: "secret",
        secrets: {},
      }),
      release: jest.fn().mockResolvedValue(true),
    };
    const credentialVault = {
      save: jest.fn().mockResolvedValue({ sourceAccountId: "account-1" }),
    };
    const credentialDelivery = {
      deliver: jest.fn().mockResolvedValue({ ok: true, count: 1, message: "delivered" }),
    };
    const registry = createRegistry([plugin({ accountPool, credentialVault, credentialDelivery })]);
    const snapshot = {
      source: "grok" as const,
      kind: "oauth" as const,
      flowId: "oauth-only",
      sourceAccountId: "account-1",
      runId: "run-1",
      email: "redacted@example.com",
      payload: {},
    };

    await expect(registry.claimAccount({
      providerId: "grok",
      runId: "run-1",
    })).resolves.toEqual(expect.objectContaining({ id: "account-1" }));
    await expect(registry.releaseAccount({
      providerId: "grok",
      accountId: "account-1",
      runId: "run-1",
    })).resolves.toBe(true);
    await expect(registry.saveCredential(snapshot)).resolves.toEqual({ sourceAccountId: "account-1" });
    await expect(registry.deliverCredential({
      snapshot,
      sourceAccountId: "account-1",
      target: "cpr",
    })).resolves.toEqual({ ok: true, count: 1, message: "delivered" });
  });
});
