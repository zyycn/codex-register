<script setup lang="ts">
import { computed } from "vue";

const model = defineModel<string | number | null>({ default: "" });

const props = withDefaults(
  defineProps<{
    type?: string;
    placeholder?: string;
    disabled?: boolean;
    size?: "sm" | "md";
  }>(),
  {
    type: "text",
    placeholder: "",
    disabled: false,
    size: "sm",
  },
);

const sizeClass = computed(() =>
  props.size === "md"
    ? "px-3 py-1.5 text-sm"
    : "px-3 py-1.5 text-xs",
);

const baseClass = computed(
  () =>
    `w-full min-h-9 rounded-(--ui-radius-sm) ui-control-input ${sizeClass.value} text-(--ui-text) outline-hidden placeholder:text-(--ui-text-faint)`,
);
</script>

<template>
  <input
    v-model="model"
    :type="props.type"
    :placeholder="props.placeholder"
    :disabled="props.disabled"
    :class="[baseClass, props.disabled ? 'cursor-not-allowed opacity-60' : '']"
  />
</template>
