<script setup lang="ts">
import { computed, useAttrs, useId } from "vue";

defineOptions({ inheritAttrs: false });

const model = defineModel<boolean>({ default: false });
const attrs = useAttrs();
const generatedId = useId();

const props = withDefaults(
  defineProps<{
    label?: string;
    disabled?: boolean;
    bare?: boolean;
    field?: boolean;
  }>(),
  {
    label: "",
    disabled: false,
    bare: false,
    field: false,
  },
);

const shellClass = computed(() => [
  "inline-flex max-w-full min-w-0 self-start items-center text-foreground",
  props.bare
    ? "min-h-6 min-w-6 justify-center gap-0 p-1"
    : props.field
      ? "h-10 w-full justify-start gap-2 rounded-(--ui-radius-sm) bg-control px-3 shadow-ui-inset"
      : "min-h-8 gap-2 rounded-(--ui-radius-sm) bg-control px-2.5 py-1.5 shadow-ui-soft",
  props.disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
]);

const isInvalid = computed(() => attrs["aria-invalid"] === true || attrs["aria-invalid"] === "true");

const boxClass = computed(() => [
  "flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] transition-[color,background-color,box-shadow] duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--ui-primary-end)",
  model.value
    ? "bg-primary text-on-primary shadow-ui-soft"
    : "bg-control text-transparent shadow-ui-inset",
  isInvalid.value ? "text-danger peer-focus-visible:outline-(--ui-danger)" : "",
]);

const inputAttrs = computed(() => Object.fromEntries(
  Object.entries(attrs).filter(([key]) => key !== "class" && key !== "style" && key !== "id"),
));

const inputId = computed(() => typeof attrs.id === "string" && attrs.id ? attrs.id : generatedId);
</script>

<template>
  <label :for="inputId" :class="[$attrs.class, shellClass]" :style="$attrs.style">
    <input
      v-bind="inputAttrs"
      :id="inputId"
      v-model="model"
      type="checkbox"
      class="peer sr-only"
      :disabled="props.disabled"
    />
    <span :class="boxClass" aria-hidden="true">
      <svg viewBox="0 0 20 20" class="h-3.5 w-3.5 fill-current">
        <path d="m7.9 13.4-3.3-3.3-1.4 1.4 4.7 4.7L17 7l-1.4-1.4z" />
      </svg>
    </span>
    <span v-if="props.label || $slots.default" class="min-w-0 leading-5">
      <slot>{{ props.label }}</slot>
    </span>
  </label>
</template>
