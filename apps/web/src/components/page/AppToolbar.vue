<script setup lang="ts">
withDefaults(defineProps<{
  ariaLabel?: string;
  align?: "center" | "end";
}>(), {
  ariaLabel: "页面操作",
  align: "end",
});
</script>

<template>
  <section
    class="flex min-w-0 flex-wrap justify-between gap-3 rounded-(--ui-radius-md) bg-[color-mix(in_srgb,var(--ui-surface-raised)_88%,var(--ui-surface-soft))] p-3 shadow-ui-soft"
    :class="align === 'center' ? 'items-center' : 'items-end'"
    :aria-label="ariaLabel"
  >
    <div class="flex min-w-0 flex-[1_1_24rem] flex-wrap items-[inherit] gap-3">
      <slot />
    </div>
    <div v-if="$slots.actions" class="flex flex-[0_1_auto] flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:justify-start">
      <slot name="actions" />
    </div>
  </section>
</template>
