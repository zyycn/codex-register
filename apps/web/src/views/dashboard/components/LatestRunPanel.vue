<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppSection from "@/components/page/AppSection.vue";
import { formatChinaTime } from "@/lib/datetime";
import {
  runtimeRecommendationIcon,
  runtimeRecommendationLabel,
  runtimeResultIcon,
  runtimeResultLabel,
  runtimeStatusLabel,
  runtimeStatusTone,
  summarizeLatestRun,
  summarizeLatestRunIcon,
} from "../display";
import type { RuntimeRun } from "../types";

const props = defineProps<{
  latestRun: RuntimeRun | null;
}>();

const latestRunSummary = computed(() => props.latestRun ? summarizeLatestRun(props.latestRun) : "");
const runsPath = computed(() => ({
  path: "/runs",
  query: props.latestRun ? { search: props.latestRun.id } : undefined,
}));
</script>

<template>
  <AppSection class="h-full" title="最近运行" description="最后一次任务的结果与建议。" icon="icon-[mdi--history]" padding="compact">
    <template #actions>
      <RouterLink
        to="/runs"
        class="text-xs font-medium text-foreground-muted transition-colors hover:text-primary"
      >
        查看全部
      </RouterLink>
    </template>

    <template v-if="props.latestRun">
      <div class="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div class="min-w-0">
          <div class="truncate text-sm font-semibold text-foreground" :title="props.latestRun.email || props.latestRun.id">
            {{ props.latestRun.email || props.latestRun.id }}
          </div>
          <div class="mt-1 whitespace-nowrap font-mono text-xs tabular-nums text-foreground-faint">
            {{ formatChinaTime(props.latestRun.finishedAt || props.latestRun.startedAt || "") }}
          </div>
        </div>
        <AppStatusBadge :tone="runtimeStatusTone(props.latestRun.status)" class="w-fit shrink-0">
          {{ runtimeStatusLabel(props.latestRun.status) }}
        </AppStatusBadge>
      </div>

      <div class="mt-3 flex items-start gap-2 rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 text-xs leading-5 text-foreground-soft shadow-ui-inset">
        <AppIcon :name="summarizeLatestRunIcon(props.latestRun)" :size="14" class="mt-0.5 shrink-0 text-foreground-muted" aria-hidden="true" />
        <span class="min-w-0 text-pretty" :title="latestRunSummary">{{ latestRunSummary }}</span>
      </div>

      <dl class="mt-3 grid grid-cols-2 gap-2">
        <div class="min-w-0 rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 shadow-ui-inset">
          <dt class="text-xs font-medium text-foreground-faint">结果</dt>
          <dd class="mt-1 flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground-soft">
            <AppIcon :name="runtimeResultIcon(props.latestRun)" :size="14" class="shrink-0" aria-hidden="true" />
            <span class="truncate" :title="runtimeResultLabel(props.latestRun)">{{ runtimeResultLabel(props.latestRun) }}</span>
          </dd>
        </div>
        <div class="min-w-0 rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 shadow-ui-inset">
          <dt class="text-xs font-medium text-foreground-faint">下一步</dt>
          <dd class="mt-1 flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground-soft">
            <AppIcon :name="runtimeRecommendationIcon(props.latestRun)" :size="14" class="shrink-0" aria-hidden="true" />
            <span class="truncate" :title="runtimeRecommendationLabel(props.latestRun)">{{ runtimeRecommendationLabel(props.latestRun) }}</span>
          </dd>
        </div>
      </dl>

      <RouterLink
        :to="runsPath"
        class="mt-3 flex min-h-10 w-full items-center justify-between gap-3 rounded-(--ui-radius-sm) bg-surface px-3 text-xs font-semibold text-primary shadow-ui-soft transition-[background-color,box-shadow] hover:bg-control-hover hover:shadow-ui-raised active:shadow-ui-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-primary-start)"
      >
        <span class="whitespace-nowrap">查看详情</span>
        <AppIcon name="icon-[mdi--arrow-right]" :size="14" class="shrink-0" aria-hidden="true" />
      </RouterLink>
    </template>

    <AppEmptyState
      v-else
      compact
      icon="icon-[mdi--history]"
      title="暂无运行记录"
      description="创建任务后会显示最近一次结果。"
    />
  </AppSection>
</template>
