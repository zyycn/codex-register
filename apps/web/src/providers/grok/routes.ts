import type { RouteRecordRaw } from "vue-router";

export const grokRoutes: RouteRecordRaw[] = [
  {
    path: "providers/grok",
    component: () => import("./shared/GrokWorkspaceLayout.vue"),
    // 默认进入「注册并 OAuth」——操作路径上最常见的新建账号起点
    redirect: { name: "grok-full" },
    children: [
      {
        path: "full",
        name: "grok-full",
        component: () => import("./registration/GrokFullPage.vue"),
      },
      {
        path: "oauth",
        name: "grok-oauth",
        component: () => import("./registration/GrokOAuthPage.vue"),
      },
      {
        path: "stages",
        name: "grok-stages",
        component: () => import("./stages/GrokStagesPage.vue"),
      },
      {
        path: "accounts",
        name: "grok-accounts",
        component: () => import("./accounts/GrokAccountsPage.vue"),
      },
      {
        path: "delivery",
        name: "grok-delivery",
        component: () => import("./delivery/GrokDeliveryPage.vue"),
      },
      {
        path: "mailboxes",
        name: "grok-mailboxes",
        component: () => import("./resources/GrokMailboxesPage.vue"),
      },
      {
        path: "settings",
        name: "grok-settings",
        component: () => import("./settings/GrokSettingsPage.vue"),
      },
    ],
  },
];
