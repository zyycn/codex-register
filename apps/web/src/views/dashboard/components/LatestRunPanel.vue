<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "@/components/AppIcon.vue";
import { formatChinaTime } from "@/lib/datetime";
import {
  runtimeRecommendationLabel,
  runtimeRecommendationIcon,
  runtimeResultLabel,
  runtimeResultIcon,
  runtimeStatusLabel,
  runtimeStatusPillClass,
  summarizeLatestRun,
  summarizeLatestRunIcon,
} from "../display";
import type { RuntimeRun } from "../types";

const props = defineProps<{
  latestRun: RuntimeRun | null;
}>();

const latestRunSummary = computed(() => props.latestRun ? summarizeLatestRun(props.latestRun) : "");
</script>

<template>
  <section class="h-full rounded-(--ui-radius-md) ui-control-sunken px-3 py-2">
    <template v-if="latestRun">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 text-xs text-(--ui-text-muted)">
          <AppIcon name="icon-[mdi--history]" :size="14" />
          <span>最近运行</span>
        </div>
        <span class="text-[11px] text-(--ui-text-faint)">
          {{ formatChinaTime(latestRun.finishedAt || latestRun.startedAt || "") }}
        </span>
      </div>
      <div class="mt-1.5 rounded-(--ui-radius-md) bg-(--ui-control) px-3 py-1.5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-semibold text-(--ui-text)">{{ latestRun.email || latestRun.id }}</div>
          </div>
          <span :class="runtimeStatusPillClass(latestRun.status)">
            {{ runtimeStatusLabel(latestRun.status) }}
          </span>
        </div>
        <div class="mt-1.5 flex min-w-0 items-center gap-2 rounded-(--ui-radius-md) py-1.5 text-[13px] leading-5 text-(--ui-text)">
          <AppIcon :name="summarizeLatestRunIcon(latestRun)" :size="13" class="mt-0.5 shrink-0 text-(--ui-text-muted)" />
          <div class="min-w-0 flex-1 truncate leading-5" :title="latestRunSummary">
            {{ latestRunSummary }}
          </div>
        </div>
        <div class="mt-1.5 grid gap-2 sm:grid-cols-2">
          <div class="rounded-(--ui-radius-md) py-1.5">
            <div class="text-[10px] uppercase tracking-[0.14em] text-(--ui-text-faint)">这一轮</div>
            <div class="mt-0.5 flex items-center gap-1.5 text-[13px] font-medium text-(--ui-text-soft)">
              <AppIcon :name="runtimeResultIcon(latestRun)" :size="13" />
              {{ runtimeResultLabel(latestRun) }}
            </div>
          </div>
          <div class="rounded-(--ui-radius-md) py-1.5">
            <div class="text-[10px] uppercase tracking-[0.14em] text-(--ui-text-faint)">下一步</div>
            <div class="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-(--ui-text-soft)">
              <AppIcon :name="runtimeRecommendationIcon(latestRun)" :size="13" class="shrink-0" />
              <span class="truncate">{{ runtimeRecommendationLabel(latestRun) }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>
    <div v-else class="flex h-full min-h-26 items-center justify-center text-sm text-(--ui-text-faint)">
      暂无运行记录
    </div>
  </section>
</template>
