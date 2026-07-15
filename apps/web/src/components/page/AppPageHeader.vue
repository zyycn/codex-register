<script setup lang="ts">
const props = withDefaults(defineProps<{
  eyebrow?: string;
  title: string;
  description?: string;
}>(), {
  eyebrow: "",
  description: "",
});
</script>

<template>
  <header class="relative flex w-full min-w-0 shrink-0 flex-col items-stretch gap-3 pb-4 md:flex-row md:items-end md:justify-between">
    <div class="min-w-0">
      <div v-if="props.eyebrow" class="mb-0.5 text-xs font-medium text-foreground-faint">
        {{ props.eyebrow }}
      </div>
      <h1 class="m-0 text-xl leading-tight font-bold tracking-tight text-foreground">
        {{ props.title }}
      </h1>
      <p v-if="props.description" class="mt-1 max-w-4xl text-[13px] leading-5 text-foreground-muted">
        {{ props.description }}
      </p>
    </div>
    <div v-if="$slots.default" class="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
      <slot />
    </div>
    <span class="absolute inset-x-0 bottom-0 h-1 rounded-full bg-surface-soft shadow-ui-inset" aria-hidden="true" />
  </header>
</template>
