import { createPinia } from "pinia";
import type { App as VueApp } from "vue";
import NProgress from "nprogress";
import router from "@/router";
import { useThemeStore } from "@/stores/theme";

export async function bootstrapApp(app: VueApp): Promise<void> {
  NProgress.start();
  const pinia = createPinia();
  app.use(pinia);
  app.use(router);
  useThemeStore(pinia).init();
  try {
    await router.isReady();
  } finally {
    NProgress.done();
  }
}
