<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    variant?: "light" | "dark";
    padding?: "none" | "sm" | "md" | "lg" | "xl";
  }>(),
  {
    variant: "light",
    padding: "md",
  },
);

const paddingClassMap = {
  none: "p-0",
  sm: "p-2",
  md: "p-3",
  lg: "p-5",
  xl: "p-8",
} as const;

const backgroundClass = computed(() => "ui-surface-inset");

const paddingClass = computed(() => paddingClassMap[props.padding]);

const baseClass = computed(
  () =>
    `rounded-(--ui-radius-md) ${backgroundClass.value} ${paddingClass.value} text-(--ui-text)`,
);
</script>

<template>
  <div :class="baseClass">
    <slot />
  </div>
</template>
