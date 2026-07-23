<script setup lang="ts">
import { computed } from "vue";

import AppIcon from "../AppIcon.vue";

const props = withDefaults(defineProps<{
  title?: string;
  description?: string;
  eyebrow?: string;
  icon?: string;
  padding?: "none" | "compact" | "default" | "spacious";
  tone?: "default" | "quiet" | "inset";
  busy?: boolean;
  bodyClass?: string;
  stackActionsOnMobile?: boolean;
  separated?: boolean;
}>(), {
  title: "",
  description: "",
  eyebrow: "",
  icon: "",
  padding: "default",
  tone: "default",
  busy: false,
  bodyClass: "",
  stackActionsOnMobile: true,
  separated: true,
});

const sectionClass = computed(() => [
  props.tone === "quiet"
    ? "bg-surface-soft shadow-none"
    : props.tone === "inset"
      ? "bg-surface-soft shadow-ui-inset"
      : "bg-surface-raised shadow-ui-raised",
]);

const hasHeader = computed(() =>
  Boolean(props.title || props.description || props.eyebrow || props.icon),
);

const resolvedBodyClass = computed(() => [
  props.padding === "none"
    ? "p-0"
    : props.padding === "compact"
      ? "px-3 pb-3"
      : props.padding === "spacious"
        ? "px-6 pb-6 max-sm:px-4 max-sm:pb-4"
        : "px-4.5 pb-4.5 max-sm:px-3.5 max-sm:pb-3.5",
  hasHeader.value
    ? props.padding === "none"
      ? props.separated ? "shadow-[inset_0_1px_0_var(--ui-divider)]" : ""
      : props.padding === "spacious"
        ? props.separated ? "pt-5 shadow-[inset_0_1px_0_var(--ui-divider)]" : "pt-2"
        : props.separated ? "pt-4 shadow-[inset_0_1px_0_var(--ui-divider)]" : "pt-1"
    : props.padding === "none"
      ? ""
      : props.padding === "spacious" ? "pt-5" : "pt-4",
  props.bodyClass,
]);

const headerClass = computed(() => props.padding === "spacious"
  ? "px-6 py-5 max-sm:px-4 max-sm:py-4"
  : "px-4.5 py-4 max-sm:px-3.5 max-sm:py-3.5");
</script>

<template>
  <section
    class="min-w-0 overflow-hidden rounded-(--ui-radius-lg)"
    :class="sectionClass"
    :aria-busy="props.busy"
  >
    <header
      v-if="hasHeader || $slots.actions"
      class="flex min-w-0 items-start justify-between gap-4"
      :class="[headerClass, props.stackActionsOnMobile ? 'max-sm:flex-col' : 'max-sm:items-center']"
    >
      <div class="flex min-w-0 items-start gap-3">
        <span
          v-if="props.icon"
          class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft text-primary shadow-ui-soft"
          aria-hidden="true"
        >
          <AppIcon :name="props.icon" :size="16" />
        </span>
        <div class="min-w-0">
          <div v-if="props.eyebrow" class="mb-1 text-xs leading-4 font-semibold text-primary">
            {{ props.eyebrow }}
          </div>
          <h2 v-if="props.title" class="m-0 text-[15px] leading-5 font-bold tracking-[-0.012em] text-foreground">
            {{ props.title }}
          </h2>
          <p v-if="props.description" class="mt-1 max-w-4xl text-[13px] leading-5 text-foreground-muted">
            {{ props.description }}
          </p>
        </div>
      </div>
      <div
        v-if="$slots.actions"
        class="flex shrink-0 flex-wrap items-center justify-end gap-2"
        :class="props.stackActionsOnMobile ? 'max-sm:w-full max-sm:justify-start' : ''"
      >
        <slot name="actions" />
      </div>
    </header>

    <div v-if="$slots.default" class="min-w-0" :class="resolvedBodyClass">
      <slot />
    </div>

    <footer
      v-if="$slots.footer"
      class="flex min-w-0 flex-wrap items-center justify-between gap-3 bg-[color-mix(in_srgb,var(--ui-surface-soft)_62%,transparent)] px-4.5 py-3 shadow-[inset_0_1px_0_var(--ui-divider)] max-sm:px-3.5"
    >
      <slot name="footer" />
    </footer>
  </section>
</template>
