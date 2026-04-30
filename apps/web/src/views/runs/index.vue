<template>
  <div class="flex w-full flex-col gap-4 text-(--ui-text) xl:h-full xl:min-h-0 xl:overflow-hidden">
    <AppPageHeader
      title="运行记录"
      eyebrow="控制台"
      description="查看每次运行状态，并展开该次执行的详细日志。"
    >
      <div class="w-72 flex-none">
        <BaseInput
          v-model="searchDraft"
          placeholder="搜索 Run ID、邮箱或错误信息"
          size="sm"
          @keyup.enter="applySearch"
        />
      </div>
      <BaseButton variant="primary" size="md" class="w-auto flex-none whitespace-nowrap" :loading="loading" @click="applySearch">
        搜索
      </BaseButton>
      <BaseButton variant="ghost" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="loading || !searchDraft" @click="resetSearch">
        重置
      </BaseButton>
    </AppPageHeader>
    <BaseTable class="xl:min-h-0 xl:flex-1" maxHeightClass="xl:flex-1" :loading="loading">
      <template #head>
        <th class="py-3">Run ID</th>
        <th class="py-3">状态</th>
        <th class="py-3">邮箱</th>
        <th class="py-3">错误分类</th>
        <th class="py-3">开始时间</th>
        <th class="py-3">日志</th>
      </template>
      <tr v-for="run in runs" :key="run.id">
        <td class="py-3 whitespace-nowrap">{{ run.id }}</td>
        <td class="py-3">
          <span :class="runtimeStatusPillClass(run.status)">
            {{ runtimeStatusLabel(run.status) }}
          </span>
        </td>
        <td class="py-3 whitespace-nowrap">{{ run.email }}</td>
        <td class="py-3">
          <div v-if="run.errorCode" class="max-w-md min-w-64 space-y-1">
            <span :class="errorPillClass(run.errorCategory)">
              {{ errorCodeLabel(run.errorCode) }}
            </span>
            <div class="wrap-break-word text-xs leading-5 text-(--ui-text-muted)">
              {{ summarizeRuntimeError(run) }}
            </div>
          </div>
          <span v-else class="text-xs text-(--ui-text-faint)">-</span>
        </td>
        <td class="py-3 whitespace-nowrap">{{ formatChinaTime(run.startedAt) }}</td>
        <td class="py-3">
          <BaseButton
            variant="ghost"
            size="sm"
            :disabled="loadingLogs"
            :loading="loadingLogs && selectedRun?.id === run.id"
            @click="openRunLogs(run)"
          >
            {{ selectedRun?.id === run.id && dialogOpen ? (loadingLogs ? "加载中..." : "查看中") : "查看日志" }}
          </BaseButton>
        </td>
      </tr>
    </BaseTable>

    <BasePagination
      v-model:page="page"
      v-model:pageSize="pageSize"
      :total="total"
      :disabled="loading"
      @change="handlePaginationChange"
    />

    <BaseDialog
      :open="dialogOpen"
      :title="selectedRun?.email || selectedRun?.id || '运行日志'"
      :description="selectedRun ? `${runtimeStatusLabel(selectedRun.status)} · ${formatChinaTime(selectedRun.startedAt)}` : ''"
      max-width-class="max-w-5xl"
      @close="closeRunLogs"
    >
      <template #actions>
        <span
          v-if="selectedRun"
          :class="runtimeStatusPillClass(selectedRun.status)"
        >
          {{ runtimeStatusLabel(selectedRun.status) }}
        </span>
      </template>

      <div
        v-if="loadingLogs"
        class="flex min-h-72 items-center justify-center text-center text-sm text-(--ui-text-faint)"
      >
        正在加载运行日志...
      </div>
      <div
        v-else-if="selectedLogs.length === 0"
        class="flex min-h-72 items-center justify-center text-center text-sm text-(--ui-text-faint)"
      >
        这次运行还没有可展示的日志。
      </div>
      <div v-else class="space-y-2 pr-1">
        <div
          v-for="entry in selectedLogs"
          :key="`${entry.timestamp}-${entry.message}`"
          class="flex items-start gap-3 rounded-(--ui-radius-md) bg-(--ui-control) px-3 py-2 text-[11px] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
        >
          <span class="mt-0.5">{{ entry.displayEmoji || entry.emoji || "•" }}</span>
          <div class="min-w-0 flex-1 space-y-1">
            <div :class="logMessageClass(entry.displayLevel || entry.level)">
              {{ entry.displayMessage || entry.message }}
            </div>
            <div v-if="entry.displayDetail" class="text-(--ui-text-muted)">
              {{ entry.displayDetail }}
            </div>
            <div class="text-(--ui-text-faint)">{{ formatChinaTime(entry.timestamp) }}</div>
          </div>
        </div>
      </div>
    </BaseDialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { getRunLogs, listRuns } from "@/api/runs";
import type { RunLogEntry, RunRecord } from "@/api/runs/type";
import { usePaginatedList } from "@/composables/use-paginated-list";
import { formatChinaTime } from "@/lib/datetime";
import { errorCodeLabel, errorPillTone, summarizeRuntimeError } from "@/lib/runtime-errors";
import { logMessageClass, runtimeStatusLabel, runtimeStatusPillClass } from "@/views/dashboard/display";

const selectedRun = ref<RunRecord | null>(null);
const selectedLogs = ref<RunLogEntry[]>([]);
const loadingLogs = ref(false);
const dialogOpen = ref(false);
const errorPillClass = (category: unknown) => `runtime-error-pill runtime-error-pill--${errorPillTone(category)}`;
const {
  items: runs,
  loading,
  searchDraft,
  page,
  pageSize,
  total,
  load,
  handlePaginationChange,
  applySearch,
  resetSearch,
} = usePaginatedList<RunRecord>(listRuns);

const openRunLogs = async (run: RunRecord) => {
  if (loadingLogs.value) {
    return;
  }
  selectedRun.value = run;
  dialogOpen.value = true;
  loadingLogs.value = true;
  try {
    selectedLogs.value = await getRunLogs(run.id);
  }
  finally {
    loadingLogs.value = false;
  }
};

const closeRunLogs = () => {
  dialogOpen.value = false;
  selectedRun.value = null;
  selectedLogs.value = [];
};

watch(runs, () => {
  if (!selectedRun.value) {
    return;
  }

  const current = runs.value.find(run => run.id === selectedRun.value?.id);
  if (current) {
    selectedRun.value = current;
    return;
  }

  closeRunLogs();
});

onMounted(async () => {
  await load();
});
</script>
