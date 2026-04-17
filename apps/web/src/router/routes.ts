import type { RouteRecordRaw } from "vue-router";

export const appRoutes: RouteRecordRaw[] = [
  {
    path: "/login",
    name: "login",
    component: () => import("@/views/login/index.vue"),
  },
  {
    path: "/",
    component: () => import("@/layout/index.vue"),
    children: [
      {
        path: "",
        name: "dashboard",
        component: () => import("@/views/dashboard/index.vue"),
      },
      {
        path: "settings",
        name: "settings",
        component: () => import("@/views/settings/index.vue"),
      },
      {
        path: "resources",
        name: "resources",
        component: () => import("@/views/resources/index.vue"),
      },
      {
        path: "accounts",
        name: "accounts",
        component: () => import("@/views/accounts/index.vue"),
      },
      {
        path: "runs",
        name: "runs",
        component: () => import("@/views/runs/index.vue"),
      },
    ],
  },
];
