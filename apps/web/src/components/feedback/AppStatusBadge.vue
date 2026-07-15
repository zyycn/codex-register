<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(defineProps<{
  tone?: "neutral" | "info" | "success" | "warning" | "danger";
  dot?: boolean;
  mono?: boolean;
}>(), {
  tone: "neutral",
  dot: false,
  mono: false,
});

const toneClass = computed(() => ({
  neutral: "bg-control-active text-foreground-muted shadow-ui-inset",
  info: "bg-[color-mix(in_srgb,var(--ui-info)_10%,var(--ui-surface))] text-info shadow-ui-soft",
  success: "bg-[color-mix(in_srgb,var(--ui-success)_10%,var(--ui-surface))] text-success shadow-ui-soft",
  warning: "bg-[color-mix(in_srgb,var(--ui-warning)_10%,var(--ui-surface))] text-warning shadow-ui-soft",
  danger: "bg-[color-mix(in_srgb,var(--ui-danger)_10%,var(--ui-surface))] text-danger shadow-ui-soft",
}[props.tone]));
</script>

<template>
  <span
    class="inline-flex min-h-5.5 max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] leading-4 font-bold whitespace-nowrap"
    :class="[
      toneClass,
      { 'font-mono tabular-nums': props.mono },
    ]"
  >
    <span v-if="props.dot" class="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
    <slot />
  </span>
</template>
