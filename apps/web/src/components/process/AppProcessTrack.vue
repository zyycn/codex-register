<script setup lang="ts">
import AppIcon from "../AppIcon.vue";
import AppSection from "../page/AppSection.vue";

const props = withDefaults(defineProps<{
  steps: readonly {
    label: string;
    detail: string;
    icon: string;
  }[];
  title?: string;
  description?: string;
}>(), {
  title: "执行链路",
  description: "任务会按以下顺序执行。",
});
</script>

<template>
  <AppSection
    :title="props.title"
    :description="props.description"
    icon="icon-[mdi--timeline-check-outline]"
    padding="compact"
  >
    <ol class="grid gap-0">
      <li
        v-for="(step, index) in props.steps"
        :key="step.label"
        class="grid min-w-0 grid-cols-[1.6rem_2rem_minmax(0,1fr)] items-center gap-2 px-1 py-2.5 shadow-[inset_0_-1px_0_var(--ui-divider)] last:shadow-none"
      >
        <span class="font-mono text-[10px] text-foreground-faint">{{ String(index + 1).padStart(2, "0") }}</span>
        <span class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary-soft text-primary" aria-hidden="true">
          <AppIcon :name="step.icon" :size="14" />
        </span>
        <span class="grid min-w-0 gap-0.5">
          <strong class="overflow-hidden text-[13px] text-ellipsis whitespace-nowrap text-foreground">{{ step.label }}</strong>
          <small class="overflow-hidden text-xs text-ellipsis whitespace-nowrap text-foreground-muted">{{ step.detail }}</small>
        </span>
      </li>
    </ol>
  </AppSection>
</template>
