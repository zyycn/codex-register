<script setup lang="ts">
withDefaults(
  defineProps<{
    show?: boolean;
    label?: string;
  }>(),
  {
    show: false,
    label: "加载中…",
  },
);
</script>

<template>
  <Transition
    enter-active-class="transition-opacity duration-150"
    enter-from-class="opacity-0"
    leave-active-class="transition-opacity duration-150"
    leave-to-class="opacity-0"
  >
    <div
      v-if="show"
      class="absolute inset-0 z-30 flex items-center justify-center rounded-[inherit] bg-[color-mix(in_srgb,var(--ui-surface)_78%,transparent)] px-4 backdrop-blur-[2px]"
      role="status"
      aria-live="polite"
    >
      <div class="flex items-center gap-3 rounded-(--ui-radius-md) bg-surface px-4 py-2 font-semibold text-foreground-soft shadow-ui-raised">
        <span class="icon-[mdi--loading] animate-spin text-lg text-primary" aria-hidden="true" />
        <span>{{ label }}</span>
      </div>
    </div>
  </Transition>
</template>
