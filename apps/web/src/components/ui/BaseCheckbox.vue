<script setup lang="ts">
import { computed } from "vue";

const model = defineModel<boolean>({ default: false });

const props = withDefaults(
  defineProps<{
    label?: string;
    disabled?: boolean;
    bare?: boolean;
  }>(),
  {
    label: "",
    disabled: false,
    bare: false,
  },
);

const shellClass = computed(() => [
  "inline-flex max-w-full min-w-0 self-start items-center text-sm text-(--ui-text)",
  props.bare ? "gap-0 p-0" : "gap-3 rounded-(--ui-radius-sm) ui-control-sunken pl-3 pr-4 py-2",
  props.disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
]);

const boxClass = computed(() => [
  "flex h-5 w-5 items-center justify-center rounded-[10px] border transition duration-200",
  model.value
    ? "border-(--ui-border-strong) bg-[linear-gradient(135deg,var(--ui-primary-start),var(--ui-primary-end))] text-white shadow-(--ui-shadow-soft)"
    : props.bare
      ? "border-(--ui-border-strong) bg-transparent text-transparent"
      : "ui-control-sunken border-(--ui-border) text-transparent",
]);
</script>

<template>
  <label :class="shellClass">
    <input v-model="model" type="checkbox" class="sr-only" :disabled="props.disabled" />
    <span :class="boxClass" aria-hidden="true">
      <svg viewBox="0 0 20 20" class="h-3.5 w-3.5 fill-current">
        <path d="m7.9 13.4-3.3-3.3-1.4 1.4 4.7 4.7L17 7l-1.4-1.4z" />
      </svg>
    </span>
    <span v-if="props.label || $slots.default" class="min-w-0 leading-none">
      <slot>{{ props.label }}</slot>
    </span>
  </label>
</template>
