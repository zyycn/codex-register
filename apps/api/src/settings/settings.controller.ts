import { Body, Controller, Get, Put, Query } from "@nestjs/common";

import {
  getHeroSmsCountries as fetchHeroSmsCountries,
  getHeroSmsOperators as fetchHeroSmsOperators,
} from "../automation/sms/hero-sms";
import {
  getSmsPoolCountries as fetchSmsPoolCountries,
  getLocalSmsPoolCountries,
  getSmsPoolPools as fetchSmsPoolPools,
  getSmsPoolServices as fetchSmsPoolServices,
} from "../automation/sms/sms-pool";
import { getSmsBowerCountries as fetchSmsBowerCountries } from "../automation/sms/smsbower";
import { NodeProxyService } from "../integrations/node-proxy/node-proxy.service";
import { Sub2ApiService } from "../integrations/sub2api/sub2api.service";
import {
  DB_BACKED_MAIL_FIELDS,
  DB_BACKED_SMS_FIELDS,
  DB_BACKED_SOURCE_FIELDS,
  DB_BACKED_AUTOMATION_FIELDS,
  normalizeSmsMaxSuccessfulTokenBindings,
  normalizeAutomationSource,
  normalizeMailProvider,
  normalizeOpenAiWorkspaceAction,
  normalizeSignupScenario,
  normalizeSmsProvider,
} from "../common/automation-config";
import type { RuntimeAutomationOverrides, RuntimeConfigOverrides, RuntimeMailOverrides, RuntimeSmsOverrides, RuntimeSourceOverrides } from "../common/automation-config";
import {
  defaultRuntimeNodeProxyConfig,
  defaultRuntimeScheduleConfig,
  normalizeRuntimeNodeProxyConfig,
  normalizeScheduleMode,
  normalizeScheduleIntervalForMode,
  normalizeRuntimeScheduleConfig,
  RUNTIME_AUTOMATION_SETTINGS_KEY,
  RUNTIME_CPR_IMPORT_SETTINGS_KEY,
  RUNTIME_MAIL_SETTINGS_KEY,
  RUNTIME_NODE_PROXY_SETTINGS_KEY,
  RUNTIME_SCHEDULE_SETTINGS_KEY,
  RUNTIME_SOURCE_SETTINGS_KEY,
  RUNTIME_SMS_SETTINGS_KEY,
  RUNTIME_SUB2API_SETTINGS_KEY,
  RuntimeNodeProxyConfig,
  RuntimeScheduleConfig,
  SettingsService,
} from "./settings.service";
import { UpdateConfigDto } from "./dto/update-config.dto";
import { UpdateScheduleDto } from "./dto/update-schedule.dto";

