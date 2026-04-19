<script setup lang="ts">
import { computed } from "vue";

const model = defineModel<string>({ default: "" });

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
    size?: "sm" | "md";
  }>(),
  {
    disabled: false,
    size: "sm",
  },
);

const sizeClass = computed(() =>
  props.size === "md"
    ? "px-3 py-1.5 pr-10 text-sm"
    : "px-3 py-1.5 pr-10 text-xs",
);

const inputClass = computed(() => [
  "base-time-input w-full min-h-9 rounded-(--ui-radius-sm) ui-control-input text-(--ui-text) outline-hidden",
  sizeClass.value,
  props.disabled ? "cursor-not-allowed opacity-60" : "",
]);
</script>

<template>
  <div class="relative">
    <input
      v-model="model"
      type="time"
      :disabled="props.disabled"
      :class="inputClass"
    />
    <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-(--ui-text-muted)">
      <svg viewBox="0 0 20 20" aria-hidden="true" class="h-4 w-4 fill-current">
        <path d="M10 2.5a7.5 7.5 0 1 0 7.5 7.5A7.51 7.51 0 0 0 10 2.5Zm0 13.5a6 6 0 1 1 6-6 6 6 0 0 1-6 6Zm.75-9H9.25v3.44l2.82 1.88.83-1.25-2.15-1.43Z" />
      </svg>
    </span>
  </div>
</template>

<style scoped>
.base-time-input {
  appearance: none;
}

.base-time-input::-webkit-calendar-picker-indicator {
  opacity: 0;
  cursor: pointer;
}

.base-time-input::-webkit-datetime-edit,
.base-time-input::-webkit-datetime-edit-fields-wrapper,
.base-time-input::-webkit-datetime-edit-text,
.base-time-input::-webkit-datetime-edit-hour-field,
.base-time-input::-webkit-datetime-edit-minute-field {
  color: inherit;
}
</style>
