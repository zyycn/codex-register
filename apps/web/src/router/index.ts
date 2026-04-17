import { createRouter, createWebHistory } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { appRoutes } from "./routes";

const router = createRouter({
  history: createWebHistory(),
  routes: appRoutes,
});

router.beforeEach((to) => {
  const auth = useAuthStore();
  if (to.path !== "/login" && !auth.token) {
    return "/login";
  }
  if (to.path === "/login" && auth.token) {
    return "/";
  }
  return true;
});

export default router;