@Controller("settings")
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly nodeProxy?: NodeProxyService,
    private readonly sub2api?: Sub2ApiService,
  ) {}

  @Get("integrations")
  async getIntegrations(): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeMail = runtimeOverrides.mail ?? {};
    const runtimeSms = runtimeOverrides.sms ?? {};
    return {
      automationSource: normalizeAutomationSource(runtimeOverrides.automationSource),
      signupScenario: normalizeSignupScenario(runtimeOverrides.signupScenario),
      mailProvider: normalizeMailProvider(runtimeMail.provider),
      mailApiBase: String(runtimeMail.apiBase ?? ""),
      mailAdminEmail: String(runtimeMail.adminEmail ?? ""),
      mailAdminPassword: String(runtimeMail.adminPassword ?? ""),
      mailDomain: String(runtimeMail.domain ?? ""),
      smsProvider: normalizeSmsProvider(runtimeSms.provider),
      smsMaxSuccessfulTokenBindings: normalizeSmsMaxSuccessfulTokenBindings(runtimeSms.smsMaxSuccessfulTokenBindings),
      heroSmsApiKey: String(runtimeSms.heroSmsApiKey ?? ""),
      heroSmsBaseUrl: String(runtimeSms.heroSmsBaseUrl ?? "https://hero-sms.com/stubs/handler_api.php"),
      heroSmsService: String(runtimeSms.heroSmsService ?? "dr"),
      heroSmsCountry: Number(runtimeSms.heroSmsCountry ?? 182),
      heroSmsOperator: String(runtimeSms.heroSmsOperator ?? ""),
      heroSmsMinPrice: Number(runtimeSms.heroSmsMinPrice ?? 0),
      heroSmsMaxPrice: Number(runtimeSms.heroSmsMaxPrice ?? 0.3),
      heroSmsPollAttempts: Number(runtimeSms.heroSmsPollAttempts ?? 48),
      heroSmsPollIntervalMs: Number(runtimeSms.heroSmsPollIntervalMs ?? 5000),
      smsPoolApiKey: String(runtimeSms.smsPoolApiKey ?? ""),
      smsPoolBaseUrl: String(runtimeSms.smsPoolBaseUrl ?? "https://api.smspool.net"),
      smsPoolService: String(runtimeSms.smsPoolService ?? "671"),
      smsPoolCountry: Number(runtimeSms.smsPoolCountry ?? 1),
      smsPoolPool: String(runtimeSms.smsPoolPool ?? ""),
      smsPoolPreferredPhoneNumber: normalizePhoneNumberDigits(runtimeSms.smsPoolPreferredPhoneNumber),
      smsPoolMaxPrice: Number(runtimeSms.smsPoolMaxPrice ?? 0.3),
      smsPoolPricingOption: normalizeSmsPoolPricingOption(runtimeSms.smsPoolPricingOption),
      smsPoolPollAttempts: Number(runtimeSms.smsPoolPollAttempts ?? 48),
      smsPoolPollIntervalMs: Number(runtimeSms.smsPoolPollIntervalMs ?? 5000),
      smsBowerApiKey: String(runtimeSms.smsBowerApiKey ?? ""),
      smsBowerBaseUrl: String(runtimeSms.smsBowerBaseUrl ?? "https://smsbower.page/stubs/handler_api.php"),
      smsBowerService: String(runtimeSms.smsBowerService ?? "dr"),
      smsBowerCountry: Number(runtimeSms.smsBowerCountry ?? 1),
      smsBowerPreferredPhoneNumber: normalizePhoneNumberDigits(runtimeSms.smsBowerPreferredPhoneNumber),
      smsBowerMinPrice: Number(runtimeSms.smsBowerMinPrice ?? 0),
      smsBowerMaxPrice: Number(runtimeSms.smsBowerMaxPrice ?? 0.3),
      smsBowerPollAttempts: Number(runtimeSms.smsBowerPollAttempts ?? 48),
      smsBowerPollIntervalMs: Number(runtimeSms.smsBowerPollIntervalMs ?? 5000),
      sub2apiEnabled: Boolean(runtimeOverrides.sub2apiEnabled ?? false),
      sub2apiApiUrl: String(runtimeOverrides.sub2apiApiUrl ?? ""),
      sub2apiApiKey: String(runtimeOverrides.sub2apiApiKey ?? ""),
      sub2apiGroupIds: String(runtimeOverrides.sub2apiGroupIds ?? ""),
      sub2apiAccountPriority: normalizeNonNegativeInteger(runtimeOverrides.sub2apiAccountPriority, 1),
      cprImportEnabled: Boolean(runtimeOverrides.cprImportEnabled ?? false),
      cprImportApiUrl: String(runtimeOverrides.cprImportApiUrl ?? ""),
      cprImportAdminKey: String(runtimeOverrides.cprImportAdminKey ?? ""),
      openaiChatgptWorkspaceIds: String(runtimeOverrides.openaiChatgptWorkspaceIds ?? ""),
      openaiChatgptWorkspaceAction: normalizeOpenAiWorkspaceAction(runtimeOverrides.openaiChatgptWorkspaceAction),
      grokWebchat2ApiUrl: String(runtimeOverrides.grokWebchat2ApiUrl ?? ""),
      grokWebchat2ApiAdminKey: String(runtimeOverrides.grokWebchat2ApiAdminKey ?? ""),
    };
  }

  @Get("sub2api/groups")
  async getSub2ApiGroups(): Promise<Record<string, unknown>> {
    if (!this.sub2api) {
      return { groups: [] };
    }
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const groups = await this.sub2api.listGroups({
      apiUrl: String(runtimeOverrides.sub2apiApiUrl ?? "").trim(),
      apiKey: String(runtimeOverrides.sub2apiApiKey ?? "").trim(),
    });
    return { groups };
  }

  @Get("sms/countries")
  async getSmsCountries(): Promise<Record<string, unknown>> {
    return this.getHeroSmsCountries();
  }

  @Get("hero-sms/countries")
  async getHeroSmsCountries(): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeSms = runtimeOverrides.sms ?? {};
    if (normalizeSmsProvider(runtimeSms.provider) !== "herosms") {
      return { countries: [] };
    }
    const apiKey = String(runtimeSms.heroSmsApiKey ?? "").trim();
    if (!apiKey) {
      return { countries: [] };
    }
    const countries = await fetchHeroSmsCountries({
      apiKey,
      baseUrl: String(runtimeSms.heroSmsBaseUrl ?? "https://hero-sms.com/stubs/handler_api.php"),
    });
    return { countries };
  }

  @Get("sms/operators")
  async getSmsOperators(
    @Query("service") serviceQuery?: string,
    @Query("country") countryQuery?: string,
  ): Promise<Record<string, unknown>> {
    return this.getHeroSmsOperators(serviceQuery, countryQuery);
  }

  @Get("hero-sms/operators")
  async getHeroSmsOperators(
    @Query("service") serviceQuery?: string,
    @Query("country") countryQuery?: string,
  ): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeSms = runtimeOverrides.sms ?? {};
    const provider = normalizeSmsProvider(runtimeSms.provider);
    if (provider !== "herosms") {
      return { operators: [] };
    }
    const apiKey = String(runtimeSms.heroSmsApiKey ?? "").trim();
    if (!apiKey) {
      return { operators: [] };
    }
    const service = String(serviceQuery || runtimeSms.heroSmsService || "dr").trim() || "dr";
    const country = normalizePositiveNumber(countryQuery, Number(runtimeSms.heroSmsCountry ?? 182));
    const operators = await fetchHeroSmsOperators({
      apiKey,
      baseUrl: String(runtimeSms.heroSmsBaseUrl ?? "https://hero-sms.com/stubs/handler_api.php"),
    }, {
      service,
      country,
    });
    return { operators };
  }

  @Get("sms-pool/countries")
  async getSmsPoolCountries(): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeSms = runtimeOverrides.sms ?? {};
    const countries = await fetchSmsPoolCountries({
      baseUrl: String(runtimeSms.smsPoolBaseUrl ?? "https://api.smspool.net"),
    }).catch(() => getLocalSmsPoolCountries());
    return { countries };
  }

  @Get("sms-pool/services")
  async getSmsPoolServices(
    @Query("country") countryQuery?: string,
  ): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeSms = runtimeOverrides.sms ?? {};
    const country = normalizePositiveNumber(countryQuery, Number(runtimeSms.smsPoolCountry ?? 1));
    const services = await fetchSmsPoolServices({
      baseUrl: String(runtimeSms.smsPoolBaseUrl ?? "https://api.smspool.net"),
    }, {
      country,
    }).catch(() => []);
    return { services };
  }

  @Get("sms-pool/pools")
  async getSmsPoolPools(): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeSms = runtimeOverrides.sms ?? {};
    const pools = await fetchSmsPoolPools({
      baseUrl: String(runtimeSms.smsPoolBaseUrl ?? "https://api.smspool.net"),
    }).catch(() => []);
    return { pools };
  }

  @Get("smsbower/countries")
  async getSmsBowerCountries(): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeSms = runtimeOverrides.sms ?? {};
    if (normalizeSmsProvider(runtimeSms.provider) !== "smsbower") {
      return { countries: [] };
    }
    const apiKey = String(runtimeSms.smsBowerApiKey ?? "").trim();
    if (!apiKey) {
      return { countries: [] };
    }
    const countries = await fetchSmsBowerCountries({
      apiKey,
      baseUrl: String(runtimeSms.smsBowerBaseUrl ?? "https://smsbower.page/stubs/handler_api.php"),
    });
    return { countries };
  }

  @Put("integrations")
  async updateIntegrations(@Body() body: UpdateConfigDto): Promise<{ ok: boolean }> {
    const runtimeOverrides = await this.loadRuntimeOverrides();
    const runtimeMail = { ...(runtimeOverrides.mail ?? {}) };
    const runtimeSms = { ...(runtimeOverrides.sms ?? {}) };
    const runtimeSource: RuntimeSourceOverrides = {
      automationSource: normalizeAutomationSource(runtimeOverrides.automationSource),
      openaiChatgptWorkspaceIds: String(runtimeOverrides.openaiChatgptWorkspaceIds ?? ""),
      openaiChatgptWorkspaceAction: normalizeOpenAiWorkspaceAction(runtimeOverrides.openaiChatgptWorkspaceAction),
      grokWebchat2ApiUrl: String(runtimeOverrides.grokWebchat2ApiUrl ?? ""),
      grokWebchat2ApiAdminKey: String(runtimeOverrides.grokWebchat2ApiAdminKey ?? ""),
    };
    const runtimeAutomation: RuntimeAutomationOverrides = {
      signupScenario: normalizeSignupScenario(runtimeOverrides.signupScenario),
    };

    if (body.automationSource !== undefined) {
      runtimeSource.automationSource = normalizeAutomationSource(body.automationSource);
    }
    if (body.signupScenario !== undefined) {
      runtimeAutomation.signupScenario = normalizeSignupScenario(body.signupScenario);
    }
    if (body.grokWebchat2ApiUrl !== undefined) {
      runtimeSource.grokWebchat2ApiUrl = String(body.grokWebchat2ApiUrl ?? "").trim();
    }
    if (body.grokWebchat2ApiAdminKey !== undefined) {
      runtimeSource.grokWebchat2ApiAdminKey = String(body.grokWebchat2ApiAdminKey ?? "").trim();
    }
    if (body.openaiChatgptWorkspaceIds !== undefined) {
      runtimeSource.openaiChatgptWorkspaceIds = String(body.openaiChatgptWorkspaceIds ?? "").trim();
    }
    if (body.openaiChatgptWorkspaceAction !== undefined) {
      runtimeSource.openaiChatgptWorkspaceAction = normalizeOpenAiWorkspaceAction(body.openaiChatgptWorkspaceAction);
    }

    if (body.mailProvider !== undefined) {
      runtimeMail.provider = normalizeMailProvider(body.mailProvider);
    }
    if (body.mailApiBase !== undefined) {
      runtimeMail.apiBase = body.mailApiBase;
    }
    if (body.mailAdminEmail !== undefined) {
      runtimeMail.adminEmail = body.mailAdminEmail;
    }
    if (body.mailAdminPassword !== undefined) {
      runtimeMail.adminPassword = body.mailAdminPassword;
    }
    if (body.mailDomain !== undefined) {
      runtimeMail.domain = body.mailDomain;
    }
    if (body.smsProvider !== undefined) {
      runtimeSms.provider = normalizeSmsProvider(body.smsProvider);
    }
    if (body.smsMaxSuccessfulTokenBindings !== undefined) {
      runtimeSms.smsMaxSuccessfulTokenBindings = normalizeSmsMaxSuccessfulTokenBindings(body.smsMaxSuccessfulTokenBindings);
    }
    if (body.heroSmsApiKey !== undefined) {
      runtimeSms.heroSmsApiKey = body.heroSmsApiKey;
    }
    if (body.heroSmsBaseUrl !== undefined) {
      runtimeSms.heroSmsBaseUrl = body.heroSmsBaseUrl;
    }
    if (body.heroSmsService !== undefined) {
      runtimeSms.heroSmsService = String(body.heroSmsService || "dr").trim() || "dr";
    }
    if (body.heroSmsCountry !== undefined) {
      runtimeSms.heroSmsCountry = normalizePositiveNumber(body.heroSmsCountry, Number(runtimeSms.heroSmsCountry ?? 182));
    }
    if (body.heroSmsOperator !== undefined) {
      runtimeSms.heroSmsOperator = String(body.heroSmsOperator ?? "").trim();
    }
    if (body.heroSmsMinPrice !== undefined) {
      runtimeSms.heroSmsMinPrice = normalizeNonNegativeNumber(body.heroSmsMinPrice, Number(runtimeSms.heroSmsMinPrice ?? 0));
    }
    if (body.heroSmsMaxPrice !== undefined) {
      runtimeSms.heroSmsMaxPrice = normalizeNonNegativeNumber(body.heroSmsMaxPrice, Number(runtimeSms.heroSmsMaxPrice ?? 0.3));
    }
    if (body.heroSmsPollAttempts !== undefined) {
      runtimeSms.heroSmsPollAttempts = Math.round(normalizePositiveNumber(body.heroSmsPollAttempts, Number(runtimeSms.heroSmsPollAttempts ?? 48)));
    }
    if (body.heroSmsPollIntervalMs !== undefined) {
      runtimeSms.heroSmsPollIntervalMs = Math.round(normalizePositiveNumber(body.heroSmsPollIntervalMs, Number(runtimeSms.heroSmsPollIntervalMs ?? 5000)));
    }
    if (body.smsPoolApiKey !== undefined) {
      runtimeSms.smsPoolApiKey = body.smsPoolApiKey;
    }
    if (body.smsPoolBaseUrl !== undefined) {
      runtimeSms.smsPoolBaseUrl = String(body.smsPoolBaseUrl || "https://api.smspool.net").trim() || "https://api.smspool.net";
    }
    if (body.smsPoolService !== undefined) {
      runtimeSms.smsPoolService = String(body.smsPoolService || "671").trim() || "671";
    }
    if (body.smsPoolCountry !== undefined) {
      runtimeSms.smsPoolCountry = Math.round(normalizePositiveNumber(body.smsPoolCountry, Number(runtimeSms.smsPoolCountry ?? 1)));
    }
    if (body.smsPoolPool !== undefined) {
      runtimeSms.smsPoolPool = String(body.smsPoolPool ?? "").trim();
    }
    if (body.smsPoolPreferredPhoneNumber !== undefined) {
      runtimeSms.smsPoolPreferredPhoneNumber = normalizePhoneNumberDigits(body.smsPoolPreferredPhoneNumber);
    }
    if (body.smsPoolMaxPrice !== undefined) {
      runtimeSms.smsPoolMaxPrice = normalizeNonNegativeNumber(body.smsPoolMaxPrice, Number(runtimeSms.smsPoolMaxPrice ?? 0.3));
    }
    if (body.smsPoolPricingOption !== undefined) {
      runtimeSms.smsPoolPricingOption = normalizeSmsPoolPricingOption(body.smsPoolPricingOption);
    }
    if (body.smsPoolPollAttempts !== undefined) {
      runtimeSms.smsPoolPollAttempts = Math.round(normalizePositiveNumber(body.smsPoolPollAttempts, Number(runtimeSms.smsPoolPollAttempts ?? 48)));
    }
    if (body.smsPoolPollIntervalMs !== undefined) {
      runtimeSms.smsPoolPollIntervalMs = Math.round(normalizePositiveNumber(body.smsPoolPollIntervalMs, Number(runtimeSms.smsPoolPollIntervalMs ?? 5000)));
    }
    if (body.smsBowerApiKey !== undefined) {
      runtimeSms.smsBowerApiKey = body.smsBowerApiKey;
    }
    if (body.smsBowerBaseUrl !== undefined) {
      runtimeSms.smsBowerBaseUrl = String(body.smsBowerBaseUrl || "https://smsbower.page/stubs/handler_api.php").trim() || "https://smsbower.page/stubs/handler_api.php";
    }
    if (body.smsBowerService !== undefined) {
      runtimeSms.smsBowerService = String(body.smsBowerService || "dr").trim() || "dr";
    }
    if (body.smsBowerCountry !== undefined) {
      runtimeSms.smsBowerCountry = Math.round(normalizePositiveNumber(body.smsBowerCountry, Number(runtimeSms.smsBowerCountry ?? 1)));
    }
    if (body.smsBowerPreferredPhoneNumber !== undefined) {
      runtimeSms.smsBowerPreferredPhoneNumber = normalizePhoneNumberDigits(body.smsBowerPreferredPhoneNumber);
    }
    if (body.smsBowerMinPrice !== undefined) {
      runtimeSms.smsBowerMinPrice = normalizeNonNegativeNumber(body.smsBowerMinPrice, Number(runtimeSms.smsBowerMinPrice ?? 0));
    }
    if (body.smsBowerMaxPrice !== undefined) {
      runtimeSms.smsBowerMaxPrice = normalizeNonNegativeNumber(body.smsBowerMaxPrice, Number(runtimeSms.smsBowerMaxPrice ?? 0.3));
    }
    if (body.smsBowerPollAttempts !== undefined) {
      runtimeSms.smsBowerPollAttempts = Math.round(normalizePositiveNumber(body.smsBowerPollAttempts, Number(runtimeSms.smsBowerPollAttempts ?? 48)));
    }
    if (body.smsBowerPollIntervalMs !== undefined) {
      runtimeSms.smsBowerPollIntervalMs = Math.round(normalizePositiveNumber(body.smsBowerPollIntervalMs, Number(runtimeSms.smsBowerPollIntervalMs ?? 5000)));
    }
    const nextSub2ApiUrl = body.sub2apiApiUrl !== undefined
      ? body.sub2apiApiUrl
      : runtimeOverrides.sub2apiApiUrl;
    const nextSub2ApiKey = body.sub2apiApiKey !== undefined
      ? body.sub2apiApiKey
      : runtimeOverrides.sub2apiApiKey;
    const nextSub2ApiGroupIds = body.sub2apiGroupIds !== undefined
      ? body.sub2apiGroupIds
      : runtimeOverrides.sub2apiGroupIds;
    const nextSub2ApiAccountPriority = body.sub2apiAccountPriority !== undefined
      ? body.sub2apiAccountPriority
      : runtimeOverrides.sub2apiAccountPriority;
    const nextCprImportApiUrl = body.cprImportApiUrl !== undefined
      ? body.cprImportApiUrl
      : runtimeOverrides.cprImportApiUrl;
    const nextCprImportAdminKey = body.cprImportAdminKey !== undefined
      ? body.cprImportAdminKey
      : runtimeOverrides.cprImportAdminKey;

    await this.settings.setJson(RUNTIME_MAIL_SETTINGS_KEY, runtimeMail);
    await this.settings.setJson(RUNTIME_SMS_SETTINGS_KEY, runtimeSms);
    await this.settings.setJson(RUNTIME_SUB2API_SETTINGS_KEY, {
      sub2apiApiUrl: String(nextSub2ApiUrl ?? "").trim(),
      sub2apiApiKey: String(nextSub2ApiKey ?? "").trim(),
      sub2apiGroupIds: String(nextSub2ApiGroupIds ?? "").trim(),
      sub2apiAccountPriority: normalizeNonNegativeInteger(nextSub2ApiAccountPriority, 1),
      sub2apiEnabled: Boolean(String(nextSub2ApiUrl ?? "").trim() && String(nextSub2ApiKey ?? "").trim()),
    });
    await this.settings.setJson(RUNTIME_CPR_IMPORT_SETTINGS_KEY, {
      cprImportApiUrl: String(nextCprImportApiUrl ?? "").trim(),
      cprImportAdminKey: String(nextCprImportAdminKey ?? "").trim(),
      cprImportEnabled: Boolean(String(nextCprImportApiUrl ?? "").trim() && String(nextCprImportAdminKey ?? "").trim()),
    });
    await this.settings.setJson(RUNTIME_SOURCE_SETTINGS_KEY, {
      automationSource: normalizeAutomationSource(runtimeSource.automationSource),
      openaiChatgptWorkspaceIds: String(runtimeSource.openaiChatgptWorkspaceIds ?? "").trim(),
      openaiChatgptWorkspaceAction: normalizeOpenAiWorkspaceAction(runtimeSource.openaiChatgptWorkspaceAction),
      grokWebchat2ApiUrl: String(runtimeSource.grokWebchat2ApiUrl ?? "").trim(),
      grokWebchat2ApiAdminKey: String(runtimeSource.grokWebchat2ApiAdminKey ?? "").trim(),
    });
    await this.settings.setJson(RUNTIME_AUTOMATION_SETTINGS_KEY, {
      signupScenario: normalizeSignupScenario(runtimeAutomation.signupScenario),
    });

    return { ok: true };
  }

  @Get("schedule")
  async getSchedule(): Promise<RuntimeScheduleConfig> {
    const config = await this.settings.getJson<RuntimeScheduleConfig>(
      RUNTIME_SCHEDULE_SETTINGS_KEY,
      defaultRuntimeScheduleConfig(),
    );
    return normalizeRuntimeScheduleConfig(config);
  }

  @Put("schedule")
  async updateSchedule(@Body() body: UpdateScheduleDto): Promise<RuntimeScheduleConfig> {
    const unit: RuntimeScheduleConfig["unit"] = body.unit === "hours" ? "hours" : "minutes";
    const count = Math.max(1, Math.round(Number(body.count || 1)));
    const sequentialTaskIntervalMinutes = Math.max(
      1,
      Math.round(Number(body.sequentialTaskIntervalMinutes || 5)),
    );
    const mode = normalizeScheduleMode(body.mode);
    const nextConfig: RuntimeScheduleConfig = {
      enabled: Boolean(body.enabled),
      sub2apiErrorMonitorEnabled: Boolean(body.sub2apiErrorMonitorEnabled),
      sub2apiErrorMonitorEveryMinutes: Math.max(1, Math.round(Number(body.sub2apiErrorMonitorEveryMinutes || 10))),
      smsInventoryMonitorEnabled: Boolean(body.smsInventoryMonitorEnabled),
      smsInventoryMonitorIntervalSeconds: Math.max(2, Math.round(Number(body.smsInventoryMonitorIntervalSeconds || 2))),
      unit,
      every: normalizeScheduleIntervalForMode(
        Math.max(1, Math.round(Number(body.every || 1))),
        unit,
        count,
        mode,
        sequentialTaskIntervalMinutes,
      ),
      count,
      sequentialTaskIntervalMinutes,
      mode,
      windowStart: normalizeScheduleTime(body.windowStart),
      windowEnd: normalizeScheduleTime(body.windowEnd),
    };
    await this.settings.setJson(RUNTIME_SCHEDULE_SETTINGS_KEY, nextConfig);
    return nextConfig;
  }

  @Get("node-proxy")
  async getNodeProxy(): Promise<RuntimeNodeProxyConfig> {
    const config = await this.settings.getJson<RuntimeNodeProxyConfig>(
      RUNTIME_NODE_PROXY_SETTINGS_KEY,
      defaultRuntimeNodeProxyConfig(),
    );
    return normalizeRuntimeNodeProxyConfig(config);
  }

  @Put("node-proxy")
  async updateNodeProxy(@Body() body: Partial<RuntimeNodeProxyConfig>): Promise<RuntimeNodeProxyConfig> {
    const nextConfig = normalizeRuntimeNodeProxyConfig(body);
    await this.settings.setJson(RUNTIME_NODE_PROXY_SETTINGS_KEY, nextConfig);
    return nextConfig;
  }

  @Get("node-proxy/selectors")
  async getNodeProxySelectors(
    @Query("controllerUrl") controllerUrl?: string,
    @Query("secret") secret?: string,
  ): Promise<{ selectors: { name: string; now: string; type: string }[] }> {
    const current = await this.getNodeProxy();
    if (!this.nodeProxy) {
      return { selectors: [] };
    }
    const selectors = await this.nodeProxy.listClashSelectors({
      controllerUrl: String(controllerUrl ?? current.controllerUrl),
      secret: String(secret ?? current.secret),
    });
    return { selectors };
  }

  @Get("node-proxy/nodes")
  async getNodeProxyNodes(
    @Query("controllerUrl") controllerUrl?: string,
    @Query("secret") secret?: string,
    @Query("selector") selector?: string,
  ): Promise<{ nodes: { name: string; enabled: boolean }[] }> {
    const current = await this.getNodeProxy();
    if (!this.nodeProxy) {
      return { nodes: [] };
    }
    const nodes = await this.nodeProxy.listClashNodes({
      controllerUrl: String(controllerUrl ?? current.controllerUrl),
      secret: String(secret ?? current.secret),
      selector: String(selector ?? current.selector),
    });
    return { nodes };
  }

  @Get("node-proxy/delay")
  async getNodeProxyDelay(
    @Query("name") name?: string,
    @Query("controllerUrl") controllerUrl?: string,
    @Query("secret") secret?: string,
  ): Promise<{ name: string; delayMs: number | null; ok: boolean }> {
    const current = await this.getNodeProxy();
    if (!this.nodeProxy) {
      return { name: String(name || ""), delayMs: null, ok: false };
    }
    return this.nodeProxy.testNodeDelay({
      name: String(name || ""),
      controllerUrl: String(controllerUrl ?? current.controllerUrl),
      secret: String(secret ?? current.secret),
    });
  }

  private async loadRuntimeOverrides(): Promise<RuntimeConfigOverrides> {
    const overrides = await this.settings.ensureRuntimeOverrides();
    return {
      ...overrides,
      automationSource: normalizeAutomationSource(overrides.automationSource),
      signupScenario: normalizeSignupScenario(overrides.signupScenario),
      mail: pickKnownMailOverrides(overrides.mail),
      sms: pickKnownSmsOverrides(overrides.sms),
      ...pickKnownSourceOverrides(overrides),
      ...pickKnownAutomationOverrides(overrides),
    };
  }
}

