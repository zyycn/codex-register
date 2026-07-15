<script setup lang="ts">
import { computed } from "vue";

import AppIcon from "../AppIcon.vue";

const props = withDefaults(defineProps<{
  tone?: "info" | "success" | "warning" | "danger";
  title?: string;
}>(), {
  tone: "info",
  title: "",
});

const icon = computed(() => ({
  info: "icon-[mdi--information-outline]",
  success: "icon-[mdi--check-circle-outline]",
  warning: "icon-[mdi--alert-outline]",
  danger: "icon-[mdi--alert-circle-outline]",
}[props.tone]));

const toneClass = computed(() => ({
  info: "bg-[color-mix(in_srgb,var(--ui-info)_7%,var(--ui-surface))] text-info",
  success: "bg-[color-mix(in_srgb,var(--ui-success)_7%,var(--ui-surface))] text-success",
  warning: "bg-[color-mix(in_srgb,var(--ui-warning)_7%,var(--ui-surface))] text-warning",
  danger: "bg-[color-mix(in_srgb,var(--ui-danger)_7%,var(--ui-surface))] text-danger",
}[props.tone]));
</script>

<template>
  <div
    class="flex min-w-0 items-start gap-2.5 rounded-(--ui-radius-md) px-3.5 py-3 text-[13px] leading-5 shadow-ui-soft"
    :class="toneClass"
    :role="props.tone === 'danger' ? 'alert' : 'status'"
  >
    <AppIcon class="mt-px shrink-0" :name="icon" :size="17" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <strong v-if="props.title" class="mb-0.5 block text-foreground">{{ props.title }}</strong>
      <div class="text-foreground-soft"><slot /></div>
    </div>
    <div v-if="$slots.actions" class="flex shrink-0 items-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
