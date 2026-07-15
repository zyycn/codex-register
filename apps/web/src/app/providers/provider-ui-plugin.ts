import type { RouteRecordRaw } from "vue-router";

export interface ProviderNavigationItem {
  label: string;
  to: string;
  icon: string;
}

export interface ProviderUiManifest {
  id: string;
  label: string;
  description: string;
  icon: string;
  order: number;
  capabilities: {
    flows: string[];
    accountInventory: boolean;
    deliveries: string[];
  };
}

export interface ProviderUiPlugin {
  manifest: ProviderUiManifest;
  routes: RouteRecordRaw[];
  navigation: ProviderNavigationItem[];
}

export function defineProviderUiPlugin(plugin: ProviderUiPlugin): ProviderUiPlugin {
  return plugin;
}
