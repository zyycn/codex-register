<script setup lang="ts">
import { computed, onMounted, shallowRef, watch } from "vue";

import { getRunEvents, listProviderRuns } from "@/api/runs";
import type { RunEvent, RunRecord } from "@/api/runs/type";
import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseScrollbar from "@/components/ui/BaseScrollbar.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import { formatChinaTime } from "@/lib/datetime";
import { runtimeStatusLabel, runtimeStatusTone } from "@/views/dashboard/display";

import {
  classifyProviderRunEvent,
  providerStageDefinitions,
  type ProviderStageId,
} from "./provider-stage-data";

const props = defineProps<{
  providerId: "openai" | "grok";
  providerFlow: string;
}>();

const runs = shallowRef<RunRecord[]>([]);
const events = shallowRef<RunEvent[]>([]);
const selectedRunId = shallowRef("");
const activeStage = shallowRef<ProviderStageId>("resource");
const loadingRuns = shallowRef(false);
const loadingEvents = shallowRef(false);
const error = shallowRef("");

const flowRuns = computed(() => runs.value.filter(run => run.providerFlow === props.providerFlow));
const selectedRun = computed(() => flowRuns.value.find(run => run.id === selectedRunId.value) ?? null);
const stages = computed(() => providerStageDefinitions(props.providerId, props.providerFlow));
const runOptions = computed(() => flowRuns.value.map(run => ({
  value: run.id,
  label: `${run.email || run.id} · ${runtimeStatusLabel(run.status)} · ${formatChinaTime(run.startedAt)}`,
})));
const visibleEvents = computed(() => events.value.filter(event =>
  event.eventType !== "artifact"
  && event.eventType !== "network"
  && classifyProviderRunEvent(event, props.providerId) === activeStage.value));
const visibleEventItems = computed(() => visibleEvents.value.map(event => ({
  event,
  meta: eventMeta(event),
})));
const stageCounts = computed(() => Object.fromEntries(stages.value.map(stage => [
  stage.id,
  events.value.filter(event =>
    event.eventType !== "artifact"
    && event.eventType !== "network"
    && classifyProviderRunEvent(event, props.providerId) === stage.id).length,
])) as Record<ProviderStageId, number>);
const resultSummary = computed(() => {
  if (activeStage.value !== "delivery" || !selectedRun.value?.resultJson) {
    return "";
  }
  try {
    return JSON.stringify(JSON.parse(selectedRun.value.resultJson), null, 2);
  }
  catch {
    return selectedRun.value.resultJson;
  }
});

watch(selectedRunId, () => {
  void loadEvents();
});

watch(
  () => props.providerFlow,
  () => {
    selectLatestRun();
  },
);

onMounted(() => {
  void refresh();
});

async function refresh(): Promise<void> {
  if (loadingRuns.value) {
    return;
  }
  loadingRuns.value = true;
  error.value = "";
  try {
    runs.value = await listProviderRuns(props.providerId, 24);
    selectLatestRun();
  }
  catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Provider 运行数据读取失败";
  }
  finally {
    loadingRuns.value = false;
  }
}

function selectLatestRun(): void {
  const currentStillExists = flowRuns.value.some(run => run.id === selectedRunId.value);
  if (!currentStillExists) {
    selectedRunId.value = flowRuns.value[0]?.id || "";
  }
  if (!selectedRunId.value) {
    events.value = [];
  }
}

async function loadEvents(): Promise<void> {
  const runId = selectedRunId.value;
  if (!runId) {
    events.value = [];
    return;
  }
  loadingEvents.value = true;
  error.value = "";
  try {
    const next = await getRunEvents(runId);
    if (selectedRunId.value === runId) {
      events.value = next;
    }
  }
  catch (cause) {
    error.value = cause instanceof Error ? cause.message : "运行阶段事件读取失败";
  }
  finally {
    loadingEvents.value = false;
  }
}

function eventMeta(event: RunEvent): string {
  const entries = Object.entries(event.meta || {}).filter(([key]) => !key.startsWith("__"));
  return entries.length > 0 ? JSON.stringify(Object.fromEntries(entries), null, 2) : "";
}
</script>

