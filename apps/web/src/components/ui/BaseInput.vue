<script setup lang="ts">
import { computed, shallowRef } from "vue";
import AppIcon from "@/components/AppIcon.vue";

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

const passwordVisible = shallowRef(false);

const isPasswordInput = computed(() => props.type === "password");

const resolvedType = computed(() =>
  isPasswordInput.value && passwordVisible.value ? "text" : props.type,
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

const inputClass = computed(() => [
  baseClass.value,
  isPasswordInput.value ? "pr-10" : "",
  props.disabled ? "cursor-not-allowed opacity-60" : "",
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

function handleVisibilityKeydown(event: KeyboardEvent): void {
  if (event.key !== "Enter" && event.key !== " ") {
    return;
  }
  event.preventDefault();
  togglePasswordVisibility();
}
</script>

<template>
  <div class="relative w-full">
    <input
      v-model="model"
      :type="resolvedType"
      :placeholder="props.placeholder"
      :disabled="props.disabled"
      :class="inputClass"
    />
    <span
      v-if="isPasswordInput"
      role="button"
      :tabindex="props.disabled ? -1 : 0"
      class="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-(--ui-radius-sm) text-(--ui-text-muted) transition-colors duration-150 hover:bg-(--ui-control-hover) hover:text-(--ui-text)"
      :class="props.disabled ? 'pointer-events-none cursor-not-allowed opacity-50' : ''"
      :aria-label="visibilityLabel"
      :aria-pressed="passwordVisible"
      :title="visibilityLabel"
      @click="togglePasswordVisibility"
      @keydown="handleVisibilityKeydown"
    >
      <AppIcon :name="visibilityIcon" :size="16" />
    </span>
  </div>
</template>
