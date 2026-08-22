import { BadGatewayException, Body, Controller, Get, Param, Put, Query } from "@nestjs/common";

import {
  getHeroSmsCountries as fetchHeroSmsCountries,
  getHeroSmsOperators as fetchHeroSmsOperators,
} from "../../registration/automation/sms/hero-sms";
import {
  getSmsPoolCountries as fetchSmsPoolCountries,
  getLocalSmsPoolCountries,
  getSmsPoolPools as fetchSmsPoolPools,
  getSmsPoolServices as fetchSmsPoolServices,
} from "../../registration/automation/sms/sms-pool";
import { getSmsBowerCountries as fetchSmsBowerCountries } from "../../registration/automation/sms/smsbower";
import {
  getSmsCodeGgCatalogCountries,
  getSmsCodeGgCatalogOperators,
  getSmsCodeGgCatalogProducts,
  getSmsCodeGgCatalogServices,
} from "../../registration/automation/sms/smscode";
import { NodeProxyService } from "../../integrations/node-proxy/node-proxy.service";
import { Sub2ApiService } from "../../integrations/sub2api/sub2api.service";
import {
  DB_BACKED_MAIL_FIELDS,
  DB_BACKED_SMS_FIELDS,
  DB_BACKED_PROVIDER_FIELDS,
  DB_BACKED_AUTOMATION_FIELDS,
  normalizeSmsMaxSuccessfulTokenBindings,
  normalizeProviderFlow,
  normalizeProviderId,
  normalizeMailDomains,
  normalizeMailProvider,
  normalizeSignupScenario,
  normalizeSmsProvider,
} from "../../platform/config/automation-config";
import type { RuntimeAutomationOverrides, RuntimeConfigOverrides, RuntimeMailOverrides, RuntimeProviderOverrides, RuntimeSmsOverrides } from "../../platform/config/automation-config";
import {
  defaultRuntimeNodeProxyConfig,
  defaultRuntimeScheduleConfig,
  normalizeRuntimeNodeProxyConfig,
  normalizeScheduleMode,
  normalizeScheduleIntervalForMode,
  normalizeRuntimeScheduleConfig,
  normalizeRuntimeScheduleTarget,
  RUNTIME_AUTOMATION_SETTINGS_KEY,
  RUNTIME_CPR_IMPORT_SETTINGS_KEY,
  RUNTIME_MAIL_SETTINGS_KEY,
  RUNTIME_NODE_PROXY_SETTINGS_KEY,
  RUNTIME_SCHEDULE_SETTINGS_KEY,
  RUNTIME_PROVIDER_SETTINGS_KEY,
  RUNTIME_SMS_SETTINGS_KEY,
  RUNTIME_SUB2API_SETTINGS_KEY,
  normalizeRuntimeProviderScope,
  providerScopedSettingKey,
  RuntimeProviderScope,
  RuntimeNodeProxyConfig,
  RuntimeScheduleConfig,
  RuntimeSettingsService,
} from "../../registration/configuration/runtime-settings.service";
import { UpdateConfigDto } from "./dto/update-config.dto";
import { UpdateScheduleDto } from "./dto/update-schedule.dto";

@Controller(["settings", "providers/:providerId/settings"])
export class SettingsController {
  constructor(
    private readonly settings: RuntimeSettingsService,
    private readonly nodeProxy?: NodeProxyService,
    private readonly sub2api?: Sub2ApiService,
  ) {}

