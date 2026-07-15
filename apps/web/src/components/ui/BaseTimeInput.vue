<script setup lang="ts">
import { computed, useAttrs } from "vue";

defineOptions({ inheritAttrs: false });

const model = defineModel<string>({ default: "" });
const attrs = useAttrs();

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
    size?: "sm" | "md";
  }>(),
  {
    disabled: false,
    size: "md",
  },
);

const sizeClass = computed(() =>
  props.size === "md"
    ? "h-10 px-3 pr-9"
    : "h-8.5 px-2.5 pr-9",
);

const inputClass = computed(() => [
  "base-time-input w-full rounded-(--ui-radius-sm) bg-control font-mono text-[13px] tabular-nums text-foreground shadow-ui-inset outline-none transition-[background-color,box-shadow] duration-150 hover:bg-control-hover focus:bg-surface-raised focus:shadow-ui-input-active",
  sizeClass.value,
  props.disabled ? "cursor-not-allowed opacity-60" : "",
]);

const inputAttrs = computed(() => Object.fromEntries(
  Object.entries(attrs).filter(([key]) => key !== "class" && key !== "style"),
));
</script>

<template>
  <div class="relative" :class="$attrs.class" :style="$attrs.style">
    <input
      v-bind="inputAttrs"
      v-model="model"
      type="time"
      :disabled="props.disabled"
      :class="inputClass"
    />
    <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-foreground-muted">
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
