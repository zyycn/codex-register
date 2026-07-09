<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseNotification from "@/components/ui/BaseNotification.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import {
  getHeroSmsCountries,
  getHeroSmsOperators,
  getIntegrationSettings,
  getNodeProxyDelay,
  getNodeProxyNodes,
  getNodeProxySelectors,
  getNodeProxySettings,
  getSmsPoolCountries,
  getSmsPoolPools,
  getSmsPoolServices,
  getSmsBowerCountries,
  getSub2ApiGroups,
  updateIntegrationSettings,
  updateNodeProxySettings,
  getScheduleSettings,
  updateScheduleSettings,
} from "@/api/settings";
import type { IntegrationSettings, NodeProxySelector, NodeProxySettings, ScheduleSettings, SmsCountry, SmsOperator, SmsPoolPool, SmsPoolService, Sub2ApiGroup } from "@/api/settings/type";
import MailSettingsCard from "./components/MailSettingsCard.vue";
import NodeProxySettingsCard from "./components/NodeProxySettingsCard.vue";
import RegistrationSettingsCard from "./components/RegistrationSettingsCard.vue";
import ScheduleSettingsCard from "./components/ScheduleSettingsCard.vue";
import SmsSettingsCard from "./components/SmsSettingsCard.vue";
import Sub2ApiSettingsCard from "./components/Sub2ApiSettingsCard.vue";
import type { SettingsNotice } from "./types";

const savingMail = ref(false);
const savingRegistration = ref(false);
const savingSms = ref(false);
const savingSub2Api = ref(false);
const savingSchedule = ref(false);
const savingNodeProxy = ref(false);
const nodeProxySelectorsLoading = shallowRef(false);
const nodeProxyNodesLoading = shallowRef(false);
const testingAllNodeProxies = shallowRef(false);
const testingNodeNames = ref<string[]>([]);
const nodeProxySelectors = ref<NodeProxySelector[]>([]);
const nodeProxyDelays = ref<Record<string, number | null>>({});
const notice = ref<SettingsNotice | null>(null);
const heroSmsCountries = ref<SmsCountry[]>([]);
const heroSmsOperators = ref<SmsOperator[]>([]);
const smsPoolCountries = ref<SmsCountry[]>([]);
const smsPoolServices = ref<SmsPoolService[]>([]);
const smsPoolPools = ref<SmsPoolPool[]>([]);
const smsBowerCountries = ref<SmsCountry[]>([]);
const heroSmsCountriesLoading = shallowRef(false);
const heroSmsOperatorsLoading = shallowRef(false);
const smsPoolCountriesLoading = shallowRef(false);
const smsPoolServicesLoading = shallowRef(false);
const smsPoolPoolsLoading = shallowRef(false);
const smsBowerCountriesLoading = shallowRef(false);
const sub2ApiGroups = ref<Sub2ApiGroup[]>([]);
const sub2ApiGroupsLoading = shallowRef(false);
const integrationSettings = ref<IntegrationSettings>({
  automationSource: "openai-codex",
  signupScenario: "chatgpt",
  mailProvider: "mailpool",
  mailApiBase: "",
  mailAdminEmail: "",
  mailAdminPassword: "",
  mailDomain: "",
  smsProvider: "none",
  smsMaxSuccessfulTokenBindings: 3,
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
  smsPoolPreferredPhoneNumber: "",
  smsPoolMaxPrice: 0.3,
  smsPoolPricingOption: 1,
  smsPoolPollAttempts: 48,
  smsPoolPollIntervalMs: 5000,
  smsBowerApiKey: "",
  smsBowerBaseUrl: "https://smsbower.page/stubs/handler_api.php",
  smsBowerService: "dr",
  smsBowerCountry: 1,
  smsBowerPreferredPhoneNumber: "",
  smsBowerMinPrice: 0,
  smsBowerMaxPrice: 0.3,
  smsBowerPollAttempts: 48,
  smsBowerPollIntervalMs: 5000,
  sub2apiEnabled: false,
  sub2apiApiUrl: "",
  sub2apiApiKey: "",
  sub2apiGroupIds: "",
  sub2apiAccountPriority: 1,
  cprImportEnabled: false,
  cprImportApiUrl: "",
  cprImportAdminKey: "",
  openaiChatgptWorkspaceIds: "",
  openaiChatgptWorkspaceAction: "request",
  grokWebchat2ApiUrl: "",
  grokWebchat2ApiAdminKey: "",
});
const scheduleSettings = ref<ScheduleSettings>({
  enabled: false,
  sub2apiErrorMonitorEnabled: false,
  sub2apiErrorMonitorEveryMinutes: 10,
  smsInventoryMonitorEnabled: false,
  smsInventoryMonitorIntervalSeconds: 2,
  unit: "minutes",
  every: 60,
  count: 1,
  sequentialTaskIntervalMinutes: 5,
  mode: "random",
  windowStart: "",
  windowEnd: "",
});
const nodeProxySettings = ref<NodeProxySettings>({
  enabled: false,
  controllerUrl: "http://127.0.0.1:9090",
  secret: "",
  selector: "GLOBAL",
  selectors: ["GLOBAL"],
  nodes: [],
});

