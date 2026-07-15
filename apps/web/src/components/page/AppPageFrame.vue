<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";

import BaseScrollbar from "@/components/ui/BaseScrollbar.vue";

const route = useRoute();
const scrollbar = useTemplateRef<InstanceType<typeof BaseScrollbar>>("scrollbar");
const props = withDefaults(defineProps<{
  contentMode?: "scroll" | "fill";
}>(), {
  contentMode: "scroll",
});

const viewClass = computed(() => props.contentMode === "fill"
  ? "flex h-full min-h-0 min-w-0 flex-col px-6 pt-2 pb-6"
  : "flex min-h-full min-w-0 flex-col px-6 pt-2 pb-6");

const contentClass = computed(() => props.contentMode === "fill"
  ? "flex h-full min-h-0 min-w-0 flex-col gap-3.5"
  : "flex min-h-full min-w-0 flex-col gap-3.5");

watch(
  () => route.fullPath,
  async () => {
    await nextTick();
    await scrollbar.value?.scrollToTop();
  },
  { flush: "post" },
);
</script>

<template>
  <div class="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-canvas text-foreground">
    <div class="grid shrink-0 gap-3 bg-canvas px-6 pb-3.5">
      <slot name="header" />
    </div>

    <BaseScrollbar
      ref="scrollbar"
      class="min-h-0 flex-1 bg-canvas"
      track-inset="default"
      :view-class="viewClass"
    >
      <div :class="contentClass">
        <slot />
      </div>
    </BaseScrollbar>
  </div>
</template>
