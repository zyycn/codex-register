<script setup lang="ts">
import { computed } from "vue";

import AppIcon from "../AppIcon.vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    message?: string;
    variant?: "success" | "error" | "info" | "warning";
    position?: "top-right" | "bottom-right";
  }>(),
  {
    variant: "success",
    position: "top-right",
  },
);

const emit = defineEmits<{
  close: [];
}>();

const positionStyle = computed(() => {
  if (props.position === "bottom-right") {
    return {
      right: "calc(env(safe-area-inset-right, 0px) + 0.75rem)",
      bottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)",
    };
  }

  return {
    right: "calc(env(safe-area-inset-right, 0px) + 0.75rem)",
    top: "calc(env(safe-area-inset-top, 0px) + 0.75rem)",
  };
});

const toneClass = computed(() => {
  if (props.variant === "error") {
    return "text-danger";
  }
  if (props.variant === "warning") {
    return "text-warning";
  }
  if (props.variant === "info") {
    return "text-info";
  }
  return "text-success";
});

const badgeClass = computed(() => {
  if (props.variant === "error") {
    return "bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)]";
  }
  if (props.variant === "warning") {
    return "bg-[color-mix(in_srgb,var(--ui-warning)_12%,transparent)]";
  }
  if (props.variant === "info") {
    return "bg-[color-mix(in_srgb,var(--ui-info)_12%,transparent)]";
  }
  return "bg-[color-mix(in_srgb,var(--ui-success)_12%,transparent)]";
});

const iconName = computed(() => {
  if (props.variant === "error") {
    return "icon-[mdi--close]";
  }
  if (props.variant === "warning") {
    return "icon-[mdi--alert]";
  }
  if (props.variant === "info") {
    return "icon-[mdi--information]";
  }
  return "icon-[mdi--check]";
});

const liveRole = computed(() => props.variant === "error" ? "alert" : "status");
const livePoliteness = computed(() => props.variant === "error" ? "assertive" : "polite");
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-150"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-150"
      leave-to-class="opacity-0"
    >
      <div v-if="props.open" class="pointer-events-none fixed z-50" :style="positionStyle">
        <div
          :class="[
            'pointer-events-auto relative w-[min(92vw,22rem)] overflow-hidden rounded-(--ui-radius-lg) bg-surface px-3 py-3 shadow-ui-float',
          ]"
          :role="liveRole"
          :aria-live="livePoliteness"
          aria-atomic="true"
        >
          <div class="flex items-start gap-3 pt-1">
            <span :class="['mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-[14px] shadow-ui-soft', badgeClass, toneClass]">
              <AppIcon :name="iconName" :size="16" />
            </span>
            <div class="min-w-0 flex-1 space-y-1">
              <div class="font-semibold text-foreground">{{ props.title }}</div>
              <div v-if="props.message" class="leading-5 text-foreground-muted">
                {{ props.message }}
              </div>
            </div>
            <button
              type="button"
              class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-(--ui-radius-sm) bg-control text-foreground-muted shadow-ui-soft transition-[color,background-color,box-shadow] duration-150 hover:bg-control-hover hover:text-foreground hover:shadow-ui-raised active:shadow-ui-pressed"
              aria-label="关闭通知"
              title="关闭通知"
              @click="emit('close')"
            >
              <AppIcon name="icon-[mdi--close]" :size="14" />
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
