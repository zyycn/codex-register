<script setup lang="ts">
import type { Component } from "vue";
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    variant?: "primary" | "ghost" | "outline";
    size?: "sm" | "md" | "lg";
    full?: boolean;
    active?: boolean;
    as?: string | Component;
    to?: string;
    href?: string;
    type?: "button" | "submit" | "reset";
    disabled?: boolean;
    loading?: boolean;
  }>(),
  {
    variant: "ghost",
    size: "md",
    full: false,
    active: false,
    as: "button",
    type: "button",
    disabled: false,
    loading: false,
  },
);

const base =
  "inline-flex items-center justify-center gap-1.5 rounded-(--ui-radius-sm) border border-transparent cursor-pointer transition duration-200 ui-control-hoverable focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--ui-control-active)";
const sizeClass = computed(() =>
  props.size === "sm"
    ? "px-3 py-1.5 text-xs"
    : props.size === "lg"
      ? "px-5 py-3 text-sm"
      : "px-4 py-2 text-sm",
);

const variantClass = computed(() => {
  if (props.variant === "primary") {
    return "bg-[linear-gradient(135deg,var(--ui-primary-start),var(--ui-primary-end))] font-semibold text-white shadow-(--ui-shadow-raised) hover:-translate-y-0.5 active:shadow-(--ui-shadow-inset) active:translate-y-0";
  }
  if (props.variant === "outline") {
    return props.active
      ? "bg-(--ui-control-active) border-(--ui-border-strong) text-(--ui-text) shadow-none"
      : "bg-(--ui-control) border-(--ui-border) text-(--ui-text-soft) shadow-none hover:bg-(--ui-control-hover)";
  }
  return "ui-control text-(--ui-text-soft)";
});

const isDisabled = computed(() => props.disabled || props.loading);
</script>

<template>
  <component
    :is="props.as"
    :to="props.to"
    :href="props.href"
    :type="props.as === 'button' ? props.type : undefined"
    :disabled="isDisabled"
    :aria-busy="props.loading"
    :class="[
      base,
      sizeClass,
      variantClass,
      props.full ? 'w-full' : '',
      isDisabled ? 'cursor-not-allowed opacity-60' : '',
      props.active && props.variant !== 'outline' ? 'ui-control-pressed' : '',
    ]"
  >
    <span v-if="props.loading" class="base-button__spinner" aria-hidden="true" />
    <slot />
  </component>
</template>

<style scoped>
.base-button__spinner {
  width: 1em;
  height: 1em;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 999px;
  opacity: 0.8;
  animation: base-button-spin 760ms linear infinite;
}

@keyframes base-button-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
