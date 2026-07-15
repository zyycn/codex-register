<script setup lang="ts">
import { RouterLink } from "vue-router";

import AppIcon from "@/components/AppIcon.vue";
import AppPageFrame from "@/components/page/AppPageFrame.vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import AppToolbar from "@/components/page/AppToolbar.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseNotification from "@/components/ui/BaseNotification.vue";
import BrowserMonitorPanel from "./components/BrowserMonitorPanel.vue";
import DashboardQuickLinks from "./components/DashboardQuickLinks.vue";
import LatestRunPanel from "./components/LatestRunPanel.vue";
import RuntimeLogsPanel from "./components/RuntimeLogsPanel.vue";
import RuntimeSummaryPanel from "./components/RuntimeSummaryPanel.vue";
import { useRuntimeConsole } from "./use-runtime-console";

const {
  activePreview,
  activeRuntimeCount,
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
  setLogFilter,
  stopWorker,
  successCount,
  takeoverPending,
  updatingWorker,
} = useRuntimeConsole();

</script>

<template>
  <AppPageFrame>
    <template #header>
      <AppPageHeader
        eyebrow="运行总览"
        title="工作台"
        description="创建自动化任务，观察实时浏览器与日志，并在需要时接管。"
      >
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex h-9 items-center gap-2 rounded-[14px] bg-surface-soft px-3 text-xs shadow-ui-inset">
            <span
              class="relative flex h-2 w-2"
              :class="hasControllableJobs ? 'text-success' : 'text-foreground-faint'"
              aria-hidden="true"
            >
              <span v-if="hasControllableJobs" class="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-30" />
              <span class="relative inline-flex h-2 w-2 rounded-full bg-current" />
            </span>
            <span class="font-medium text-foreground-soft">{{ browserStatus }}</span>
            <span class="font-mono tabular-nums text-foreground-faint">{{ activeRuntimeCount }}</span>
          </div>
          <BaseButton
            v-if="hasControllableJobs"
            size="sm"
            variant="danger"
            :loading="updatingWorker"
            :disabled="pendingRunAction === 'stop'"
            @click="stopWorker"
          >
            <AppIcon name="icon-[mdi--stop-circle-outline]" :size="15" aria-hidden="true" />
            停止任务
          </BaseButton>
        </div>
      </AppPageHeader>
    </template>

    <RuntimeSummaryPanel
      :browser-status="browserStatus"
      :active-runtime-count="activeRuntimeCount"
      :preview-count="previews.length"
      :success-count="successCount"
    />

    <DashboardQuickLinks />

    <AppToolbar
      v-if="hasControllableJobs"
      align="center"
      aria-label="运行中的快捷入口"
    >
      <div>
        <div class="text-xs font-semibold text-success">任务运行中</div>
        <p class="mt-1 text-[13px] text-foreground-soft">下方显示实时画面和日志；仍可继续创建其他任务。</p>
      </div>
      <template #actions>
        <RouterLink
          class="inline-flex min-h-8.5 items-center gap-1.5 rounded-(--ui-radius-sm) bg-surface px-3 text-xs font-semibold text-foreground-soft shadow-ui-soft transition-[color,box-shadow] hover:text-primary hover:shadow-ui-raised active:shadow-ui-pressed"
          to="/providers/grok/full"
        >
          <AppIcon name="icon-[simple-icons--x]" :size="14" aria-hidden="true" />
          创建 Grok 任务
        </RouterLink>
        <RouterLink
          class="inline-flex min-h-8.5 items-center gap-1.5 rounded-(--ui-radius-sm) bg-surface px-3 text-xs font-semibold text-foreground-soft shadow-ui-soft transition-[color,box-shadow] hover:text-primary hover:shadow-ui-raised active:shadow-ui-pressed"
          to="/providers/openai/codex-oauth"
        >
          <AppIcon name="icon-[simple-icons--openai]" :size="14" aria-hidden="true" />
          创建 OpenAI 任务
        </RouterLink>
      </template>
    </AppToolbar>

    <div class="grid min-w-0 gap-3.5 xl:h-[clamp(22rem,42dvh,28rem)] xl:grid-cols-[minmax(0,1.6fr)_minmax(19rem,0.9fr)_minmax(17rem,0.65fr)]">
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
      <LatestRunPanel class="h-full" :latest-run="latestRun" />
    </div>

    <BaseNotification
      :open="Boolean(configNotice)"
      :title="configNotice?.title || ''"
      :message="configNotice?.message || ''"
      :variant="configNotice?.variant || 'success'"
      @close="hideConfigNotice"
    />
  </AppPageFrame>
</template>
