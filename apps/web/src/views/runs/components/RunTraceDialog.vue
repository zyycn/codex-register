<script setup lang="ts">
import { computed } from "vue";

import type { RunLogEntry, RunRecord } from "@/api/runs/type";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppRunTrace from "@/components/process/AppRunTrace.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import BaseScrollbar from "@/components/ui/BaseScrollbar.vue";
import { formatChinaTime } from "@/lib/datetime";
import { runtimeStatusLabel, runtimeStatusTone } from "@/views/dashboard/display";

const props = defineProps<{
  open: boolean;
  run: RunRecord | null;
  entries: RunLogEntry[];
  loading: boolean;
}>();

const emit = defineEmits<{
  close: [];
}>();

const title = computed(() => props.run?.email || props.run?.id || "运行轨迹");
const description = computed(() => {
  if (!props.run) {
    return "";
  }
  const start = formatChinaTime(props.run.startedAt);
  const end = props.run.finishedAt ? formatChinaTime(props.run.finishedAt) : "仍在运行";
  return `${props.run.id} · ${start} → ${end} · ${props.entries.length} 条事件`;
});
</script>

<template>
  <BaseDialog
    :open="props.open"
    :title="title"
    :description="description"
    :scroll-body="false"
    max-width-class="h-[min(88dvh,54rem)] max-w-5xl"
    @close="emit('close')"
  >
    <template #actions>
      <AppStatusBadge v-if="props.run" :tone="runtimeStatusTone(props.run.status)" dot>
        {{ runtimeStatusLabel(props.run.status) }}
      </AppStatusBadge>
    </template>

    <div class="h-full min-h-0 overflow-hidden rounded-(--ui-radius-md) bg-surface p-2 shadow-ui-inset">
      <BaseScrollbar track-inset="default" view-class="pr-2">
        <AppRunTrace
          :entries="props.entries"
          :loading="props.loading"
          empty-title="暂时没有运行事件"
          empty-description="流程产生新事件后会显示在这里。"
        />
      </BaseScrollbar>
    </div>
  </BaseDialog>
</template>
