<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";

const model = defineModel<string | null>({ default: "" });

const props = withDefaults(
  defineProps<{
    placeholder?: string;
    disabled?: boolean;
    size?: "sm" | "md";
    rows?: number;
    autoGrow?: boolean;
  }>(),
  {
    placeholder: "",
    disabled: false,
    size: "sm",
    rows: 1,
    autoGrow: true,
  },
);

const textareaRef = ref<HTMLTextAreaElement | null>(null);

const sizeClass = computed(() =>
  props.size === "md"
    ? "px-3 py-1.5 text-sm"
    : "px-3 py-1.5 text-xs",
);

const baseClass = computed(
  () =>
    `w-full min-h-9 rounded-(--ui-radius-sm) ui-control-input ${sizeClass.value} text-(--ui-text) outline-hidden placeholder:text-(--ui-text-faint)`,
);

const resize = () => {
  if (!props.autoGrow) {
    return;
  }
  const textarea = textareaRef.value;
  if (!textarea) {
    return;
  }
  textarea.style.height = "auto";
  textarea.style.height = `${textarea.scrollHeight}px`;
};

watch(
  model,
  async () => {
    await nextTick();
    resize();
  },
  { flush: "post" },
);

onMounted(async () => {
  await nextTick();
  resize();
});
</script>

<template>
  <textarea
    ref="textareaRef"
    v-model="model"
    :rows="props.rows"
    :placeholder="props.placeholder"
    :disabled="props.disabled"
    :class="[baseClass, props.autoGrow ? 'overflow-hidden' : 'resize-y', props.disabled ? 'cursor-not-allowed opacity-60' : '']"
    @input="resize"
  ></textarea>
</template>
