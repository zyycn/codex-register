<script setup lang="ts">
import { onMounted, shallowRef, watch } from "vue";
import { useRoute } from "vue-router";

import { getRunLogs, listRuns } from "@/api/runs";
import type { RunLogEntry, RunRecord } from "@/api/runs/type";
import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppPageFrame from "@/components/page/AppPageFrame.vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import AppToolbar from "@/components/page/AppToolbar.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { usePaginatedList } from "@/composables/use-paginated-list";
import { formatChinaTime } from "@/lib/datetime";
import { errorCodeLabel, errorStatusTone, summarizeRuntimeError } from "@/lib/runtime-errors";
import { runtimeStatusLabel, runtimeStatusTone } from "@/views/dashboard/display";
import RunTraceDialog from "./components/RunTraceDialog.vue";

const selectedRun = shallowRef<RunRecord | null>(null);
const selectedLogs = shallowRef<RunLogEntry[]>([]);
const loadingLogs = shallowRef(false);
const dialogOpen = shallowRef(false);
const route = useRoute();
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

async function openRunLogs(run: RunRecord): Promise<void> {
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
}

function closeRunLogs(): void {
  dialogOpen.value = false;
  selectedRun.value = null;
  selectedLogs.value = [];
}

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
  const routeSearch = typeof route.query.search === "string" ? route.query.search.trim() : "";
  if (routeSearch) {
    searchDraft.value = routeSearch;
    await applySearch();
    return;
  }
  await load();
});
</script>

<template>
  <AppPageFrame content-mode="fill">
    <template #header>
      <AppPageHeader
        title="运行档案"
        eyebrow="事后排查"
        description="按运行 ID、账号或错误代码查找历史任务，并查看完整事件轨迹。"
      >
        <AppStatusBadge tone="info" mono>
          {{ total.toLocaleString() }} 次
        </AppStatusBadge>
      </AppPageHeader>
    </template>

    <AppToolbar aria-label="运行档案检索">
      <AppFormField label="搜索运行档案" for="runs-search" class="min-w-0 flex-1 sm:max-w-xl">
        <BaseInput
          id="runs-search"
          v-model="searchDraft"
          placeholder="Run ID、邮箱、错误代码或说明"
          size="md"
          @keyup.enter="applySearch"
        />
      </AppFormField>
      <template #actions>
        <BaseButton variant="primary" size="md" :disabled="loading" @click="applySearch">
          <AppIcon name="icon-[mdi--magnify]" :size="16" />
          搜索
        </BaseButton>
        <BaseButton variant="outline" size="md" :disabled="loading || !searchDraft" @click="resetSearch">
          重置
        </BaseButton>
      </template>
    </AppToolbar>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
      <BaseTable
        :loading="loading"
        caption="运行记录"
        loading-label="正在读取运行档案…"
        fill
        sticky-last-column
      >
      <template #head>
        <th class="min-w-52 py-3">运行标识</th>
        <th class="py-3">状态</th>
        <th class="hidden py-3 md:table-cell">账号</th>
        <th class="hidden py-3 md:table-cell">异常摘要</th>
        <th class="hidden py-3 md:table-cell">开始时间</th>
        <th class="w-40 min-w-40 max-w-40 py-3">调查</th>
      </template>
      <tr v-for="run in runs" :key="run.id">
        <td class="min-w-52 py-3">
          <div class="max-w-36 truncate font-mono text-xs font-semibold tabular-nums text-foreground md:max-w-none" :title="run.id">{{ run.id }}</div>
          <div class="mt-1 text-xs text-foreground-faint">自动化运行</div>
        </td>
        <td class="py-3">
          <AppStatusBadge :tone="runtimeStatusTone(run.status)">{{ runtimeStatusLabel(run.status) }}</AppStatusBadge>
        </td>
        <td class="hidden py-3 md:table-cell">
          <div class="max-w-72 truncate text-[13px] font-medium text-foreground" :title="run.email">{{ run.email }}</div>
        </td>
        <td class="hidden py-3 md:table-cell">
          <div v-if="run.errorCode" class="max-w-md min-w-64 space-y-1.5">
            <AppStatusBadge :tone="errorStatusTone(run.errorCategory)">{{ errorCodeLabel(run.errorCode) }}</AppStatusBadge>
            <div class="wrap-break-word text-xs leading-5 text-foreground-muted">{{ summarizeRuntimeError(run) }}</div>
          </div>
          <AppStatusBadge v-else tone="success" dot>无异常</AppStatusBadge>
        </td>
        <td class="hidden py-3 font-mono text-xs whitespace-nowrap tabular-nums text-foreground-muted md:table-cell">{{ formatChinaTime(run.startedAt) }}</td>
        <td class="w-40 min-w-40 max-w-40 py-3">
          <BaseButton variant="outline" size="sm" :disabled="loadingLogs" @click="openRunLogs(run)">
            <AppIcon name="icon-[mdi--timeline-text-outline]" :size="15" />
            查看轨迹
          </BaseButton>
        </td>
      </tr>
      <template v-if="!loading && runs.length === 0" #empty>
        <AppEmptyState icon="icon-[mdi--database-search-outline]" title="没有匹配的运行记录" description="调整搜索条件后重试。" />
      </template>
    </BaseTable>

      <BasePagination
        v-model:page="page"
        v-model:page-size="pageSize"
        :total="total"
        :disabled="loading"
        @change="handlePaginationChange"
      />
    </div>

    <RunTraceDialog
      :open="dialogOpen"
      :run="selectedRun"
      :entries="selectedLogs"
      :loading="loadingLogs"
      @close="closeRunLogs"
    />
  </AppPageFrame>
</template>
