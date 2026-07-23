<script setup lang="ts">
import { computed } from "vue";
import { RouterView, useRoute } from "vue-router";

import AppPageFrame from "@/components/page/AppPageFrame.vue";
import ProviderWorkspaceHeader from "@/components/provider/ProviderWorkspaceHeader.vue";
import { grokManifest } from "../manifest";
import { grokWorkspaceNavigation } from "./navigation";

const route = useRoute();
const fillRoutes = new Set(["grok-accounts", "grok-delivery", "grok-mailboxes", "grok-stages"]);
const contentMode = computed(() =>
  fillRoutes.has(String(route.name))
  || (route.name === "grok-settings" && route.query.section === "nodeProxy")
    ? "fill"
    : "scroll",
);
</script>

<template>
  <AppPageFrame :content-mode="contentMode">
    <template #header>
      <ProviderWorkspaceHeader
        :label="grokManifest.label"
        :icon="grokManifest.icon"
        :navigation="grokWorkspaceNavigation"
      />
    </template>

    <RouterView />
  </AppPageFrame>
</template>