  @Get("integrations")
  async getIntegrations(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeMail = runtimeOverrides.mail ?? {};
    const runtimeSms = runtimeOverrides.sms ?? {};
    return {
      providerId: normalizeProviderId(runtimeOverrides.providerId),
      providerFlow: normalizeProviderFlow(runtimeOverrides.providerFlow),
      signupScenario: normalizeSignupScenario(runtimeOverrides.signupScenario),
      agentIdentityEnabled: Boolean(runtimeOverrides.agentIdentityEnabled),
      mailProvider: normalizeMailProvider(runtimeMail.provider),
      mailApiBase: String(runtimeMail.apiBase ?? ""),
      mailCatchmailApiBase: String(runtimeMail.catchmailApiBase ?? "https://api.catchmail.io"),
      mailCatchmailDomains: normalizeMailDomains(runtimeMail.catchmailDomains),
      mailAdminEmail: String(runtimeMail.adminEmail ?? ""),
      mailAdminPassword: String(runtimeMail.adminPassword ?? ""),
      mailDomain: String(runtimeMail.domain ?? ""),
      smsProvider: normalizeSmsProvider(runtimeSms.provider),
      smsMaxSuccessfulTokenBindings: normalizeSmsMaxSuccessfulTokenBindings(runtimeSms.smsMaxSuccessfulTokenBindings),
      smsCodeGgApiKey: String(runtimeSms.smsCodeGgApiKey ?? ""),
      smsCodeGgBaseUrl: String(runtimeSms.smsCodeGgBaseUrl ?? "https://api.smscode.gg"),
      smsCodeGgCountryId: normalizeNonNegativeInteger(runtimeSms.smsCodeGgCountryId, 0),
      smsCodeGgPlatformId: normalizeNonNegativeInteger(runtimeSms.smsCodeGgPlatformId, 0),
      smsCodeGgProductId: normalizeNonNegativeInteger(runtimeSms.smsCodeGgProductId, 0),
      smsCodeGgCatalogProductId: normalizeNonNegativeInteger(runtimeSms.smsCodeGgCatalogProductId, 0),
      smsCodeGgOperatorId: normalizeNonNegativeInteger(runtimeSms.smsCodeGgOperatorId, 0),
      smsCodeGgMinPrice: normalizeUsdPrice(runtimeSms.smsCodeGgMinPrice),
      smsCodeGgMaxPrice: normalizeUsdPrice(runtimeSms.smsCodeGgMaxPrice),
      smsCodeGgPreferProvider: String(runtimeSms.smsCodeGgPreferProvider ?? ""),
      smsCodeGgPolicy: normalizeSmsCodeGgPolicy(runtimeSms.smsCodeGgPolicy),
      smsCodeGgPollAttempts: Math.round(normalizePositiveNumber(runtimeSms.smsCodeGgPollAttempts, 48)),
      smsCodeGgPollIntervalMs: Math.round(normalizePositiveNumber(runtimeSms.smsCodeGgPollIntervalMs, 5000)),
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
      grizzlySmsApiKey: String(runtimeSms.grizzlySmsApiKey ?? ""),
      grizzlySmsBaseUrl: String(runtimeSms.grizzlySmsBaseUrl ?? "https://api.grizzlysms.com/stubs/handler_api.php"),
      grizzlySmsService: String(runtimeSms.grizzlySmsService ?? "dr"),
      grizzlySmsCountry: Number(runtimeSms.grizzlySmsCountry ?? 1),
      grizzlySmsPreferredPhoneNumber: normalizePhoneNumberDigits(runtimeSms.grizzlySmsPreferredPhoneNumber),
      grizzlySmsMinPrice: Number(runtimeSms.grizzlySmsMinPrice ?? 0),
      grizzlySmsMaxPrice: Number(runtimeSms.grizzlySmsMaxPrice ?? 0.3),
      grizzlySmsPollAttempts: Number(runtimeSms.grizzlySmsPollAttempts ?? 48),
      grizzlySmsPollIntervalMs: Number(runtimeSms.grizzlySmsPollIntervalMs ?? 5000),
      sub2apiEnabled: Boolean(runtimeOverrides.sub2apiEnabled ?? false),
      sub2apiApiUrl: String(runtimeOverrides.sub2apiApiUrl ?? ""),
      sub2apiApiKey: String(runtimeOverrides.sub2apiApiKey ?? ""),
      sub2apiGroupIds: String(runtimeOverrides.sub2apiGroupIds ?? ""),
      sub2apiAccountPriority: normalizeNonNegativeInteger(runtimeOverrides.sub2apiAccountPriority, 1),
      cprImportEnabled: Boolean(runtimeOverrides.cprImportEnabled ?? false),
      cprImportApiUrl: String(runtimeOverrides.cprImportApiUrl ?? ""),
      cprImportAdminKey: String(runtimeOverrides.cprImportAdminKey ?? ""),
    };
  }

