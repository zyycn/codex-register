import type { RouteRecordRaw } from "vue-router";

import type {
  ProviderNavigationItem,
  ProviderUiPlugin,
} from "./provider-ui-plugin";

type ProviderPluginModule = {
  default: ProviderUiPlugin;
};

const modules = import.meta.glob<ProviderPluginModule>(
  "../../providers/*/plugin.ts",
  { eager: true },
);

const plugins = Object.values(modules)
  .map(module => module.default)
  .sort((left, right) => left.manifest.order - right.manifest.order);

validatePlugins(plugins);

export function listProviderRoutes(): RouteRecordRaw[] {
  return plugins.flatMap(plugin => plugin.routes);
}

export function listProviderNavigation(): ProviderNavigationItem[] {
  return plugins.flatMap(plugin => plugin.navigation);
}

function validatePlugins(input: ProviderUiPlugin[]): void {
  const seen = new Set<string>();
  for (const plugin of input) {
    const id = plugin.manifest.id.trim();
    if (!id) {
      throw new Error("Provider UI plugin id is required");
    }
    if (seen.has(id)) {
      throw new Error(`Duplicate provider UI plugin: ${id}`);
    }
    seen.add(id);
  }
}
