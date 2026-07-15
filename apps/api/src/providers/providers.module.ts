import { Global, Module } from "@nestjs/common";
import { DiscoveryModule } from "@nestjs/core";

import { ProviderCatalogController } from "../registration/providers/provider-catalog.controller";
import { ProviderRegistryService } from "../registration/providers/provider-registry.service";
import { GrokProviderModule } from "./grok/grok-provider.module";
import { OpenAiProviderModule } from "./openai/openai-provider.module";

@Global()
@Module({
  imports: [DiscoveryModule, GrokProviderModule, OpenAiProviderModule],
  controllers: [ProviderCatalogController],
  providers: [ProviderRegistryService],
  exports: [ProviderRegistryService],
})
export class ProvidersModule {}
