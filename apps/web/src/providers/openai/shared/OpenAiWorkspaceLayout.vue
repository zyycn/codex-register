<script setup lang="ts">
import { computed } from "vue";
import { RouterView, useRoute } from "vue-router";

import AppPageFrame from "@/components/page/AppPageFrame.vue";
import ProviderWorkspaceHeader from "@/components/provider/ProviderWorkspaceHeader.vue";
import { openAiManifest } from "../manifest";
import { openAiWorkspaceNavigation } from "../navigation";

const route = useRoute();
const fillRoutes = new Set(["openai-delivery", "openai-mailboxes", "openai-stages"]);
const contentMode = computed(() =>
  fillRoutes.has(String(route.name))
  || (route.name === "openai-settings" && route.query.section === "nodeProxy")
    ? "fill"
    : "scroll",
);
</script>

<template>
  <AppPageFrame :content-mode="contentMode">
    <template #header>
      <ProviderWorkspaceHeader
        :label="openAiManifest.label"
        :icon="openAiManifest.icon"
        :navigation="openAiWorkspaceNavigation"
      />
    </template>

    <RouterView />
  </AppPageFrame>
</template>
