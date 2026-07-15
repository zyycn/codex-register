import { Module } from "@nestjs/common";

import { OpenAiProviderPlugin } from "./openai-provider.plugin";
import { OpenAiCredentialVaultService } from "./infrastructure/openai-credential-vault.service";

@Module({
  providers: [OpenAiCredentialVaultService, OpenAiProviderPlugin],
})
export class OpenAiProviderModule {}
