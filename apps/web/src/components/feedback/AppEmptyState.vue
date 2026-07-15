<script setup lang="ts">
import AppIcon from "../AppIcon.vue";

const props = withDefaults(defineProps<{
  icon?: string;
  title: string;
  description?: string;
  compact?: boolean;
}>(), {
  icon: "icon-[mdi--inbox-outline]",
  description: "",
  compact: false,
});
</script>

<template>
  <div
    class="grid place-items-center content-center gap-3 px-6 py-6 text-center"
    :class="props.compact ? 'min-h-28' : 'min-h-44'"
  >
    <span class="inline-flex h-10 w-10 items-center justify-center rounded-(--ui-radius-sm) bg-surface-soft text-foreground-muted shadow-ui-inset" aria-hidden="true">
      <AppIcon :name="props.icon" :size="20" />
    </span>
    <div class="max-w-md">
      <strong class="block text-sm text-foreground">{{ props.title }}</strong>
      <p v-if="props.description" class="mt-1 text-[13px] leading-5 text-foreground-muted">
        {{ props.description }}
      </p>
    </div>
    <div v-if="$slots.actions" class="flex flex-wrap justify-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
