<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import type { ComponentPublicInstance } from "vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseNotification from "@/components/ui/BaseNotification.vue";
import {
  getHeroSmsCountries,
  getHeroSmsOperators,
  getIntegrationSettings,
  getSmsPoolCountries,
  getSmsPoolPools,
  getSmsPoolServices,
  updateIntegrationSettings,
  getScheduleSettings,
  updateScheduleSettings,
} from "@/api/settings";
import type { IntegrationSettings, ScheduleSettings, SmsCountry, SmsOperator, SmsPoolPool, SmsPoolService } from "@/api/settings/type";
import MailSettingsCard from "./components/MailSettingsCard.vue";
import ScheduleSettingsCard from "./components/ScheduleSettingsCard.vue";
import SmsSettingsCard from "./components/SmsSettingsCard.vue";
import Sub2ApiSettingsCard from "./components/Sub2ApiSettingsCard.vue";
import type { SettingsNotice } from "./types";

const savingMail = ref(false);
const savingSms = ref(false);
const savingSub2Api = ref(false);
const savingSchedule = ref(false);
const notice = ref<SettingsNotice | null>(null);
const heroSmsCountries = ref<SmsCountry[]>([]);
const heroSmsOperators = ref<SmsOperator[]>([]);
const smsPoolCountries = ref<SmsCountry[]>([]);
const smsPoolServices = ref<SmsPoolService[]>([]);
const smsPoolPools = ref<SmsPoolPool[]>([]);
const heroSmsCountriesLoading = shallowRef(false);
const heroSmsOperatorsLoading = shallowRef(false);
const smsPoolCountriesLoading = shallowRef(false);
const smsPoolServicesLoading = shallowRef(false);
const smsPoolPoolsLoading = shallowRef(false);
const integrationSettings = ref<IntegrationSettings>({
  mailProvider: "mailpool",
  mailApiBase: "",
  mailAdminEmail: "",
  mailAdminPassword: "",
  mailDomain: "",
  smsProvider: "none",
  heroSmsApiKey: "",
  heroSmsBaseUrl: "https://hero-sms.com/stubs/handler_api.php",
  heroSmsService: "dr",
  heroSmsCountry: 182,
  heroSmsOperator: "",
  heroSmsMinPrice: 0,
  heroSmsMaxPrice: 0.3,
  heroSmsPollAttempts: 48,
  heroSmsPollIntervalMs: 5000,
  smsPoolApiKey: "",
  smsPoolBaseUrl: "https://api.smspool.net",
  smsPoolService: "671",
  smsPoolCountry: 1,
  smsPoolPool: "",
  smsPoolMaxPrice: 0.3,
  smsPoolPricingOption: 1,
  smsPoolPollAttempts: 48,
  smsPoolPollIntervalMs: 5000,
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

type SettingsCardKey = "mail" | "sms" | "sub2api" | "schedule";

const MASONRY_ROW_HEIGHT = 8;
const MASONRY_GAP = 16;
const masonryContentItems = new Map<SettingsCardKey, HTMLElement>();
const masonrySpans = ref<Record<SettingsCardKey, number>>({
  mail: 1,
  sms: 1,
  sub2api: 1,
  schedule: 1,
});

let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let resizeObserver: ResizeObserver | null = null;
let masonryRaf = 0;
let heroSmsOperatorsRequestId = 0;
let smsPoolServicesRequestId = 0;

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
  await loadSmsMetadata();
  scheduleMasonryRefresh();
}

async function loadSmsMetadata(): Promise<void> {
  await Promise.all([
    loadHeroSmsCountries(),
    loadHeroSmsOperators(),
    loadSmsPoolCountries(),
    loadSmsPoolServices(),
    loadSmsPoolPools(),
  ]);
}

async function loadHeroSmsCountries(): Promise<void> {
  if (!canLoadHeroSmsMetadata()) {
    heroSmsCountries.value = [];
    return;
  }
  heroSmsCountriesLoading.value = true;
  try {
    const response = await getHeroSmsCountries();
    heroSmsCountries.value = response.countries;
  }
  catch {
    heroSmsCountries.value = [];
  }
  finally {
    heroSmsCountriesLoading.value = false;
  }
}

async function loadHeroSmsOperators(): Promise<void> {
  const requestId = heroSmsOperatorsRequestId + 1;
  heroSmsOperatorsRequestId = requestId;
  if (!canLoadHeroSmsMetadata()) {
    heroSmsOperators.value = [];
    return;
  }
  heroSmsOperatorsLoading.value = true;
  try {
    const response = await getHeroSmsOperators({
      service: integrationSettings.value.heroSmsService || "dr",
      country: Number(integrationSettings.value.heroSmsCountry || 182),
    });
    if (requestId !== heroSmsOperatorsRequestId) {
      return;
    }
    heroSmsOperators.value = response.operators;
  }
  catch {
    if (requestId === heroSmsOperatorsRequestId) {
      heroSmsOperators.value = [];
    }
  }
  finally {
    if (requestId === heroSmsOperatorsRequestId) {
      heroSmsOperatorsLoading.value = false;
    }
  }
}

async function loadSmsPoolCountries(): Promise<void> {
  if (!canLoadSmsPoolMetadata()) {
    smsPoolCountries.value = [];
    return;
  }
  smsPoolCountriesLoading.value = true;
  try {
    const response = await getSmsPoolCountries();
    smsPoolCountries.value = response.countries;
  }
  catch {
    smsPoolCountries.value = [];
  }
  finally {
    smsPoolCountriesLoading.value = false;
  }
}

async function loadSmsPoolServices(): Promise<void> {
  const requestId = smsPoolServicesRequestId + 1;
  smsPoolServicesRequestId = requestId;
  if (!canLoadSmsPoolMetadata()) {
    smsPoolServices.value = [];
    return;
  }
  smsPoolServicesLoading.value = true;
  try {
    const response = await getSmsPoolServices({
      country: Number(integrationSettings.value.smsPoolCountry || 1),
    });
    if (requestId !== smsPoolServicesRequestId) {
      return;
    }
    smsPoolServices.value = response.services;
  }
  catch {
    if (requestId === smsPoolServicesRequestId) {
      smsPoolServices.value = [];
    }
  }
  finally {
    if (requestId === smsPoolServicesRequestId) {
      smsPoolServicesLoading.value = false;
    }
  }
}

async function loadSmsPoolPools(): Promise<void> {
  if (!canLoadSmsPoolMetadata()) {
    smsPoolPools.value = [];
    return;
  }
  smsPoolPoolsLoading.value = true;
  try {
    const response = await getSmsPoolPools();
    smsPoolPools.value = response.pools;
  }
  catch {
    smsPoolPools.value = [];
  }
  finally {
    smsPoolPoolsLoading.value = false;
  }
}

function canLoadHeroSmsMetadata(): boolean {
  return integrationSettings.value.smsProvider === "herosms"
    && Boolean(String(integrationSettings.value.heroSmsApiKey || "").trim());
}

function canLoadSmsPoolMetadata(): boolean {
  return integrationSettings.value.smsProvider === "sms-pool";
}

function handleIntegrationSettingsUpdate(nextSettings: IntegrationSettings): void {
  const currentSettings = integrationSettings.value;
  const providerChanged = currentSettings.smsProvider !== nextSettings.smsProvider;
  const heroCountriesSourceChanged = currentSettings.smsProvider === "herosms"
    && nextSettings.smsProvider === "herosms"
    && (
      currentSettings.heroSmsApiKey !== nextSettings.heroSmsApiKey
      || currentSettings.heroSmsBaseUrl !== nextSettings.heroSmsBaseUrl
    );
  const heroOperatorsSourceChanged = (providerChanged || heroCountriesSourceChanged)
    || currentSettings.heroSmsService !== nextSettings.heroSmsService
    || Number(currentSettings.heroSmsCountry) !== Number(nextSettings.heroSmsCountry);
  const smsPoolSourceChanged = currentSettings.smsProvider === "sms-pool"
    && nextSettings.smsProvider === "sms-pool"
    && currentSettings.smsPoolBaseUrl !== nextSettings.smsPoolBaseUrl;
  const smsPoolServicesSourceChanged = providerChanged
    || smsPoolSourceChanged
    || Number(currentSettings.smsPoolCountry) !== Number(nextSettings.smsPoolCountry);

  integrationSettings.value = heroOperatorsSourceChanged
    ? { ...nextSettings, heroSmsOperator: "" }
    : nextSettings;

  if (providerChanged) {
    void loadSmsMetadata();
    return;
  }
  if (heroCountriesSourceChanged) {
    void Promise.all([loadHeroSmsCountries(), loadHeroSmsOperators()]);
    return;
  }
  if (heroOperatorsSourceChanged) {
    void loadHeroSmsOperators();
  }
  if (smsPoolSourceChanged) {
    void Promise.all([loadSmsPoolCountries(), loadSmsPoolServices(), loadSmsPoolPools()]);
    return;
  }
  if (smsPoolServicesSourceChanged) {
    void Promise.all([loadSmsPoolCountries(), loadSmsPoolServices()]);
  }
}

async function saveIntegrationSettings(section: "mail" | "sms" | "sub2api"): Promise<void> {
  const savingRef = resolveIntegrationSavingRef(section);
  if (savingRef.value) {
    return;
  }
  savingRef.value = true;
  try {
    await updateIntegrationSettings(integrationSettings.value);
    showNotice("success", integrationSaveSuccessTitle(section), "设置已同步到服务端。");
  }
  catch {
    showNotice("error", "保存失败", `${integrationSaveTitle(section)}保存失败，请稍后重试。`);
  }
  finally {
    savingRef.value = false;
  }
}

function resolveIntegrationSavingRef(section: "mail" | "sms" | "sub2api") {
  if (section === "mail") {
    return savingMail;
  }
  if (section === "sms") {
    return savingSms;
  }
  return savingSub2Api;
}

function integrationSaveTitle(section: "mail" | "sms" | "sub2api"): string {
  if (section === "mail") {
    return "邮件配置";
  }
  if (section === "sms") {
    return "短信配置";
  }
  return "Sub2API";
}

function integrationSaveSuccessTitle(section: "mail" | "sms" | "sub2api"): string {
  return `${integrationSaveTitle(section)}已保存`;
}

async function saveScheduleSettings(): Promise<void> {
  if (savingSchedule.value) {
    return;
  }
  savingSchedule.value = true;
  try {
    const savedScheduleSettings = await updateScheduleSettings({
      enabled: scheduleSettings.value.enabled,
      unit: scheduleSettings.value.unit,
      every: Math.max(1, Math.round(Number(scheduleSettings.value.every || 1))),
      count: Math.max(1, Math.round(Number(scheduleSettings.value.count || 1))),
      mode: normalizeScheduleMode(scheduleSettings.value.mode),
      windowStart: String(scheduleSettings.value.windowStart || "").trim(),
      windowEnd: String(scheduleSettings.value.windowEnd || "").trim(),
    });
    scheduleSettings.value = savedScheduleSettings;
    showNotice("success", "定时任务已保存", "新的时间窗和执行频率已同步到服务端。");
  }
  catch {
    showNotice("error", "保存失败", "定时任务设置保存失败，请稍后重试。");
  }
  finally {
    savingSchedule.value = false;
  }
}

function normalizeScheduleMode(mode: ScheduleSettings["mode"]): ScheduleSettings["mode"] {
  return mode === "sequential" || mode === "continuous" ? mode : "random";
}

onMounted(() => {
  resizeObserver = new ResizeObserver(() => {
    scheduleMasonryRefresh();
  });
  for (const element of masonryContentItems.values()) {
    resizeObserver.observe(element);
  }
  void loadSettings();
});

onBeforeUnmount(() => {
  if (masonryRaf) {
    cancelAnimationFrame(masonryRaf);
    masonryRaf = 0;
  }
  resizeObserver?.disconnect();
  resizeObserver = null;
});

watch([integrationSettings, scheduleSettings], () => {
  scheduleMasonryRefresh();
}, { deep: true });

function setMasonryContentRef(key: SettingsCardKey) {
  return (element: Element | ComponentPublicInstance | null): void => {
    const existing = masonryContentItems.get(key);
    if (existing) {
      resizeObserver?.unobserve(existing);
      masonryContentItems.delete(key);
    }
    const target = resolveElement(element);
    if (target) {
      masonryContentItems.set(key, target);
      resizeObserver?.observe(target);
      scheduleMasonryRefresh();
    }
  };
}

function resolveElement(element: Element | ComponentPublicInstance | null): HTMLElement | null {
  if (element instanceof HTMLElement) {
    return element;
  }
  if (element && "$el" in element && element.$el instanceof HTMLElement) {
    return element.$el;
  }
  return null;
}

function scheduleMasonryRefresh(): void {
  if (masonryRaf) {
    return;
  }
  masonryRaf = requestAnimationFrame(() => {
    masonryRaf = 0;
    void nextTick(refreshMasonry);
  });
}

function refreshMasonry(): void {
  const nextSpans = { ...masonrySpans.value };
  let changed = false;
  for (const [key, element] of masonryContentItems) {
    const height = element.getBoundingClientRect().height;
    const span = Math.max(1, Math.ceil((height + MASONRY_GAP) / (MASONRY_ROW_HEIGHT + MASONRY_GAP)));
    if (nextSpans[key] !== span) {
      nextSpans[key] = span;
      changed = true;
    }
  }
  if (changed) {
    masonrySpans.value = nextSpans;
  }
}
</script>

<template>
  <div class="flex w-full flex-col items-start gap-4 text-(--ui-text)">
    <AppPageHeader
      eyebrow="系统设置"
      title="集成与定时任务"
      description="维护系统对接信息和自动执行规则。"
    />

    <div
      class="grid w-full items-start gap-4 grid-flow-dense auto-rows-[8px]"
      style="grid-template-columns: repeat(auto-fit, minmax(min(100%, 28rem), 1fr));"
    >
      <div class="min-w-0" :style="{ gridRowEnd: `span ${masonrySpans.mail}` }">
        <MailSettingsCard
          :ref="setMasonryContentRef('mail')"
          :model-value="integrationSettings"
          :saving="savingMail"
          @update:model-value="handleIntegrationSettingsUpdate"
          @save="saveIntegrationSettings('mail')"
        />
      </div>
      <div class="min-w-0" :style="{ gridRowEnd: `span ${masonrySpans.sms}` }">
        <SmsSettingsCard
          :ref="setMasonryContentRef('sms')"
          :model-value="integrationSettings"
          :hero-sms-countries="heroSmsCountries"
          :hero-sms-operators="heroSmsOperators"
          :sms-pool-countries="smsPoolCountries"
          :sms-pool-services="smsPoolServices"
          :sms-pool-pools="smsPoolPools"
          :hero-sms-countries-loading="heroSmsCountriesLoading"
          :hero-sms-operators-loading="heroSmsOperatorsLoading"
          :sms-pool-countries-loading="smsPoolCountriesLoading"
          :sms-pool-services-loading="smsPoolServicesLoading"
          :sms-pool-pools-loading="smsPoolPoolsLoading"
          :saving="savingSms"
          @update:model-value="handleIntegrationSettingsUpdate"
          @save="saveIntegrationSettings('sms')"
        />
      </div>
      <div class="min-w-0" :style="{ gridRowEnd: `span ${masonrySpans.sub2api}` }">
        <Sub2ApiSettingsCard
          :ref="setMasonryContentRef('sub2api')"
          :model-value="integrationSettings"
          :saving="savingSub2Api"
          @update:model-value="handleIntegrationSettingsUpdate"
          @save="saveIntegrationSettings('sub2api')"
        />
      </div>
      <div class="min-w-0" :style="{ gridRowEnd: `span ${masonrySpans.schedule}` }">
        <ScheduleSettingsCard
          :ref="setMasonryContentRef('schedule')"
          :model-value="scheduleSettings"
          :saving="savingSchedule"
          @update:model-value="scheduleSettings = $event"
          @save="saveScheduleSettings"
        />
      </div>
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
