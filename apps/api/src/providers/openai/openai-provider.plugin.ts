import { Injectable } from "@nestjs/common";

import { openAiCodexDriver } from "./automation/codex/driver";
import type { AutomationSourceDriver } from "../../registration/automation/sources/types";
import type {
  ProviderCredentialVault,
  RegistrationProviderManifest,
  RegistrationProviderPlugin,
} from "../../registration/providers/provider-plugin";
import { RegistrationProvider } from "../../registration/providers/provider-plugin";
import { OpenAiCredentialVaultService } from "./infrastructure/openai-credential-vault.service";

@RegistrationProvider()
@Injectable()
export class OpenAiProviderPlugin implements RegistrationProviderPlugin {
  readonly credentialVault: ProviderCredentialVault;

  constructor(credentialVault: OpenAiCredentialVaultService) {
    this.credentialVault = credentialVault;
  }

  readonly manifest: RegistrationProviderManifest = {
    id: "openai",
    label: "OpenAI",
    description: "OpenAI 注册与凭据获取",
    defaultFlowId: "codex-oauth",
    flows: [
      {
        id: "codex-oauth",
        label: "Codex OAuth",
        description: "注册账号并获取 OAuth refresh token",
        credentialKind: "oauth-refresh-token",
      },
    ],
    capabilities: {
      accountPool: false,
      credentialVault: true,
      browserAutomation: true,
      fingerprintBrowser: true,
      proxyPolicy: "optional",
      exportFormats: ["sub2api-data-v1"],
    },
  };

  private readonly drivers = new Map<string, AutomationSourceDriver>([
    ["codex-oauth", openAiCodexDriver],
  ]);

  resolveDriver(flowId: string): AutomationSourceDriver {
    const driver = this.drivers.get(flowId);
    if (!driver) {
      throw new Error(`OpenAI flow 未注册: ${flowId}`);
    }
    return driver;
  }
}
