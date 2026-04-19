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
  }>(),
  {
    variant: "ghost",
    size: "md",
    full: false,
    active: false,
    as: "button",
    type: "button",
    disabled: false,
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
</script>

<template>
  <component
    :is="props.as"
    :to="props.to"
    :href="props.href"
    :type="props.as === 'button' ? props.type : undefined"
    :disabled="props.disabled"
    :class="[
      base,
      sizeClass,
      variantClass,
      props.full ? 'w-full' : '',
      props.disabled ? 'cursor-not-allowed opacity-60' : '',
      props.active && props.variant !== 'outline' ? 'ui-control-pressed' : '',
    ]"
  >
    <slot />
  </component>
</template>
