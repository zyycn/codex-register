<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";
import BaseNotification from "@/components/ui/BaseNotification.vue";
import BrowserMonitorPanel from "./components/BrowserMonitorPanel.vue";
import LatestRunPanel from "./components/LatestRunPanel.vue";
import RuntimeLogsPanel from "./components/RuntimeLogsPanel.vue";
import RuntimeSummaryPanel from "./components/RuntimeSummaryPanel.vue";
import StartupParamsPanel from "./components/StartupParamsPanel.vue";
import { useRuntimeConsole } from "./use-runtime-console";

const {
  activePreview,
  activeRuntimeCount,
  batchCount,
  browserStatus,
  closePreview,
  configNotice,
  ensureTakeoverReady,
  hasControllableJobs,
  hideConfigNotice,
  latestRun,
  logFilter,
  logs,
  openPreview,
  pendingRunAction,
  previewOpen,
  previews,
  previewStreamUrl,
  runActionPending,
  setLogFilter,
  startRun,
  stopWorker,
  successCount,
  takeoverPending,
  updatingWorker,
  workerConcurrency,
  workerIntervalSec,
} = useRuntimeConsole();
</script>

<template>
  <div class="flex min-h-0 flex-col gap-1 overflow-y-auto text-(--ui-text) md:gap-2 xl:h-full xl:overflow-hidden">
    <div class="grid min-h-0 grid-cols-1 gap-1 md:gap-2 md:items-stretch xl:flex-1">
      <section class="flex min-h-0 flex-col gap-1 md:gap-2 xl:flex-1 xl:overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-sm text-(--ui-text-muted)">
            <AppIcon name="icon-[mdi--connection]" :size="16" />
            <span>控制台</span>
          </div>
        </div>

        <div class="grid gap-2 xl:grid-cols-3 xl:items-stretch">
          <RuntimeSummaryPanel
            :browser-status="browserStatus"
            :active-runtime-count="activeRuntimeCount"
            :preview-count="previews.length"
            :success-count="successCount"
          />
          <LatestRunPanel :latest-run="latestRun" />
          <StartupParamsPanel
            :batch-count="batchCount"
            :worker-concurrency="workerConcurrency"
            :worker-interval-sec="workerIntervalSec"
            :updating-worker="updatingWorker"
            :run-action-pending="runActionPending"
            :has-controllable-jobs="hasControllableJobs"
            :pending-run-action="pendingRunAction"
            @update:batch-count="batchCount = $event"
            @update:worker-concurrency="workerConcurrency = $event"
            @update:worker-interval-sec="workerIntervalSec = $event"
            @start="startRun"
            @stop="stopWorker"
          />
        </div>

        <BrowserMonitorPanel
          :previews="previews"
          :preview-open="previewOpen"
          :active-preview="activePreview"
          :preview-stream-url="previewStreamUrl"
          :ensure-takeover-ready="ensureTakeoverReady"
          :takeover-pending="takeoverPending"
          @open-preview="openPreview"
          @close-preview="closePreview"
        />

        <RuntimeLogsPanel
          :logs="logs"
          :log-filter="logFilter"
          @update:log-filter="setLogFilter"
        />
      </section>
    </div>

    <BaseNotification
      :open="Boolean(configNotice)"
      :title="configNotice?.title || ''"
      :message="configNotice?.message || ''"
      :variant="configNotice?.variant || 'success'"
      @close="hideConfigNotice"
    />
  </div>
</template>
