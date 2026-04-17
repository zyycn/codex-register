<script setup lang="ts">
import BaseCard from "@/components/ui/BaseCard.vue";

const props = defineProps<{
  eyebrow?: string;
  title: string;
  description?: string;
}>();
</script>

<template>
  <BaseCard class="w-full" padding="md">
    <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div class="min-w-0">
        <div
          v-if="props.eyebrow"
          class="text-[11px] uppercase tracking-[0.22em] text-(--ui-text-faint)"
        >
          {{ props.eyebrow }}
        </div>
        <h2 class="mt-1 text-2xl font-semibold text-(--ui-text)">{{ props.title }}</h2>
        <div
          v-if="props.description"
          class="mt-1 text-sm text-(--ui-text-muted)"
        >
          {{ props.description }}
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <slot />
      </div>
    </div>
  </BaseCard>
</template>