type SettingsCardKey = "registration" | "mail" | "sms" | "source" | "schedule" | "nodeProxy";
const NODE_PROXY_DELAY_CONCURRENCY = 6;

const activeSection = shallowRef<SettingsCardKey>("registration");
const sectionOptions: Array<{ key: SettingsCardKey; label: string }> = [
  { key: "registration", label: "注册" },
  { key: "mail", label: "邮件" },
  { key: "sms", label: "短信" },
  { key: "source", label: "来源" },
  { key: "schedule", label: "定时" },
  { key: "nodeProxy", label: "节点代理" },
];
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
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
  const [nextIntegrationSettings, nextScheduleSettings, nextNodeProxySettings] = await Promise.all([
    getIntegrationSettings(),
    getScheduleSettings(),
    getNodeProxySettings(),
  ]);
  integrationSettings.value = nextIntegrationSettings;
  scheduleSettings.value = nextScheduleSettings;
  nodeProxySettings.value = nextNodeProxySettings;
  await Promise.all([
    loadSmsMetadata(),
    loadNodeProxySelectors({ silent: true }),
    loadSub2ApiGroups({ silent: true }),
  ]);
}

async function loadSub2ApiGroups(options: { silent?: boolean } = {}): Promise<void> {
  if (sub2ApiGroupsLoading.value) {
    return;
  }
  if (!canLoadSub2ApiGroups()) {
    sub2ApiGroups.value = [];
    return;
  }
  sub2ApiGroupsLoading.value = true;
  try {
    const response = await getSub2ApiGroups();
    sub2ApiGroups.value = response.groups;
    if (!options.silent) {
      showNotice("success", "Sub2API 分组已更新", `已拉取 ${response.groups.length} 个分组。`);
    }
  }
  catch {
    sub2ApiGroups.value = [];
    if (!options.silent) {
      showNotice("error", "拉取失败", "无法读取 Sub2API 分组，请检查 URL 和 Key。");
    }
  }
  finally {
    sub2ApiGroupsLoading.value = false;
  }
}

