<script setup lang="ts">
import { computed } from "vue";

import AppIcon from "../AppIcon.vue";

const props = withDefaults(defineProps<{
  title?: string;
  description?: string;
  icon?: string;
  tone?: "inset" | "raised";
  bodyClass?: string;
}>(), {
  title: "",
  description: "",
  icon: "",
  tone: "inset",
  bodyClass: "",
});

const hasHeader = computed(() =>
  Boolean(props.title || props.description || props.icon),
);
</script>

<template>
  <section
    class="flex min-w-0 flex-col rounded-(--ui-radius-md) p-3.5"
    :class="props.tone === 'raised'
      ? 'bg-surface shadow-ui-soft'
      : 'bg-surface-soft shadow-ui-inset'"
  >
    <header
      v-if="hasHeader || $slots.actions"
      class="flex min-w-0 flex-wrap items-start justify-between gap-3"
    >
      <div class="flex min-w-0 items-start gap-2.5">
        <span
          v-if="props.icon"
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-(--ui-radius-xs) bg-surface text-primary shadow-ui-soft"
          aria-hidden="true"
        >
          <AppIcon :name="props.icon" :size="15" />
        </span>
        <div class="min-w-0">
          <h3 v-if="props.title" class="m-0 text-[13px] leading-5 font-bold text-foreground">
            {{ props.title }}
          </h3>
          <p v-if="props.description" class="mt-0.5 text-xs leading-5 text-foreground-muted">
            {{ props.description }}
          </p>
        </div>
      </div>
      <div v-if="$slots.actions" class="flex shrink-0 flex-wrap items-center justify-end gap-2">
        <slot name="actions" />
      </div>
    </header>

    <div
      v-if="$slots.default"
      class="min-w-0"
      :class="[hasHeader || $slots.actions ? 'mt-3' : '', props.bodyClass]"
    >
      <slot />
    </div>
  </section>
</template>
