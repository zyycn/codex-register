import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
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
  getGrizzlySmsCountries,
  getSub2ApiGroups,
  updateIntegrationSettings,
  updateNodeProxySettings,
  getScheduleSettings,
  updateScheduleSettings,
} from "@/api/settings";
import type { IntegrationSettings, NodeProxySelector, NodeProxySettings, ScheduleSettings, SmsCountry, SmsOperator, SmsPoolPool, SmsPoolService, Sub2ApiGroup } from "@/api/settings/type";
import { useSmsCodeGgCatalog } from "./use-smscode-catalog";

export function useSettingsPage(providerId?: "openai" | "grok") {
  const savingMail = ref(false);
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
  const notice = shallowRef<{ title: string; message: string; variant: "success" | "error" | "info" | "warning" } | null>(null);
  const heroSmsCountries = ref<SmsCountry[]>([]);
  const heroSmsOperators = ref<SmsOperator[]>([]);
  const smsPoolCountries = ref<SmsCountry[]>([]);
  const smsPoolServices = ref<SmsPoolService[]>([]);
  const smsPoolPools = ref<SmsPoolPool[]>([]);
  const smsBowerCountries = ref<SmsCountry[]>([]);
  const grizzlySmsCountries = ref<SmsCountry[]>([]);
  const heroSmsCountriesLoading = shallowRef(false);
  const heroSmsOperatorsLoading = shallowRef(false);
  const smsPoolCountriesLoading = shallowRef(false);
  const smsPoolServicesLoading = shallowRef(false);
  const smsPoolPoolsLoading = shallowRef(false);
  const smsBowerCountriesLoading = shallowRef(false);
  const grizzlySmsCountriesLoading = shallowRef(false);
  const sub2ApiGroups = ref<Sub2ApiGroup[]>([]);
  const sub2ApiGroupsLoading = shallowRef(false);
  const integrationSettings = ref<IntegrationSettings>({
    providerId: "grok",
    providerFlow: "oauth-only",
    signupScenario: "chatgpt",
    agentIdentityEnabled: false,
    mailProvider: "mailpool",
    mailApiBase: "",
    mailCatchmailApiBase: "https://api.catchmail.io",
    mailCatchmailDomains: [],
    mailAdminEmail: "",
    mailAdminPassword: "",
    mailDomain: "",
    smsProvider: "none",
    smsMaxSuccessfulTokenBindings: 3,
    smsCodeGgApiKey: "",
    smsCodeGgBaseUrl: "https://api.smscode.gg",
    smsCodeGgCountryId: 0,
    smsCodeGgPlatformId: 0,
    smsCodeGgProductId: 0,
    smsCodeGgCatalogProductId: 0,
    smsCodeGgOperatorId: 0,
    smsCodeGgMinPrice: "",
    smsCodeGgMaxPrice: "",
    smsCodeGgPreferProvider: "",
    smsCodeGgPolicy: "cheapest",
    smsCodeGgPollAttempts: 48,
    smsCodeGgPollIntervalMs: 5000,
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
    grizzlySmsApiKey: "",
    grizzlySmsBaseUrl: "https://api.grizzlysms.com/stubs/handler_api.php",
    grizzlySmsService: "dr",
    grizzlySmsCountry: 1,
    grizzlySmsPreferredPhoneNumber: "",
    grizzlySmsMinPrice: 0,
    grizzlySmsMaxPrice: 0.3,
    grizzlySmsPollAttempts: 48,
    grizzlySmsPollIntervalMs: 5000,
    sub2apiEnabled: false,
    sub2apiApiUrl: "",
    sub2apiApiKey: "",
    sub2apiGroupIds: "",
    sub2apiAccountPriority: 1,
    cprImportEnabled: false,
    cprImportApiUrl: "",
    cprImportAdminKey: "",
  });
  const {
    countries: smsCodeGgCountries,
    services: smsCodeGgServices,
    products: smsCodeGgProducts,
    operators: smsCodeGgOperators,
    countriesLoading: smsCodeGgCountriesLoading,
    servicesLoading: smsCodeGgServicesLoading,
    productsLoading: smsCodeGgProductsLoading,
    operatorsLoading: smsCodeGgOperatorsLoading,
    loadCatalog: loadSmsCodeGgCatalog,
    loadServices: loadSmsCodeGgServices,
    loadProducts: loadSmsCodeGgProducts,
    loadOperators: loadSmsCodeGgOperators,
  } = useSmsCodeGgCatalog(integrationSettings, providerId);
  const scheduleSettings = ref<ScheduleSettings>({
    enabled: false,
    smsInventoryMonitorEnabled: false,
    smsInventoryMonitorIntervalSeconds: 2,
    providerId: "grok",
    providerFlow: "oauth-only",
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

  type SettingsCardKey = "mail" | "sms" | "delivery" | "schedule" | "nodeProxy";
  const NODE_PROXY_DELAY_CONCURRENCY = 6;

  const route = useRoute();
  const router = useRouter();
  const activeSection = shallowRef<SettingsCardKey>("mail");
  const sectionOptions = [
    { key: "mail", label: "邮件", description: "验证码收件", icon: "icon-[mdi--email-fast-outline]" },
    { key: "sms", label: "短信", description: "接码服务", icon: "icon-[mdi--message-processing-outline]" },
    { key: "delivery", label: "交付", description: "凭据去向", icon: "icon-[mdi--tray-arrow-up]" },
    { key: "nodeProxy", label: "代理", description: "节点选择", icon: "icon-[mdi--transit-connection-variant]" },
    { key: "schedule", label: "定时", description: "任务调度", icon: "icon-[mdi--calendar-clock-outline]" },
  ] as const;
  const sectionTabs = sectionOptions.map(option => ({
    label: option.label,
    value: option.key,
    icon: option.icon,
    description: option.description,
  }));
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let heroSmsOperatorsRequestId = 0;
  let smsPoolServicesRequestId = 0;

  watch(
    () => route.query.section,
    (section) => {
      activeSection.value = normalizeSettingsSection(section);
    },
    { immediate: true },
  );

  function normalizeSettingsSection(value: unknown): SettingsCardKey {
    const normalized = String(value || "").trim();
    if (
      normalized === "mail"
      || normalized === "sms"
      || normalized === "delivery"
      || normalized === "schedule"
      || normalized === "nodeProxy"
    ) {
      return normalized;
    }
    return "mail";
  }

  function selectSection(section: SettingsCardKey): void {
    activeSection.value = section;
    void router.replace({
      query: {
        ...route.query,
        section,
      },
    });
  }

  function hideNotice(): void {
    notice.value = null;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
  }

  function showNotice(
    variant: "success" | "error" | "info" | "warning",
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
      getIntegrationSettings(providerId),
      getScheduleSettings(providerId),
      getNodeProxySettings(providerId),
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
      const response = await getSub2ApiGroups(providerId);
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
      loadSmsCodeGgCatalog(),
      loadHeroSmsCountries(),
      loadHeroSmsOperators(),
      loadSmsPoolCountries(),
      loadSmsPoolServices(),
      loadSmsPoolPools(),
      loadSmsBowerCountries(),
      loadGrizzlySmsCountries(),
    ]);
  }

  async function loadHeroSmsCountries(): Promise<void> {
    if (!canLoadHeroSmsMetadata()) {
      heroSmsCountries.value = [];
      return;
    }
    heroSmsCountriesLoading.value = true;
    try {
      const response = await getHeroSmsCountries(providerId);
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
      }, providerId);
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
      const response = await getSmsPoolCountries(providerId);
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
      }, providerId);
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
      const response = await getSmsPoolPools(providerId);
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
      const response = await getSmsBowerCountries(providerId);
      smsBowerCountries.value = response.countries;
    }
    catch {
      smsBowerCountries.value = [];
    }
    finally {
      smsBowerCountriesLoading.value = false;
    }
  }

  async function loadGrizzlySmsCountries(): Promise<void> {
    if (!canLoadGrizzlySmsMetadata()) {
      grizzlySmsCountries.value = [];
      return;
    }
    grizzlySmsCountriesLoading.value = true;
    try {
      const response = await getGrizzlySmsCountries(providerId);
      grizzlySmsCountries.value = response.countries;
    }
    catch {
      grizzlySmsCountries.value = [];
    }
    finally {
      grizzlySmsCountriesLoading.value = false;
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

  function canLoadGrizzlySmsMetadata(): boolean {
    return integrationSettings.value.smsProvider === "grizzlysms"
      && Boolean(String(integrationSettings.value.grizzlySmsApiKey || "").trim());
  }

  function canLoadSub2ApiGroups(): boolean {
    return Boolean(
      integrationSettings.value.sub2apiEnabled
      && String(integrationSettings.value.sub2apiApiUrl || "").trim()
      && String(integrationSettings.value.sub2apiApiKey || "").trim(),
    );
  }

  function handleIntegrationSettingsUpdate(nextSettings: IntegrationSettings): void {
    const currentSettings = integrationSettings.value;
    const providerChanged = currentSettings.smsProvider !== nextSettings.smsProvider;
    const smsCodeGgCountryChanged = currentSettings.smsProvider === "smscode"
      && nextSettings.smsProvider === "smscode"
      && Number(currentSettings.smsCodeGgCountryId) !== Number(nextSettings.smsCodeGgCountryId);
    const smsCodeGgPlatformChanged = currentSettings.smsProvider === "smscode"
      && nextSettings.smsProvider === "smscode"
      && Number(currentSettings.smsCodeGgPlatformId) !== Number(nextSettings.smsCodeGgPlatformId);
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
    const grizzlySmsCountriesSourceChanged = currentSettings.smsProvider === "grizzlysms"
      && nextSettings.smsProvider === "grizzlysms"
      && (
        currentSettings.grizzlySmsApiKey !== nextSettings.grizzlySmsApiKey
        || currentSettings.grizzlySmsBaseUrl !== nextSettings.grizzlySmsBaseUrl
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
    if (smsCodeGgCountryChanged) {
      void loadSmsCodeGgServices();
      return;
    }
    if (smsCodeGgPlatformChanged) {
      void Promise.all([loadSmsCodeGgProducts(), loadSmsCodeGgOperators()]);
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
    if (grizzlySmsCountriesSourceChanged) {
      void loadGrizzlySmsCountries();
    }
  }

  async function saveIntegrationSettings(section: "mail" | "sms" | "delivery"): Promise<void> {
    const savingRef = resolveIntegrationSavingRef(section);
    if (savingRef.value) {
      return;
    }
    savingRef.value = true;
    try {
      await updateIntegrationSettings({
        ...integrationSettings.value,
        ...(providerId ? { providerId } : {}),
      }, providerId);
      showNotice("success", integrationSaveSuccessTitle(section), "设置已同步到服务端。");
      if (section === "sms") {
        await loadSmsCodeGgCatalog();
      }
      if (section === "delivery") {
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

  function resolveIntegrationSavingRef(section: "mail" | "sms" | "delivery") {
    if (section === "mail") {
      return savingMail;
    }
    if (section === "sms") {
      return savingSms;
    }
    return savingSub2Api;
  }

  function integrationSaveTitle(section: "mail" | "sms" | "delivery"): string {
    if (section === "mail") {
      return "邮件配置";
    }
    if (section === "sms") {
      return "短信配置";
    }
    return "交付配置";
  }

  function integrationSaveSuccessTitle(section: "mail" | "sms" | "delivery"): string {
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
        smsInventoryMonitorEnabled: scheduleSettings.value.smsInventoryMonitorEnabled,
        smsInventoryMonitorIntervalSeconds: Math.max(2, Math.round(Number(scheduleSettings.value.smsInventoryMonitorIntervalSeconds || 2))),
        providerId: providerId ?? scheduleSettings.value.providerId,
        providerFlow: scheduleSettings.value.providerFlow,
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
      }, providerId);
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
      nodeProxySettings.value = await updateNodeProxySettings(
        normalizeNodeProxySettings(nodeProxySettings.value),
        providerId,
      );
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
      }, providerId);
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
      }, providerId);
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
      }, providerId);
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
          }, providerId);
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

  return {
    activeSection,
    sectionTabs,
    normalizeSettingsSection,
    selectSection,
    integrationSettings,
    scheduleSettings,
    nodeProxySettings,
    savingMail,
    savingSms,
    savingSub2Api,
    savingSchedule,
    savingNodeProxy,
    smsCodeGgCountries,
    smsCodeGgServices,
    smsCodeGgProducts,
    smsCodeGgOperators,
    heroSmsCountries,
    heroSmsOperators,
    smsPoolCountries,
    smsPoolServices,
    smsPoolPools,
    smsBowerCountries,
    grizzlySmsCountries,
    heroSmsCountriesLoading,
    heroSmsOperatorsLoading,
    smsCodeGgCountriesLoading,
    smsCodeGgServicesLoading,
    smsCodeGgProductsLoading,
    smsCodeGgOperatorsLoading,
    smsPoolCountriesLoading,
    smsPoolServicesLoading,
    smsPoolPoolsLoading,
    smsBowerCountriesLoading,
    grizzlySmsCountriesLoading,
    sub2ApiGroups,
    sub2ApiGroupsLoading,
    nodeProxySelectors,
    nodeProxySelectorsLoading,
    nodeProxyNodesLoading,
    nodeProxyDelays,
    testingAllNodeProxies,
    testingNodeNames,
    notice,
    hideNotice,
    handleIntegrationSettingsUpdate,
    saveIntegrationSettings,
    loadSub2ApiGroups,
    saveScheduleSettings,
    saveNodeProxySettings,
    loadNodeProxySelectors,
    loadNodeProxyNodes,
    handleNodeProxySelectorChange,
    testAllNodeProxyDelays,
    testNodeProxyDelay,
  };
}
