<script setup lang="ts">
withDefaults(
  defineProps<{
    show?: boolean;
    label?: string;
  }>(),
  {
    show: false,
    label: "加载中...",
  },
);
</script>

<template>
  <Transition name="base-loading-overlay">
    <div
      v-if="show"
      class="absolute inset-0 z-30 flex items-center justify-center rounded-[inherit] bg-[color-mix(in_srgb,var(--ui-surface)_78%,transparent)] px-4 backdrop-blur-[2px]"
      role="status"
      aria-live="polite"
    >
      <div class="ui-surface-soft flex items-center gap-3 rounded-full px-4 py-2 text-sm font-semibold text-(--ui-text-soft)">
        <span class="base-loading-overlay__spinner" aria-hidden="true" />
        <span>{{ label }}</span>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.base-loading-overlay-enter-active,
.base-loading-overlay-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.base-loading-overlay-enter-from,
.base-loading-overlay-leave-to {
  opacity: 0;
  transform: scale(0.99);
}

.base-loading-overlay__spinner {
  width: 18px;
  height: 18px;
  border: 2px solid color-mix(in srgb, var(--ui-primary-end) 22%, transparent);
  border-top-color: var(--ui-primary-end);
  border-radius: 999px;
  animation: base-loading-overlay-spin 780ms linear infinite;
}

@keyframes base-loading-overlay-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
