import { Controller, Get } from "@nestjs/common";

import { ProviderRegistryService } from "./provider-registry.service";
import type { RegistrationProviderManifest } from "./provider-plugin";

@Controller("providers")
export class ProviderCatalogController {
  constructor(private readonly providers: ProviderRegistryService) {}

  @Get()
  list(): RegistrationProviderManifest[] {
    return this.providers.listManifests();
  }
}