async function loadSmsMetadata(): Promise<void> {
  await Promise.all([
    loadHeroSmsCountries(),
    loadHeroSmsOperators(),
    loadSmsPoolCountries(),
    loadSmsPoolServices(),
    loadSmsPoolPools(),
    loadSmsBowerCountries(),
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

async function loadSmsBowerCountries(): Promise<void> {
  if (!canLoadSmsBowerMetadata()) {
    smsBowerCountries.value = [];
    return;
  }
  smsBowerCountriesLoading.value = true;
  try {
    const response = await getSmsBowerCountries();
    smsBowerCountries.value = response.countries;
  }
  catch {
    smsBowerCountries.value = [];
  }
  finally {
    smsBowerCountriesLoading.value = false;
  }
}

function canLoadHeroSmsMetadata(): boolean {
  return integrationSettings.value.smsProvider === "herosms"
    && Boolean(String(integrationSettings.value.heroSmsApiKey || "").trim());
}

function canLoadSmsPoolMetadata(): boolean {
  return integrationSettings.value.smsProvider === "sms-pool";
}

function canLoadSmsBowerMetadata(): boolean {
  return integrationSettings.value.smsProvider === "smsbower"
    && Boolean(String(integrationSettings.value.smsBowerApiKey || "").trim());
}

function canLoadSub2ApiGroups(): boolean {
  return Boolean(
    String(integrationSettings.value.sub2apiApiUrl || "").trim()
    && String(integrationSettings.value.sub2apiApiKey || "").trim(),
  );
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
  const smsBowerCountriesSourceChanged = currentSettings.smsProvider === "smsbower"
    && nextSettings.smsProvider === "smsbower"
    && (
      currentSettings.smsBowerApiKey !== nextSettings.smsBowerApiKey
      || currentSettings.smsBowerBaseUrl !== nextSettings.smsBowerBaseUrl
    );
  const sub2ApiSourceChanged = currentSettings.sub2apiApiUrl !== nextSettings.sub2apiApiUrl
    || currentSettings.sub2apiApiKey !== nextSettings.sub2apiApiKey;

  integrationSettings.value = heroOperatorsSourceChanged
    ? { ...nextSettings, heroSmsOperator: "" }
    : nextSettings;

  if (sub2ApiSourceChanged) {
    sub2ApiGroups.value = [];
  }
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
  if (smsBowerCountriesSourceChanged) {
    void loadSmsBowerCountries();
  }
}

async function saveIntegrationSettings(section: "registration" | "mail" | "sms" | "source"): Promise<void> {
  const savingRef = resolveIntegrationSavingRef(section);
  if (savingRef.value) {
    return;
  }
  savingRef.value = true;
  try {
    await updateIntegrationSettings(integrationSettings.value);
    showNotice("success", integrationSaveSuccessTitle(section), "设置已同步到服务端。");
    if (section === "source" && integrationSettings.value.automationSource !== "grok") {
      await loadSub2ApiGroups({ silent: true });
    }
  }
  catch {
    showNotice("error", "保存失败", `${integrationSaveTitle(section)}保存失败，请稍后重试。`);
  }
  finally {
    savingRef.value = false;
  }
}

function resolveIntegrationSavingRef(section: "registration" | "mail" | "sms" | "source") {
  if (section === "registration") {
    return savingRegistration;
  }
  if (section === "mail") {
    return savingMail;
  }
  if (section === "sms") {
    return savingSms;
  }
  return savingSub2Api;
}

function integrationSaveTitle(section: "registration" | "mail" | "sms" | "source"): string {
  if (section === "registration") {
    return "注册模式";
  }
  if (section === "mail") {
    return "邮件配置";
  }
  if (section === "sms") {
    return "短信配置";
  }
  return "来源配置";
}

function integrationSaveSuccessTitle(section: "registration" | "mail" | "sms" | "source"): string {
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
      sub2apiErrorMonitorEnabled: scheduleSettings.value.sub2apiErrorMonitorEnabled,
      sub2apiErrorMonitorEveryMinutes: Math.max(1, Math.round(Number(scheduleSettings.value.sub2apiErrorMonitorEveryMinutes || 10))),
      smsInventoryMonitorEnabled: scheduleSettings.value.smsInventoryMonitorEnabled,
      smsInventoryMonitorIntervalSeconds: Math.max(2, Math.round(Number(scheduleSettings.value.smsInventoryMonitorIntervalSeconds || 2))),
      unit: scheduleSettings.value.unit,
      every: Math.max(1, Math.round(Number(scheduleSettings.value.every || 1))),
      count: Math.max(1, Math.round(Number(scheduleSettings.value.count || 1))),
      sequentialTaskIntervalMinutes: Math.max(
        1,
        Math.round(Number(scheduleSettings.value.sequentialTaskIntervalMinutes || 5)),
      ),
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

async function saveNodeProxySettings(): Promise<void> {
  if (savingNodeProxy.value) {
    return;
  }
  savingNodeProxy.value = true;
  try {
    nodeProxySettings.value = await updateNodeProxySettings(normalizeNodeProxySettings(nodeProxySettings.value));
    showNotice("success", "节点代理已保存", "节点代理配置已同步到服务端。");
  }
  catch {
    showNotice("error", "保存失败", "节点代理设置保存失败，请稍后重试。");
  }
  finally {
    savingNodeProxy.value = false;
  }
}

async function loadNodeProxySelectors(options: { silent?: boolean } = {}): Promise<void> {
  if (nodeProxySelectorsLoading.value) {
    return;
  }
  nodeProxySelectorsLoading.value = true;
  try {
    const response = await getNodeProxySelectors({
      controllerUrl: nodeProxySettings.value.controllerUrl,
      secret: nodeProxySettings.value.secret,
    });
    nodeProxySelectors.value = response.selectors;
    if (
      nodeProxySettings.value.selector
      && !response.selectors.some(selector => selector.name === nodeProxySettings.value.selector)
      && response.selectors.length > 0
    ) {
      nodeProxySettings.value = {
        ...nodeProxySettings.value,
        selector: response.selectors[0].name,
        selectors: [response.selectors[0].name],
        nodes: [],
      };
      nodeProxyDelays.value = {};
      await loadNodeProxyNodes({ silent: true });
    }
    if (!options.silent) {
      showNotice("success", "策略组已更新", `已从 Clash 控制接口拉取 ${response.selectors.length} 个策略组。`);
    }
  }
  catch {
    nodeProxySelectors.value = [];
    if (!options.silent) {
      showNotice("error", "拉取失败", "无法从 Clash 控制接口读取策略组，请检查控制地址和 Secret。");
    }
  }
  finally {
    nodeProxySelectorsLoading.value = false;
  }
}

async function handleNodeProxySelectorChange(selector: string): Promise<void> {
  nodeProxySettings.value = {
    ...nodeProxySettings.value,
    selector,
    selectors: [selector, ...nodeProxySettings.value.selectors.filter(item => item !== selector)],
    nodes: [],
  };
  nodeProxyDelays.value = {};
  await loadNodeProxyNodes({ silent: true });
}

async function loadNodeProxyNodes(options: { silent?: boolean } = {}): Promise<void> {
  if (nodeProxyNodesLoading.value) {
    return;
  }
  nodeProxyNodesLoading.value = true;
  try {
    const response = await getNodeProxyNodes({
      controllerUrl: nodeProxySettings.value.controllerUrl,
      secret: nodeProxySettings.value.secret,
      selector: nodeProxySettings.value.selector,
    });
    const currentState = new Map(nodeProxySettings.value.nodes.map(node => [node.name, node.enabled]));
    nodeProxySettings.value = {
      ...nodeProxySettings.value,
      nodes: response.nodes.map(node => ({
        name: node.name,
        enabled: currentState.get(node.name) ?? true,
      })),
    };
    nodeProxyDelays.value = Object.fromEntries(
      Object.entries(nodeProxyDelays.value).filter(([name]) => response.nodes.some(node => node.name === name)),
    );
    if (!options.silent) {
      showNotice("success", "节点已更新", `已从 Clash 控制接口拉取 ${response.nodes.length} 个节点。`);
    }
  }
  catch {
    if (!options.silent) {
      showNotice("error", "拉取失败", "无法从 Clash 控制接口读取节点，请检查控制地址、Secret 和选择器。");
    }
  }
  finally {
    nodeProxyNodesLoading.value = false;
  }
}

async function testNodeProxyDelay(name: string): Promise<void> {
  if (testingNodeNames.value.length || testingAllNodeProxies.value) {
    return;
  }
  testingNodeNames.value = [name];
  try {
    const result = await getNodeProxyDelay({
      name,
      controllerUrl: nodeProxySettings.value.controllerUrl,
      secret: nodeProxySettings.value.secret,
    });
    nodeProxyDelays.value = {
      ...nodeProxyDelays.value,
      [name]: result.ok ? result.delayMs : null,
    };
  }
  catch {
    nodeProxyDelays.value = {
      ...nodeProxyDelays.value,
      [name]: null,
    };
  }
  finally {
    testingNodeNames.value = [];
  }
}

async function testAllNodeProxyDelays(): Promise<void> {
  if (testingAllNodeProxies.value || testingNodeNames.value.length) {
    return;
  }
  const nodes = nodeProxySettings.value.nodes.map(node => node.name).filter(Boolean);
  if (nodes.length === 0) {
    return;
  }
  testingAllNodeProxies.value = true;
  const nextDelays = { ...nodeProxyDelays.value };
  try {
    let nextIndex = 0;
    const runNext = async (): Promise<void> => {
      const index = nextIndex;
      nextIndex += 1;
      const name = nodes[index];
      if (!name) {
        return;
      }
      testingNodeNames.value = [...testingNodeNames.value, name];
      try {
        const result = await getNodeProxyDelay({
          name,
          controllerUrl: nodeProxySettings.value.controllerUrl,
          secret: nodeProxySettings.value.secret,
        });
        nextDelays[name] = result.ok ? result.delayMs : null;
      }
      catch {
        nextDelays[name] = null;
      }
      testingNodeNames.value = testingNodeNames.value.filter(item => item !== name);
      nodeProxyDelays.value = { ...nextDelays };
      await runNext();
    };
    await Promise.all(
      Array.from({ length: Math.min(NODE_PROXY_DELAY_CONCURRENCY, nodes.length) }, () => runNext()),
    );
  }
  finally {
    testingNodeNames.value = [];
    testingAllNodeProxies.value = false;
  }
}

function normalizeNodeProxySettings(value: NodeProxySettings): NodeProxySettings {
  const seen = new Set<string>();
  const nodes = value.nodes
    .map(node => ({ name: String(node.name || "").trim(), enabled: Boolean(node.enabled) }))
    .filter((node) => {
      if (!node.name || seen.has(node.name)) {
        return false;
      }
      seen.add(node.name);
      return true;
    });
  return {
    enabled: Boolean(value.enabled),
    controllerUrl: String(value.controllerUrl || "http://127.0.0.1:9090").trim(),
    secret: String(value.secret || "").trim(),
    selector: String(value.selector || "GLOBAL").trim() || "GLOBAL",
    selectors: normalizeNodeProxySelectors(value.selectors, value.selector),
    nodes,
  };
}

function normalizeNodeProxySelectors(selectors: string[] | undefined, fallbackSelector: string): string[] {
  const fallback = String(fallbackSelector || "GLOBAL").trim() || "GLOBAL";
  const seen = new Set<string>();
  const normalized = (Array.isArray(selectors) ? selectors : [fallback])
    .map(selector => String(selector || "").trim())
    .filter((selector) => {
      if (!selector || seen.has(selector)) {
        return false;
      }
      seen.add(selector);
      return true;
    });
  return normalized.length > 0 ? normalized : [fallback];
}

function normalizeScheduleMode(mode: ScheduleSettings["mode"]): ScheduleSettings["mode"] {
  return mode === "sequential" || mode === "continuous" ? mode : "random";
}

onMounted(() => {
  void loadSettings();
});

onBeforeUnmount(() => {
  if (noticeTimer) {
    clearTimeout(noticeTimer);
    noticeTimer = null;
  }
});
</script>

<template>
  <div class="flex w-full flex-col items-start gap-4 text-(--ui-text) xl:h-full xl:min-h-0 xl:overflow-hidden">
    <AppPageHeader
      eyebrow="系统设置"
      title="集成与定时任务"
      description="维护系统对接信息和自动执行规则。"
    />

    <div class="flex w-full max-w-7xl min-h-0 flex-1 flex-col xl:overflow-hidden">
      <div class="mb-4 inline-flex max-w-full shrink-0 flex-wrap gap-2 rounded-(--ui-radius-sm) border border-(--ui-border) bg-(--ui-surface-muted) p-1">
        <BaseButton
          v-for="option in sectionOptions"
          :key="option.key"
          size="sm"
          variant="outline"
          :active="activeSection === option.key"
          @click="activeSection = option.key"
        >
          {{ option.label }}
        </BaseButton>
      </div>

      <div v-if="activeSection === 'registration'" class="w-full min-w-0">
        <RegistrationSettingsCard
          :model-value="integrationSettings"
          :saving="savingRegistration"
          @update:model-value="handleIntegrationSettingsUpdate"
          @save="saveIntegrationSettings('registration')"
        />
      </div>
      <div v-else-if="activeSection === 'mail'" class="w-full min-w-0">
        <MailSettingsCard
          :model-value="integrationSettings"
          :saving="savingMail"
          @update:model-value="handleIntegrationSettingsUpdate"
          @save="saveIntegrationSettings('mail')"
        />
      </div>
      <div v-else-if="activeSection === 'sms'" class="w-full min-w-0">
        <SmsSettingsCard
          :model-value="integrationSettings"
          :hero-sms-countries="heroSmsCountries"
          :hero-sms-operators="heroSmsOperators"
          :sms-pool-countries="smsPoolCountries"
          :sms-pool-services="smsPoolServices"
          :sms-pool-pools="smsPoolPools"
          :sms-bower-countries="smsBowerCountries"
          :hero-sms-countries-loading="heroSmsCountriesLoading"
          :hero-sms-operators-loading="heroSmsOperatorsLoading"
          :sms-pool-countries-loading="smsPoolCountriesLoading"
          :sms-pool-services-loading="smsPoolServicesLoading"
          :sms-pool-pools-loading="smsPoolPoolsLoading"
          :sms-bower-countries-loading="smsBowerCountriesLoading"
          :saving="savingSms"
          @update:model-value="handleIntegrationSettingsUpdate"
          @save="saveIntegrationSettings('sms')"
        />
      </div>
      <div v-else-if="activeSection === 'source'" class="w-full min-w-0">
        <Sub2ApiSettingsCard
          :model-value="integrationSettings"
          :saving="savingSub2Api"
          :groups="sub2ApiGroups"
          :loading-groups="sub2ApiGroupsLoading"
          @update:model-value="handleIntegrationSettingsUpdate"
          @load-groups="loadSub2ApiGroups"
          @save="saveIntegrationSettings('source')"
        />
      </div>
      <div v-else-if="activeSection === 'schedule'" class="w-full min-w-0">
        <ScheduleSettingsCard
          :model-value="scheduleSettings"
          :saving="savingSchedule"
          @update:model-value="scheduleSettings = $event"
          @save="saveScheduleSettings"
        />
      </div>
      <div v-else class="flex w-full min-w-0 xl:min-h-0 xl:flex-1 xl:overflow-hidden">
        <NodeProxySettingsCard
          :model-value="nodeProxySettings"
          :saving="savingNodeProxy"
          :loading-selectors="nodeProxySelectorsLoading"
          :loading-nodes="nodeProxyNodesLoading"
          :testing-all-nodes="testingAllNodeProxies"
          :testing-node-names="testingNodeNames"
          :selectors="nodeProxySelectors"
          :node-delays="nodeProxyDelays"
          @update:model-value="nodeProxySettings = $event"
          @load-selectors="loadNodeProxySelectors"
          @load-nodes="loadNodeProxyNodes"
          @selector-change="handleNodeProxySelectorChange"
          @test-all-nodes="testAllNodeProxyDelays"
          @test-node="testNodeProxyDelay"
          @save="saveNodeProxySettings"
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
