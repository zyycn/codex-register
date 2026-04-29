<script setup lang="ts">
import { onMounted, ref } from "vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseNotification from "@/components/ui/BaseNotification.vue";
import {
  getIntegrationSettings,
  updateIntegrationSettings,
  getScheduleSettings,
  updateScheduleSettings,
} from "@/api/settings";
import type { IntegrationSettings, ScheduleSettings } from "@/api/settings/type";
import IntegrationSettingsCard from "./components/IntegrationSettingsCard.vue";
import ScheduleSettingsCard from "./components/ScheduleSettingsCard.vue";
import type { SettingsNotice } from "./types";

const savingIntegration = ref(false);
const savingSchedule = ref(false);
const notice = ref<SettingsNotice | null>(null);
const integrationSettings = ref<IntegrationSettings>({
  mailProvider: "mailpool",
  mailApiBase: "",
  mailAdminEmail: "",
  mailAdminPassword: "",
  mailDomain: "",
  smsProvider: "none",
  heroSmsApiKey: "",
  heroSmsBaseUrl: "https://hero-sms.com/stubs/handler_api.php",
  heroSmsProxyUrl: "",
  heroSmsService: "dr",
  heroSmsCountry: 182,
  heroSmsMaxPrice: 0.3,
  heroSmsPollAttempts: 48,
  heroSmsPollIntervalMs: 5000,
  sub2apiApiUrl: "",
  sub2apiApiKey: "",
  sub2apiGroupIds: "",
});
const scheduleSettings = ref<ScheduleSettings>({
  enabled: false,
  unit: "minutes",
  every: 60,
  count: 1,
  mode: "random",
  windowStart: "",
  windowEnd: "",
});

let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function hideNotice(): void {
  notice.value = null;
  if (noticeTimer) {
    clearTimeout(noticeTimer);
    noticeTimer = null;
  }
}

function showNotice(
  variant: SettingsNotice["variant"],
  title: string,
  message: string,
): void {
  hideNotice();
  notice.value = { variant, title, message };
  noticeTimer = setTimeout(() => {
    notice.value = null;
    noticeTimer = null;
  }, 3800);
}

async function loadSettings(): Promise<void> {
  const [nextIntegrationSettings, nextScheduleSettings] = await Promise.all([
    getIntegrationSettings(),
    getScheduleSettings(),
  ]);
  integrationSettings.value = nextIntegrationSettings;
  scheduleSettings.value = nextScheduleSettings;
}

async function saveIntegrationSettings(): Promise<void> {
  savingIntegration.value = true;
  try {
    await updateIntegrationSettings(integrationSettings.value);
    showNotice("success", "配置已保存", "设置已同步到服务端。");
  }
  catch {
    showNotice("error", "保存失败", "请稍后重试。");
  }
  finally {
    savingIntegration.value = false;
  }
}

async function saveScheduleSettings(): Promise<void> {
  savingSchedule.value = true;
  try {
    await updateScheduleSettings({
      enabled: scheduleSettings.value.enabled,
      unit: scheduleSettings.value.unit,
      every: Math.max(1, Math.round(Number(scheduleSettings.value.every || 1))),
      count: Math.max(1, Math.round(Number(scheduleSettings.value.count || 1))),
      mode: scheduleSettings.value.mode === "sequential" ? "sequential" : "random",
      windowStart: String(scheduleSettings.value.windowStart || "").trim(),
      windowEnd: String(scheduleSettings.value.windowEnd || "").trim(),
    });
    showNotice("success", "定时任务已保存", "新的时间窗和执行频率已同步到服务端。");
  }
  catch {
    showNotice("error", "保存失败", "定时任务设置保存失败，请稍后重试。");
  }
  finally {
    savingSchedule.value = false;
  }
}

onMounted(() => {
  void loadSettings();
});
</script>

<template>
  <div class="flex w-full flex-col items-start gap-4 pb-4 text-(--ui-text)">
    <AppPageHeader
      eyebrow="系统设置"
      title="集成与定时任务"
      description="维护系统对接信息和自动执行规则。"
    />

    <div class="grid w-full max-w-6xl gap-4 xl:grid-cols-2 xl:items-start">
      <IntegrationSettingsCard
        :model-value="integrationSettings"
        :saving="savingIntegration"
        @update:model-value="integrationSettings = $event"
        @save="saveIntegrationSettings"
      />
      <ScheduleSettingsCard
        :model-value="scheduleSettings"
        :saving="savingSchedule"
        @update:model-value="scheduleSettings = $event"
        @save="saveScheduleSettings"
      />
    </div>

    <BaseNotification
      :open="Boolean(notice)"
      :title="notice?.title || ''"
      :message="notice?.message || ''"
      :variant="notice?.variant || 'success'"
      @close="hideNotice"
    />
  </div>
</template>