  @Get("sub2api/groups")
  async getSub2ApiGroups(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    if (!this.sub2api) {
      return { groups: [] };
    }
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    if (!Boolean(runtimeOverrides.sub2apiEnabled ?? false)) {
      return { groups: [] };
    }

    const apiUrl = String(runtimeOverrides.sub2apiApiUrl ?? "").trim();
    const apiKey = String(runtimeOverrides.sub2apiApiKey ?? "").trim();
    if (!apiUrl || !apiKey) {
      return { groups: [] };
    }

    const groups = await this.sub2api.listGroups({ apiUrl, apiKey }).catch((error: unknown) => {
      throw new BadGatewayException(`Sub2API 分组读取失败: ${formatSettingsError(error)}`);
    });
    return { groups };
  }

  @Get("sms/countries")
  async getSmsCountries(): Promise<Record<string, unknown>> {
    return this.getHeroSmsCountries();
  }

  @Get("hero-sms/countries")
  async getHeroSmsCountries(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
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
    @Param("providerId") providerId?: string,
  ): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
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

  @Get("smscode/countries")
  async getSmsCodeGgCountries(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeSms = runtimeOverrides.sms ?? {};
    if (normalizeSmsProvider(runtimeSms.provider) !== "smscode" || !String(runtimeSms.smsCodeGgApiKey ?? "").trim()) {
      return { countries: [] };
    }
    const countries = await getSmsCodeGgCatalogCountries({
      apiKey: String(runtimeSms.smsCodeGgApiKey),
      baseUrl: String(runtimeSms.smsCodeGgBaseUrl ?? "https://api.smscode.gg"),
    });
    return { countries };
  }

