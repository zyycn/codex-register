<script setup lang="ts">
import { nextTick, onMounted, useTemplateRef, watch } from "vue";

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
    size: "md",
    rows: 1,
    autoGrow: true,
  },
);

const textareaRef = useTemplateRef<HTMLTextAreaElement>("textarea");

function resize(): void {
  if (!props.autoGrow) {
    return;
  }
  const textarea = textareaRef.value;
  if (!textarea) {
    return;
  }
  textarea.style.height = "auto";
  const nextHeight = Math.min(textarea.scrollHeight, 320);
  textarea.style.height = `${nextHeight}px`;
  textarea.style.overflowY = textarea.scrollHeight > nextHeight ? "auto" : "hidden";
}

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
    ref="textarea"
    v-model="model"
    :rows="props.rows"
    :placeholder="props.placeholder"
    :disabled="props.disabled"
    class="w-full min-w-0 rounded-(--ui-radius-sm) bg-control text-foreground shadow-ui-inset outline-none transition-[background-color,box-shadow] duration-150 placeholder:text-foreground-faint enabled:hover:bg-control-hover focus:bg-surface-raised focus:shadow-ui-input-active disabled:cursor-not-allowed disabled:opacity-55"
    :class="[
      props.size === 'md'
        ? 'min-h-10 px-3 py-2 text-sm leading-5'
        : 'min-h-8.5 px-2.5 py-1.5 text-[13px] leading-5',
      props.autoGrow ? 'resize-none' : 'resize-y',
    ]"
    @input="resize"
  ></textarea>
</template>
