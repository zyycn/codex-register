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
    ],
  },
];