  @Get("smscode/services")
  async getSmsCodeGgServices(
    @Query("country") countryQuery?: string,
    @Param("providerId") providerId?: string,
  ): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeSms = runtimeOverrides.sms ?? {};
    const countryId = normalizeNonNegativeInteger(countryQuery, normalizeNonNegativeInteger(runtimeSms.smsCodeGgCountryId, 0));
    if (normalizeSmsProvider(runtimeSms.provider) !== "smscode" || !String(runtimeSms.smsCodeGgApiKey ?? "").trim() || !countryId) {
      return { services: [] };
    }
    const services = await getSmsCodeGgCatalogServices({
      apiKey: String(runtimeSms.smsCodeGgApiKey),
      baseUrl: String(runtimeSms.smsCodeGgBaseUrl ?? "https://api.smscode.gg"),
    }, countryId);
    return { services };
  }

  @Get("smscode/products")
  async getSmsCodeGgProducts(
    @Query("country") countryQuery?: string,
    @Query("platform") platformQuery?: string,
    @Param("providerId") providerId?: string,
  ): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeSms = runtimeOverrides.sms ?? {};
    const countryId = normalizeNonNegativeInteger(countryQuery, normalizeNonNegativeInteger(runtimeSms.smsCodeGgCountryId, 0));
    const platformId = normalizeNonNegativeInteger(platformQuery, normalizeNonNegativeInteger(runtimeSms.smsCodeGgPlatformId, 0));
    if (normalizeSmsProvider(runtimeSms.provider) !== "smscode" || !String(runtimeSms.smsCodeGgApiKey ?? "").trim() || !countryId || !platformId) {
      return { products: [] };
    }
    const products = await getSmsCodeGgCatalogProducts({
      apiKey: String(runtimeSms.smsCodeGgApiKey),
      baseUrl: String(runtimeSms.smsCodeGgBaseUrl ?? "https://api.smscode.gg"),
    }, { countryId, platformId });
    return { products };
  }

  @Get("smscode/operators")
  async getSmsCodeGgOperators(
    @Query("country") countryQuery?: string,
    @Query("platform") platformQuery?: string,
    @Param("providerId") providerId?: string,
  ): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeSms = runtimeOverrides.sms ?? {};
    const countryId = normalizeNonNegativeInteger(countryQuery, normalizeNonNegativeInteger(runtimeSms.smsCodeGgCountryId, 0));
    const platformId = normalizeNonNegativeInteger(platformQuery, normalizeNonNegativeInteger(runtimeSms.smsCodeGgPlatformId, 0));
    if (normalizeSmsProvider(runtimeSms.provider) !== "smscode" || !String(runtimeSms.smsCodeGgApiKey ?? "").trim() || !countryId || !platformId) {
      return { operators: [] };
    }
    const operators = await getSmsCodeGgCatalogOperators({
      apiKey: String(runtimeSms.smsCodeGgApiKey),
      baseUrl: String(runtimeSms.smsCodeGgBaseUrl ?? "https://api.smscode.gg"),
    }, { countryId, platformId });
    return { operators };
  }

  @Get("sms-pool/countries")
  async getSmsPoolCountries(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeSms = runtimeOverrides.sms ?? {};
    const countries = await fetchSmsPoolCountries({
      baseUrl: String(runtimeSms.smsPoolBaseUrl ?? "https://api.smspool.net"),
    }).catch(() => getLocalSmsPoolCountries());
    return { countries };
  }

  @Get("sms-pool/services")
  async getSmsPoolServices(
    @Query("country") countryQuery?: string,
    @Param("providerId") providerId?: string,
  ): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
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
  async getSmsPoolPools(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeSms = runtimeOverrides.sms ?? {};
    const pools = await fetchSmsPoolPools({
      baseUrl: String(runtimeSms.smsPoolBaseUrl ?? "https://api.smspool.net"),
    }).catch(() => []);
    return { pools };
  }

  @Get("smsbower/countries")
  async getSmsBowerCountries(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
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

  @Get("grizzlysms/countries")
  async getGrizzlySmsCountries(@Param("providerId") providerId?: string): Promise<Record<string, unknown>> {
    const runtimeOverrides = await this.loadRuntimeOverrides(providerId);
    const runtimeSms = runtimeOverrides.sms ?? {};
    if (normalizeSmsProvider(runtimeSms.provider) !== "grizzlysms") {
      return { countries: [] };
    }
    const apiKey = String(runtimeSms.grizzlySmsApiKey ?? "").trim();
    if (!apiKey) {
      return { countries: [] };
    }
    const countries = await fetchSmsBowerCountries({
      apiKey,
      label: "GrizzlySMS",
      baseUrl: String(runtimeSms.grizzlySmsBaseUrl ?? "https://api.grizzlysms.com/stubs/handler_api.php"),
    });
    return { countries };
  }

  @Put("integrations")
  async updateIntegrations(
    @Body() body: UpdateConfigDto,
    @Param("providerId") providerId?: string,
  ): Promise<{ ok: boolean }> {
    const scope = resolveProviderScope(providerId || body.providerId);
    const runtimeOverrides = await this.loadRuntimeOverrides(scope ?? undefined);
    const runtimeMail = { ...(runtimeOverrides.mail ?? {}) };
    const runtimeSms = { ...(runtimeOverrides.sms ?? {}) };
    const runtimeProvider: RuntimeProviderOverrides = {
      providerId: normalizeProviderId(runtimeOverrides.providerId),
      providerFlow: normalizeProviderFlow(runtimeOverrides.providerFlow),
    };
    const runtimeAutomation: RuntimeAutomationOverrides = {
      signupScenario: normalizeSignupScenario(runtimeOverrides.signupScenario),
      agentIdentityEnabled: Boolean(runtimeOverrides.agentIdentityEnabled),
    };

    if (body.providerId !== undefined) {
      runtimeProvider.providerId = normalizeProviderId(body.providerId);
    }
    if (body.providerFlow !== undefined) {
      runtimeProvider.providerFlow = normalizeProviderFlow(body.providerFlow);
    }
    if (body.signupScenario !== undefined) {
      runtimeAutomation.signupScenario = normalizeSignupScenario(body.signupScenario);
    }
    if (body.agentIdentityEnabled !== undefined) {
      runtimeAutomation.agentIdentityEnabled = Boolean(body.agentIdentityEnabled);
    }
    if (body.mailProvider !== undefined) {
      runtimeMail.provider = normalizeMailProvider(body.mailProvider);
    }
    if (body.mailApiBase !== undefined) {
      runtimeMail.apiBase = body.mailApiBase;
    }
    if (body.mailCatchmailApiBase !== undefined) {
      runtimeMail.catchmailApiBase = String(body.mailCatchmailApiBase || "https://api.catchmail.io").trim() || "https://api.catchmail.io";
    }
    if (body.mailCatchmailDomains !== undefined) {
      runtimeMail.catchmailDomains = normalizeMailDomains(body.mailCatchmailDomains);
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
    if (body.smsCodeGgApiKey !== undefined) {
      runtimeSms.smsCodeGgApiKey = String(body.smsCodeGgApiKey ?? "").trim();
    }
    if (body.smsCodeGgBaseUrl !== undefined) {
      runtimeSms.smsCodeGgBaseUrl = String(body.smsCodeGgBaseUrl || "https://api.smscode.gg").trim() || "https://api.smscode.gg";
    }
    if (body.smsCodeGgCountryId !== undefined) {
      runtimeSms.smsCodeGgCountryId = normalizeNonNegativeInteger(body.smsCodeGgCountryId, 0);
    }
    if (body.smsCodeGgPlatformId !== undefined) {
      runtimeSms.smsCodeGgPlatformId = normalizeNonNegativeInteger(body.smsCodeGgPlatformId, 0);
    }
    if (body.smsCodeGgProductId !== undefined) {
      runtimeSms.smsCodeGgProductId = normalizeNonNegativeInteger(body.smsCodeGgProductId, 0);
    }
    if (body.smsCodeGgCatalogProductId !== undefined) {
      runtimeSms.smsCodeGgCatalogProductId = normalizeNonNegativeInteger(body.smsCodeGgCatalogProductId, 0);
    }
    if (body.smsCodeGgOperatorId !== undefined) {
      runtimeSms.smsCodeGgOperatorId = normalizeNonNegativeInteger(body.smsCodeGgOperatorId, 0);
    }
    if (body.smsCodeGgMinPrice !== undefined) {
      runtimeSms.smsCodeGgMinPrice = normalizeUsdPrice(body.smsCodeGgMinPrice);
    }
    if (body.smsCodeGgMaxPrice !== undefined) {
      runtimeSms.smsCodeGgMaxPrice = normalizeUsdPrice(body.smsCodeGgMaxPrice);
    }
    if (body.smsCodeGgPreferProvider !== undefined) {
      runtimeSms.smsCodeGgPreferProvider = String(body.smsCodeGgPreferProvider ?? "").trim();
    }
    if (body.smsCodeGgPolicy !== undefined) {
      runtimeSms.smsCodeGgPolicy = normalizeSmsCodeGgPolicy(body.smsCodeGgPolicy);
    }
    if (body.smsCodeGgPollAttempts !== undefined) {
      runtimeSms.smsCodeGgPollAttempts = Math.round(normalizePositiveNumber(body.smsCodeGgPollAttempts, 48));
    }
    if (body.smsCodeGgPollIntervalMs !== undefined) {
      runtimeSms.smsCodeGgPollIntervalMs = Math.round(normalizePositiveNumber(body.smsCodeGgPollIntervalMs, 5000));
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
    if (body.grizzlySmsApiKey !== undefined) {
      runtimeSms.grizzlySmsApiKey = body.grizzlySmsApiKey;
    }
    if (body.grizzlySmsBaseUrl !== undefined) {
      runtimeSms.grizzlySmsBaseUrl = String(body.grizzlySmsBaseUrl || "https://api.grizzlysms.com/stubs/handler_api.php").trim() || "https://api.grizzlysms.com/stubs/handler_api.php";
    }
    if (body.grizzlySmsService !== undefined) {
      runtimeSms.grizzlySmsService = String(body.grizzlySmsService || "dr").trim() || "dr";
    }
    if (body.grizzlySmsCountry !== undefined) {
      runtimeSms.grizzlySmsCountry = Math.round(normalizePositiveNumber(body.grizzlySmsCountry, Number(runtimeSms.grizzlySmsCountry ?? 1)));
    }
    if (body.grizzlySmsPreferredPhoneNumber !== undefined) {
      runtimeSms.grizzlySmsPreferredPhoneNumber = normalizePhoneNumberDigits(body.grizzlySmsPreferredPhoneNumber);
    }
    if (body.grizzlySmsMinPrice !== undefined) {
      runtimeSms.grizzlySmsMinPrice = normalizeNonNegativeNumber(body.grizzlySmsMinPrice, Number(runtimeSms.grizzlySmsMinPrice ?? 0));
    }
    if (body.grizzlySmsMaxPrice !== undefined) {
      runtimeSms.grizzlySmsMaxPrice = normalizeNonNegativeNumber(body.grizzlySmsMaxPrice, Number(runtimeSms.grizzlySmsMaxPrice ?? 0.3));
    }
    if (body.grizzlySmsPollAttempts !== undefined) {
      runtimeSms.grizzlySmsPollAttempts = Math.round(normalizePositiveNumber(body.grizzlySmsPollAttempts, Number(runtimeSms.grizzlySmsPollAttempts ?? 48)));
    }
    if (body.grizzlySmsPollIntervalMs !== undefined) {
      runtimeSms.grizzlySmsPollIntervalMs = Math.round(normalizePositiveNumber(body.grizzlySmsPollIntervalMs, Number(runtimeSms.grizzlySmsPollIntervalMs ?? 5000)));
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
    const nextSub2ApiEnabled = body.sub2apiEnabled !== undefined
      ? body.sub2apiEnabled
      : body.sub2apiApiUrl !== undefined || body.sub2apiApiKey !== undefined
        ? true
        : Boolean(runtimeOverrides.sub2apiEnabled);
    const nextCprImportApiUrl = body.cprImportApiUrl !== undefined
      ? body.cprImportApiUrl
      : runtimeOverrides.cprImportApiUrl;
    const nextCprImportAdminKey = body.cprImportAdminKey !== undefined
      ? body.cprImportAdminKey
      : runtimeOverrides.cprImportAdminKey;
    const nextCprImportEnabled = body.cprImportEnabled !== undefined
      ? body.cprImportEnabled
      : body.cprImportApiUrl !== undefined || body.cprImportAdminKey !== undefined
        ? true
        : Boolean(runtimeOverrides.cprImportEnabled);

    await this.settings.setJson(this.resolveSettingKey(RUNTIME_MAIL_SETTINGS_KEY, scope), runtimeMail);
    await this.settings.setJson(this.resolveSettingKey(RUNTIME_SMS_SETTINGS_KEY, scope), runtimeSms);
    await this.settings.setJson(this.resolveSettingKey(RUNTIME_SUB2API_SETTINGS_KEY, scope), {
      sub2apiApiUrl: String(nextSub2ApiUrl ?? "").trim(),
      sub2apiApiKey: String(nextSub2ApiKey ?? "").trim(),
      sub2apiGroupIds: String(nextSub2ApiGroupIds ?? "").trim(),
      sub2apiAccountPriority: normalizeNonNegativeInteger(nextSub2ApiAccountPriority, 1),
      sub2apiEnabled: Boolean(nextSub2ApiEnabled && String(nextSub2ApiUrl ?? "").trim() && String(nextSub2ApiKey ?? "").trim()),
    });
    await this.settings.setJson(this.resolveSettingKey(RUNTIME_CPR_IMPORT_SETTINGS_KEY, scope), {
      cprImportApiUrl: String(nextCprImportApiUrl ?? "").trim(),
      cprImportAdminKey: String(nextCprImportAdminKey ?? "").trim(),
      cprImportEnabled: Boolean(nextCprImportEnabled && String(nextCprImportApiUrl ?? "").trim() && String(nextCprImportAdminKey ?? "").trim()),
    });
    await this.settings.setJson(this.resolveSettingKey(RUNTIME_PROVIDER_SETTINGS_KEY, scope), {
      providerId: scope ?? normalizeProviderId(runtimeProvider.providerId),
      providerFlow: normalizeProviderFlow(runtimeProvider.providerFlow),
    });
    await this.settings.setJson(this.resolveSettingKey(RUNTIME_AUTOMATION_SETTINGS_KEY, scope), {
      signupScenario: normalizeSignupScenario(runtimeAutomation.signupScenario),
      agentIdentityEnabled: Boolean(runtimeAutomation.agentIdentityEnabled),
    });

    return { ok: true };
  }

  @Get("schedule")
  async getSchedule(@Param("providerId") providerId?: string): Promise<RuntimeScheduleConfig> {
    const scope = resolveProviderScope(providerId);
    const fallback = defaultRuntimeScheduleConfig();
    if (scope) {
      fallback.providerId = scope;
      fallback.providerFlow = scope === "grok" ? "oauth-only" : "codex-oauth";
    }
    const config = await this.settings.getJson<RuntimeScheduleConfig>(
      this.resolveSettingKey(RUNTIME_SCHEDULE_SETTINGS_KEY, scope),
      fallback,
    );
    const normalized = normalizeRuntimeScheduleConfig(config);
    return scope
      ? { ...normalized, ...normalizeRuntimeScheduleTarget(scope, normalized.providerFlow) }
      : normalized;
  }

  @Put("schedule")
  async updateSchedule(
    @Body() body: UpdateScheduleDto,
    @Param("providerId") providerId?: string,
  ): Promise<RuntimeScheduleConfig> {
    const unit: RuntimeScheduleConfig["unit"] = body.unit === "hours" ? "hours" : "minutes";
    const count = Math.max(1, Math.round(Number(body.count || 1)));
    const sequentialTaskIntervalMinutes = Math.max(
      1,
      Math.round(Number(body.sequentialTaskIntervalMinutes || 5)),
    );
    const mode = normalizeScheduleMode(body.mode);
    const scope = resolveProviderScope(providerId || body.providerId);
    const target = normalizeRuntimeScheduleTarget(scope ?? body.providerId, body.providerFlow);
    const nextConfig: RuntimeScheduleConfig = {
      enabled: Boolean(body.enabled),
      smsInventoryMonitorEnabled: Boolean(body.smsInventoryMonitorEnabled),
      smsInventoryMonitorIntervalSeconds: Math.max(2, Math.round(Number(body.smsInventoryMonitorIntervalSeconds || 2))),
      providerId: target.providerId,
      providerFlow: target.providerFlow,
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
    await this.settings.setJson(this.resolveSettingKey(RUNTIME_SCHEDULE_SETTINGS_KEY, scope), nextConfig);
    return nextConfig;
  }

  @Get("node-proxy")
  async getNodeProxy(@Param("providerId") providerId?: string): Promise<RuntimeNodeProxyConfig> {
    const scope = resolveProviderScope(providerId);
    const config = await this.settings.getJson<RuntimeNodeProxyConfig>(
      this.resolveSettingKey(RUNTIME_NODE_PROXY_SETTINGS_KEY, scope),
      defaultRuntimeNodeProxyConfig(),
    );
    return normalizeRuntimeNodeProxyConfig(config);
  }

  @Put("node-proxy")
  async updateNodeProxy(
    @Body() body: Partial<RuntimeNodeProxyConfig>,
    @Param("providerId") providerId?: string,
  ): Promise<RuntimeNodeProxyConfig> {
    const scope = resolveProviderScope(providerId);
    const nextConfig = normalizeRuntimeNodeProxyConfig(body);
    await this.settings.setJson(this.resolveSettingKey(RUNTIME_NODE_PROXY_SETTINGS_KEY, scope), nextConfig);
    return nextConfig;
  }

  @Get("node-proxy/selectors")
  async getNodeProxySelectors(
    @Query("controllerUrl") controllerUrl?: string,
    @Query("secret") secret?: string,
    @Param("providerId") providerId?: string,
  ): Promise<{ selectors: { name: string; now: string; type: string }[] }> {
    const current = await this.getNodeProxy(providerId);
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
    @Param("providerId") providerId?: string,
  ): Promise<{ nodes: { name: string; enabled: boolean }[] }> {
    const current = await this.getNodeProxy(providerId);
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
    @Param("providerId") providerId?: string,
  ): Promise<{ name: string; delayMs: number | null; ok: boolean }> {
    const current = await this.getNodeProxy(providerId);
    if (!this.nodeProxy) {
      return { name: String(name || ""), delayMs: null, ok: false };
    }
    return this.nodeProxy.testNodeDelay({
      name: String(name || ""),
      controllerUrl: String(controllerUrl ?? current.controllerUrl),
      secret: String(secret ?? current.secret),
    });
  }

  private async loadRuntimeOverrides(providerId?: string): Promise<RuntimeConfigOverrides> {
    const scope = resolveProviderScope(providerId);
    const overrides = scope
      ? await this.settings.ensureProviderRuntimeOverrides(scope)
      : await this.settings.ensureRuntimeOverrides();
    return {
      ...overrides,
      providerId: normalizeProviderId(overrides.providerId),
      providerFlow: normalizeProviderFlow(overrides.providerFlow),
      signupScenario: normalizeSignupScenario(overrides.signupScenario),
      mail: pickKnownMailOverrides(overrides.mail),
      sms: pickKnownSmsOverrides(overrides.sms),
      ...pickKnownProviderOverrides(overrides),
      ...pickKnownAutomationOverrides(overrides),
    };
  }

  private resolveSettingKey(baseKey: string, providerId: RuntimeProviderScope | null): string {
    return providerId ? providerScopedSettingKey(baseKey, providerId) : baseKey;
  }
}

function resolveProviderScope(value: unknown): RuntimeProviderScope | null {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "grok" || normalized === "openai"
    ? normalizeRuntimeProviderScope(normalized)
    : null;
}

function normalizeScheduleTime(value: unknown): string {
  const text = String(value || "").trim();
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : "";
}

function formatSettingsError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

function pickKnownProviderOverrides(value: RuntimeConfigOverrides): RuntimeProviderOverrides {
  const result: RuntimeProviderOverrides = {};
  for (const key of DB_BACKED_PROVIDER_FIELDS) {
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

function normalizeUsdPrice(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return "";
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 && /^\d+(?:\.\d+)?$/.test(raw) ? raw : "";
}

function normalizeSmsCodeGgPolicy(value: unknown): "cheapest" | "best_success" {
  return String(value ?? "").trim().toLowerCase() === "best_success" ? "best_success" : "cheapest";
}

function normalizePhoneNumberDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function normalizeSmsPoolPricingOption(value: unknown): number {
  const parsed = Math.round(Number(value));
  return parsed === 0 ? 0 : 1;
}
