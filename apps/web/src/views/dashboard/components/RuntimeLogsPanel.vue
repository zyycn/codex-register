<script setup lang="ts">
import { computed } from "vue";

import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";
import AppRunTrace from "@/components/process/AppRunTrace.vue";
import BaseScrollbar from "@/components/ui/BaseScrollbar.vue";
import type { RuntimeLogEntry, RuntimeLogFilter } from "../types";

const props = defineProps<{
  logs: RuntimeLogEntry[];
  logFilter: RuntimeLogFilter;
}>();

const emit = defineEmits<{
  "update:logFilter": [RuntimeLogFilter];
}>();

const filterModel = computed<string>({
  get: () => props.logFilter,
  set: value => emit("update:logFilter", value as RuntimeLogFilter),
});

const filterOptions = [
  { label: "全部", value: "all" },
  { label: "成功", value: "success" },
  { label: "警告", value: "warn" },
  { label: "错误", value: "error" },
] as const;
</script>

<template>
  <AppSection
    class="flex h-[28rem] min-h-0 flex-col xl:h-full"
    title="运行日志"
    :description="`${props.logs.length} 条记录，最新事件在前。`"
    icon="icon-[mdi--text-box-search-outline]"
    padding="none"
    body-class="flex min-h-0 flex-1 flex-col"
    :stack-actions-on-mobile="false"
  >
    <template #actions>
      <AppStatusBadge tone="info" mono>{{ props.logs.length }} 条</AppStatusBadge>
    </template>

    <div class="shrink-0 px-3 pt-3">
      <AppSegmentedControl
        v-model="filterModel"
        fluid
        :items="filterOptions"
        mode="selection"
        aria-label="日志级别筛选"
      />
    </div>

    <div v-if="props.logs.length" class="relative mx-3 mt-3 mb-3 min-h-0 flex-1 overflow-hidden rounded-(--ui-radius-md) bg-surface shadow-ui-inset">
      <BaseScrollbar track-inset="default" view-class="pr-2">
        <AppRunTrace
          :entries="props.logs"
          compact
          :show-raw-data="false"
          empty-title="当前筛选下没有日志"
          empty-description="运行产生匹配事件后会显示在这里。"
        />
      </BaseScrollbar>
    </div>
    <div v-else class="mx-3 mt-3 mb-3 min-h-0 flex-1 overflow-hidden rounded-(--ui-radius-md) bg-surface shadow-ui-inset">
      <AppEmptyState
        compact
        icon="icon-[mdi--timeline-alert-outline]"
        title="当前筛选下没有日志"
        description="运行产生匹配事件后会显示在这里。"
      />
    </div>
  </AppSection>
</template>
