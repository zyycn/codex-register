import type { RouteRecordRaw } from "vue-router";

import { listProviderRoutes } from "@/app/providers/provider-registry";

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
        redirect: "/providers/openai/settings",
      },
      {
        path: "resources",
        redirect: "/providers/openai/mailboxes",
      },
      {
        path: "runs",
        name: "runs",
        component: () => import("@/views/runs/index.vue"),
      },
      ...listProviderRoutes(),
    ],
  },
];
