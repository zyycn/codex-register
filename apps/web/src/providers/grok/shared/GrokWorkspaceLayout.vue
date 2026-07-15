<script setup lang="ts">
import { computed } from "vue";
import { RouterView, useRoute } from "vue-router";

import AppPageFrame from "@/components/page/AppPageFrame.vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import AppWorkspaceNav from "@/components/page/AppWorkspaceNav.vue";
import { grokWorkspaceNavigation } from "./navigation";

const route = useRoute();
const contentMode = computed(() =>
  route.name === "grok-accounts" || route.name === "grok-delivery" ? "fill" : "scroll",
);
</script>

<template>
  <AppPageFrame :content-mode="contentMode">
    <template #header>
      <AppPageHeader
        eyebrow="Grok 工作区"
        title="Grok 自动化"
        description="创建账号、为已有账号授权，并管理与交付 OAuth 凭据。运行中的浏览器和日志统一在工作台查看。"
      />
      <AppWorkspaceNav :items="grokWorkspaceNavigation" aria-label="Grok 工作区" />
    </template>

    <RouterView />
  </AppPageFrame>
</template>
