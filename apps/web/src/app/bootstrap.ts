import { createPinia } from "pinia";
import type { App as VueApp } from "vue";
import router from "@/router";
import { useThemeStore } from "@/stores/theme";

export function bootstrapApp(app: VueApp): void {
  const pinia = createPinia();
  app.use(pinia);
  app.use(router);
  useThemeStore(pinia).init();
}