<template>
  <section class="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3">
    <div
      class="flex min-w-0 shrink-0 flex-wrap items-center gap-3"
      :class="$slots.controls ? 'justify-between' : 'justify-end'"
    >
      <slot name="controls" />
      <div class="flex min-w-0 flex-wrap items-center justify-end gap-2">
        <BaseSelect
          v-if="runOptions.length"
          v-model="selectedRunId"
          class="w-[min(26rem,70vw)]"
          :options="runOptions"
          searchable
          search-placeholder="搜索运行"
          aria-label="选择运行"
        />
        <AppStatusBadge v-if="selectedRun" :tone="runtimeStatusTone(selectedRun.status)" dot>
          {{ runtimeStatusLabel(selectedRun.status) }}
        </AppStatusBadge>
        <BaseButton
          variant="outline"
          size="sm"
          icon-only
          :loading="loadingRuns"
          title="刷新阶段数据"
          aria-label="刷新阶段数据"
          @click="refresh"
        >
          <AppIcon name="icon-[mdi--refresh]" :size="16" />
        </BaseButton>
      </div>
    </div>

    <AppInlineAlert v-if="error" tone="danger">{{ error }}</AppInlineAlert>

    <div v-if="selectedRun" class="flex min-h-0 flex-1 flex-col gap-3">
      <BaseScrollbar
        class="shrink-0 rounded-(--ui-radius-md) bg-control-active shadow-ui-segment-track"
        height="4.125rem"
        :vertical="false"
        horizontal
        track-inset="default"
      >
        <div class="grid min-w-max grid-cols-4 p-1" role="tablist" aria-label="运行阶段">
          <button
            v-for="(stage, index) in stages"
            :key="stage.id"
            type="button"
            role="tab"
            class="group min-w-32 px-2 py-2 text-left transition-[color,background-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-primary"
            :class="activeStage === stage.id ? 'rounded-(--ui-radius-sm) bg-surface text-foreground shadow-ui-segment' : 'text-foreground-muted hover:text-foreground'"
            :aria-selected="activeStage === stage.id"
            @click="activeStage = stage.id"
          >
            <span class="flex items-center gap-2">
              <span class="font-mono text-[10px] text-foreground-faint">{{ String(index + 1).padStart(2, "0") }}</span>
              <AppIcon :name="stage.icon" :size="14" class="text-primary" />
              <strong class="min-w-0 flex-1 truncate text-xs">{{ stage.label }}</strong>
              <span class="font-mono text-[10px] tabular-nums text-foreground-faint">{{ stageCounts[stage.id] }}</span>
            </span>
            <span class="mt-1 block truncate pl-8 text-[10.5px]">{{ stage.detail }}</span>
          </button>
        </div>
      </BaseScrollbar>

      <div class="min-h-0 flex-1 overflow-hidden rounded-(--ui-radius-sm) bg-surface shadow-ui-inset" :aria-busy="loadingEvents">
        <BaseScrollbar track-inset="default">
          <div v-if="loadingEvents" class="grid gap-2 p-3">
            <div v-for="index in 3" :key="index" class="h-10 animate-pulse rounded-(--ui-radius-xs) bg-control-active" />
          </div>
          <ol v-else-if="visibleEventItems.length" class="grid gap-2.5 p-2.5">
            <li
              v-for="{ event, meta } in visibleEventItems"
              :key="event.id"
              class="grid gap-2 rounded-(--ui-radius-sm) bg-surface px-3 py-3 shadow-ui-soft transition-[box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:shadow-ui-raised motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:grid-cols-[7.75rem_minmax(0,1fr)] sm:gap-3"
            >
              <time class="w-fit rounded-(--ui-radius-xs) bg-surface px-2 py-1 font-mono text-[10px] leading-4 tabular-nums text-foreground-faint shadow-ui-segment">{{ formatChinaTime(event.timestamp) }}</time>
              <div class="min-w-0">
                <div class="flex min-w-0 items-start gap-2">
                  <AppStatusBadge tone="neutral" class="shrink-0">{{ event.eventType }}</AppStatusBadge>
                  <span class="wrap-break-word text-xs leading-5 text-foreground">{{ event.message }}</span>
                </div>
                <details v-if="meta" class="group mt-2">
                  <summary class="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-(--ui-radius-xs) bg-surface px-2 py-1 text-[10.5px] font-semibold text-foreground-muted shadow-ui-segment transition-[color,box-shadow] hover:text-foreground hover:shadow-ui-soft active:shadow-ui-pressed [&::-webkit-details-marker]:hidden">
                    <AppIcon name="icon-[mdi--code-json]" :size="12" class="text-primary" aria-hidden="true" />
                    结构化数据
                    <AppIcon name="icon-[mdi--chevron-down]" :size="12" class="transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <pre class="mt-2 max-h-48 overflow-auto rounded-(--ui-radius-xs) bg-surface p-2 font-mono text-[10.5px] leading-4 whitespace-pre-wrap wrap-break-word text-foreground-muted shadow-ui-inset">{{ meta }}</pre>
                </details>
              </div>
            </li>
          </ol>
          <pre v-else-if="resultSummary" class="p-3 font-mono text-[10.5px] leading-5 whitespace-pre-wrap wrap-break-word text-foreground-muted">{{ resultSummary }}</pre>
          <div v-else class="grid min-h-56 place-items-center p-4">
            <AppEmptyState
              compact
              icon="icon-[mdi--timeline-alert-outline]"
              title="这一阶段没有结构化事件"
              description="新事件产生后会显示在这里。"
            />
          </div>
        </BaseScrollbar>
      </div>
    </div>

    <div v-else-if="!loadingRuns" class="grid min-h-0 flex-1 place-items-center rounded-(--ui-radius-md) bg-surface shadow-ui-inset">
      <AppEmptyState
        compact
        icon="icon-[mdi--history]"
        title="还没有对应流程的运行"
        description="创建任务后即可按阶段检查数据。"
      />
    </div>
  </section>
</template>
