<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import AppIcon from "../AppIcon.vue";
import AppSection from "../page/AppSection.vue";
import AppInlineAlert from "./AppInlineAlert.vue";

const props = withDefaults(defineProps<{
  id?: string;
  kind?: string;
  error?: string;
  title?: string;
}>(), {
  id: "",
  kind: "",
  error: "",
  title: "任务已进入执行队列",
});

const runsPath = computed(() => ({
  path: "/runs",
  query: { search: props.id },
}));
</script>

<template>
  <AppSection v-if="props.id || props.error" padding="compact">
    <AppInlineAlert v-if="props.error" tone="danger" title="任务创建失败">
      {{ props.error }}
    </AppInlineAlert>
    <div v-else class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-3">
        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-[color-mix(in_srgb,var(--ui-success)_12%,var(--ui-surface))] text-success shadow-ui-soft">
          <AppIcon name="icon-[mdi--check-circle-outline]" :size="17" aria-hidden="true" />
        </span>
        <div class="min-w-0">
          <div class="text-sm font-semibold text-foreground">{{ props.title }}</div>
          <div class="mt-1 truncate font-mono text-xs tabular-nums text-foreground-muted" :title="props.id">
            {{ props.kind }} {{ props.id }}
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <RouterLink class="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline" to="/">
          去工作台观察
          <AppIcon name="icon-[mdi--arrow-right]" :size="15" aria-hidden="true" />
        </RouterLink>
        <RouterLink class="inline-flex min-h-9 items-center text-[13px] text-foreground-muted hover:text-foreground hover:underline" :to="runsPath">
          查看运行档案
        </RouterLink>
      </div>
    </div>
  </AppSection>
</template>
