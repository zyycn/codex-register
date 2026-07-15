<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    variant?: "primary" | "danger" | "ghost" | "outline";
    size?: "sm" | "md" | "lg";
    full?: boolean;
    active?: boolean;
    type?: "button" | "submit" | "reset";
    disabled?: boolean;
    loading?: boolean;
    iconOnly?: boolean;
  }>(),
  {
    variant: "ghost",
    size: "md",
    full: false,
    active: false,
    type: "button",
    disabled: false,
    loading: false,
    iconOnly: false,
  },
);

const isDisabled = computed(() => props.disabled || props.loading);

const sizeClass = computed(() =>
  props.size === "sm"
    ? props.iconOnly ? "h-8.5 w-8.5 p-0 text-xs" : "h-8.5 px-2.5 text-xs"
    : props.size === "lg"
      ? props.iconOnly ? "h-11 w-11 p-0 text-sm" : "h-11 px-4 text-sm"
      : props.iconOnly ? "h-10 w-10 p-0 text-[13px]" : "h-10 px-3 text-[13px]",
);

const variantClass = computed(() => {
  if (props.variant === "primary") {
    return "bg-primary text-on-primary shadow-ui-raised hover:shadow-ui-float active:shadow-ui-pressed";
  }
  if (props.variant === "danger") {
    return "bg-danger text-on-primary shadow-ui-raised hover:shadow-ui-float active:shadow-ui-pressed";
  }
  if (props.variant === "outline") {
    return props.active
      ? "bg-control-active text-foreground shadow-ui-inset"
      : "bg-control text-foreground-soft shadow-ui-soft hover:bg-control-hover hover:text-foreground hover:shadow-ui-raised active:shadow-ui-pressed";
  }
  return props.active
    ? "bg-control text-foreground shadow-ui-inset"
    : "bg-control text-foreground-soft shadow-ui-soft hover:bg-control-hover hover:text-foreground hover:shadow-ui-raised active:shadow-ui-pressed";
});
</script>

<template>
  <button
    :type="props.type"
    :disabled="isDisabled"
    :aria-busy="props.loading"
    class="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-(--ui-radius-sm) font-semibold transition-[color,background-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color-mix(in_srgb,var(--ui-primary-end)_45%,transparent)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-55 [@media(pointer:coarse)]:min-h-11"
    :class="[
      sizeClass,
      variantClass,
      props.full ? 'w-full' : '',
    ]"
  >
    <span v-if="props.loading" class="icon-[mdi--loading] animate-spin text-[1em]" aria-hidden="true" />
    <slot />
  </button>
</template>
