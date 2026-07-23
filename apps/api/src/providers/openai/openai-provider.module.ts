import { Module } from "@nestjs/common";

import { OpenAiProviderPlugin } from "./openai-provider.plugin";
import { OpenAiCredentialVaultService } from "./infrastructure/openai-credential-vault.service";
import { OpenAiDeliveriesController } from "./presentation/openai-deliveries.controller";

@Module({
  controllers: [OpenAiDeliveriesController],
  providers: [OpenAiCredentialVaultService, OpenAiProviderPlugin],
})
export class OpenAiProviderModule {}
