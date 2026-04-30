import { createRouter, createWebHistory } from "vue-router";
import NProgress from "nprogress";
import { useAuthStore } from "@/stores/auth";
import { appRoutes } from "./routes";

NProgress.configure({
  minimum: 0.12,
  showSpinner: false,
  trickleSpeed: 120,
});

const router = createRouter({
  history: createWebHistory(),
  routes: appRoutes,
});

router.beforeEach((to, from) => {
  if (to.fullPath !== from.fullPath) {
    NProgress.start();
  }

  const auth = useAuthStore();
  if (to.path !== "/login" && !auth.token) {
    return "/login";
  }
  if (to.path === "/login" && auth.token) {
    return "/";
  }
  return true;
});

router.afterEach(() => {
  NProgress.done();
});

router.onError(() => {
  NProgress.done();
});

export default router;