function normalizeScheduleTime(value: unknown): string {
  const text = String(value || "").trim();
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : "";
}

function pickKnownMailOverrides(value: RuntimeMailOverrides | undefined): RuntimeMailOverrides {
  const result: RuntimeMailOverrides = {};
  for (const key of DB_BACKED_MAIL_FIELDS) {
    const nextValue = value?.[key];
    if (nextValue !== undefined) {
      (result as Record<string, unknown>)[key] = nextValue;
    }
  }
  return result;
}

function pickKnownSmsOverrides(value: RuntimeSmsOverrides | undefined): RuntimeSmsOverrides {
  const result: RuntimeSmsOverrides = {};
  for (const key of DB_BACKED_SMS_FIELDS) {
    const nextValue = value?.[key];
    if (nextValue !== undefined) {
      (result as Record<string, unknown>)[key] = nextValue;
    }
  }
  return result;
}

function pickKnownSourceOverrides(value: RuntimeConfigOverrides): RuntimeSourceOverrides {
  const result: RuntimeSourceOverrides = {};
  for (const key of DB_BACKED_SOURCE_FIELDS) {
    const nextValue = value[key];
    if (nextValue !== undefined) {
      (result as Record<string, unknown>)[key] = nextValue;
    }
  }
  return result;
}

function pickKnownAutomationOverrides(value: RuntimeConfigOverrides): RuntimeAutomationOverrides {
  const result: RuntimeAutomationOverrides = {};
  for (const key of DB_BACKED_AUTOMATION_FIELDS) {
    const nextValue = value[key];
    if (nextValue !== undefined) {
      (result as Record<string, unknown>)[key] = nextValue;
    }
  }
  return result;
}

function normalizePositiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function normalizeNonNegativeNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

function normalizeNonNegativeInteger(value: unknown, fallback: number): number {
  return Math.round(normalizeNonNegativeNumber(value, fallback));
}

function normalizePhoneNumberDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function normalizeSmsPoolPricingOption(value: unknown): number {
  const parsed = Math.round(Number(value));
  return parsed === 0 ? 0 : 1;
}
