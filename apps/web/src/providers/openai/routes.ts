import type { RouteRecordRaw } from "vue-router";

export const openAiRoutes: RouteRecordRaw[] = [
  {
    path: "providers/openai",
    component: () => import("./shared/OpenAiWorkspaceLayout.vue"),
    redirect: { name: "openai-codex-oauth" },
    children: [
      {
        path: "codex-oauth",
        name: "openai-codex-oauth",
        component: () => import("./registration/OpenAiFlowPage.vue"),
      },
      {
        path: "stages",
        name: "openai-stages",
        component: () => import("./stages/OpenAiStagesPage.vue"),
      },
      {
        path: "mailboxes",
        name: "openai-mailboxes",
        component: () => import("./resources/OpenAiMailboxesPage.vue"),
      },
      {
        path: "settings",
        name: "openai-settings",
        component: () => import("./settings/OpenAiSettingsPage.vue"),
      },
      {
        path: "delivery",
        name: "openai-delivery",
        component: () => import("./delivery/OpenAiDeliveryPage.vue"),
      },
    ],
  },
];
