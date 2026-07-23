<script setup lang="ts">
import { shallowRef } from "vue";

import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";
import ProviderRunStages from "@/components/provider/ProviderRunStages.vue";

const flow = shallowRef<"full" | "oauth-only">("full");
const flowOptions = [
  { label: "注册与授权", value: "full" },
  { label: "账号授权", value: "oauth-only" },
] as const;
</script>

<template>
  <ProviderRunStages provider-id="grok" :provider-flow="flow">
    <template #controls>
      <AppSegmentedControl
        v-model="flow"
        :items="flowOptions"
        aria-label="Grok 阶段流程"
        show-icons
      />
    </template>
  </ProviderRunStages>
</template>
