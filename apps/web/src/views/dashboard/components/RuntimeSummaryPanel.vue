<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{
  browserStatus: string;
  activeRuntimeCount: number;
  previewCount: number;
  successCount: number;
}>();

const browserTone = computed(() => {
  if (props.browserStatus === "运行中") {
    return "text-success";
  }
  if (props.browserStatus === "启动中" || props.browserStatus === "停止中") {
    return "text-warning";
  }
  return "text-foreground-faint";
});

const metrics = computed(() => [
  {
    label: "浏览器",
    value: props.browserStatus,
    mono: false,
    tone: browserTone.value,
    dot: true,
  },
  {
    label: "活跃运行",
    value: String(props.activeRuntimeCount),
    mono: true,
    tone: "text-foreground",
    dot: false,
  },
  {
    label: "实时画面",
    value: String(props.previewCount),
    mono: true,
    tone: "text-foreground",
    dot: false,
  },
  {
    label: "累计成功",
    value: String(props.successCount),
    mono: true,
    tone: "text-success",
    dot: false,
  },
]);
</script>

<template>
  <section class="grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-4" aria-label="运行摘要">
    <div
      v-for="metric in metrics"
      :key="metric.label"
      class="grid gap-1 rounded-(--ui-radius-md) bg-surface px-3.5 py-3 shadow-ui-inset"
    >
      <div class="flex items-center gap-1.5 text-xs text-foreground-muted">
        <span
          v-if="metric.dot"
          class="h-1.5 w-1.5 rounded-full bg-current"
          :class="metric.tone"
          aria-hidden="true"
        />
        {{ metric.label }}
      </div>
      <div
        class="text-lg font-semibold tracking-tight"
        :class="[metric.tone, metric.mono ? 'font-mono tabular-nums' : '']"
      >
        {{ metric.value }}
      </div>
    </div>
  </section>
</template>
