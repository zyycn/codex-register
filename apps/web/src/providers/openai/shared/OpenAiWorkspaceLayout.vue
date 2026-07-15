<script setup lang="ts">
import { RouterView } from "vue-router";

import AppPageFrame from "@/components/page/AppPageFrame.vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
</script>

<template>
  <AppPageFrame>
    <template #header>
      <AppPageHeader
        eyebrow="OpenAI 工作区"
        title="OpenAI 自动化"
        description="注册 OpenAI 账号并完成 Codex OAuth 授权。运行中的浏览器和日志统一在工作台查看。"
      />
    </template>

    <RouterView />
  </AppPageFrame>
</template>
