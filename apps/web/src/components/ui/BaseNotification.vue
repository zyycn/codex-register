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
    return "text-(--ui-danger)";
  }
  if (props.variant === "warning") {
    return "text-(--ui-warning)";
  }
  if (props.variant === "info") {
    return "text-(--ui-info)";
  }
  return "text-(--ui-success)";
});

const accentClass = computed(() => {
  if (props.variant === "error") {
    return "bg-(--ui-danger)";
  }
  if (props.variant === "warning") {
    return "bg-(--ui-warning)";
  }
  if (props.variant === "info") {
    return "bg-(--ui-info)";
  }
  return "bg-(--ui-success)";
});

const badgeClass = computed(() => {
  if (props.variant === "error") {
    return "bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)]";
  }
  if (props.variant === "warning") {
    return "bg-[color:color-mix(in_srgb,var(--ui-warning)_12%,transparent)]";
  }
  if (props.variant === "info") {
    return "bg-[color:color-mix(in_srgb,var(--ui-info)_12%,transparent)]";
  }
  return "bg-[color:color-mix(in_srgb,var(--ui-success)_12%,transparent)]";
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
</script>

<template>
  <Teleport to="body">
    <Transition name="base-notification">
      <div v-if="props.open" class="pointer-events-none fixed z-50" :style="positionStyle">
        <div
          :class="[
            'pointer-events-auto relative w-[min(92vw,22rem)] overflow-hidden rounded-(--ui-radius-md) ui-surface px-3 py-3',
          ]"
          role="alert"
        >
          <div class="flex items-start gap-3 pt-1">
            <span :class="['mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-(--ui-radius-sm) ui-control shadow-(--ui-shadow-soft)', badgeClass, toneClass]">
              <AppIcon :name="iconName" :size="16" />
            </span>
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex items-center gap-2">
                <span :class="['h-2 w-2 rounded-full', accentClass]"></span>
                <div class="text-sm font-semibold text-(--ui-text)">{{ props.title }}</div>
              </div>
              <div v-if="props.message" class="text-xs leading-5 text-(--ui-text-muted)">
                {{ props.message }}
              </div>
            </div>
            <button
              type="button"
              class="ui-control ui-control-hoverable inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-(--ui-text-muted)"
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

<style scoped>
.base-notification-enter-active,
.base-notification-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.base-notification-enter-from,
.base-notification-leave-to {
  opacity: 0;
  transform: translate3d(0, -8px, 0);
}
</style>
