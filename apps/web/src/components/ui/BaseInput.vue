<script setup lang="ts">
import { computed, shallowRef, useAttrs } from "vue";
import AppIcon from "@/components/AppIcon.vue";

defineOptions({ inheritAttrs: false });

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
    size: "md",
  },
);

const passwordVisible = shallowRef(false);
const attrs = useAttrs();

const inputAttrs = computed(() => Object.fromEntries(
  Object.entries(attrs).filter(([key]) => key !== "class" && key !== "style"),
));

const isPasswordInput = computed(() => props.type === "password");

const resolvedType = computed(() =>
  isPasswordInput.value && passwordVisible.value ? "text" : props.type,
);

const inputClass = computed(() => [
  props.size === "md"
    ? "h-10 px-3 text-sm"
    : "h-8.5 px-2.5 text-[13px]",
  isPasswordInput.value ? "pr-11" : "",
]);

const visibilityIcon = computed(() =>
  passwordVisible.value ? "icon-[mdi--eye-off-outline]" : "icon-[mdi--eye-outline]",
);

const visibilityLabel = computed(() =>
  passwordVisible.value ? "隐藏密码" : "显示密码",
);

function togglePasswordVisibility(): void {
  if (props.disabled) {
    return;
  }
  passwordVisible.value = !passwordVisible.value;
}
</script>

<template>
  <div class="relative w-full" :class="$attrs.class" :style="$attrs.style">
    <input
      v-bind="inputAttrs"
      v-model="model"
      :type="resolvedType"
      :placeholder="props.placeholder"
      :disabled="props.disabled"
      class="w-full rounded-(--ui-radius-sm) bg-control text-foreground shadow-ui-inset outline-none transition-[background-color,box-shadow] duration-150 placeholder:text-foreground-faint enabled:hover:bg-control-hover focus:bg-surface-raised focus:shadow-ui-input-active disabled:cursor-not-allowed disabled:opacity-55"
      :class="inputClass"
    />
    <button
      v-if="isPasswordInput"
      type="button"
      :disabled="props.disabled"
      class="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg bg-transparent text-foreground-muted transition-colors duration-150 hover:bg-control-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
      :aria-label="visibilityLabel"
      :aria-pressed="passwordVisible"
      :title="visibilityLabel"
      @click="togglePasswordVisibility"
    >
      <AppIcon :name="visibilityIcon" :size="16" />
    </button>
  </div>
</template>
