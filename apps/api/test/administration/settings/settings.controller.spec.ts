import { SettingsController } from "../../../src/administration/settings/settings.controller";
import { getHeroSmsCountries, getHeroSmsOperators } from "../../../src/registration/automation/sms/hero-sms";
import { getLocalSmsPoolCountries, getSmsPoolCountries, getSmsPoolPools, getSmsPoolServices } from "../../../src/registration/automation/sms/sms-pool";
import { getSmsBowerCountries } from "../../../src/registration/automation/sms/smsbower";
import {
  getSmsCodeGgCatalogCountries,
  getSmsCodeGgCatalogOperators,
  getSmsCodeGgCatalogProducts,
  getSmsCodeGgCatalogServices,
} from "../../../src/registration/automation/sms/smscode";

jest.mock("../../../src/registration/automation/sms/hero-sms", () => ({
  getHeroSmsCountries: jest.fn(),
  getHeroSmsOperators: jest.fn(),
}));
jest.mock("../../../src/registration/automation/sms/sms-pool", () => ({
  getLocalSmsPoolCountries: jest.fn(() => [
    {
      id: 43,
      chn: "",
      eng: "Argentina",
      rus: "",
      name: "Argentina",
      shortName: "AR",
      cc: "54",
      region: "South America",
      visible: true,
      retry: true,
      disabled: false,
    },
  ]),
  getSmsPoolCountries: jest.fn(),
  getSmsPoolPools: jest.fn(),
  getSmsPoolServices: jest.fn(),
}));
jest.mock("../../../src/registration/automation/sms/smsbower", () => ({
  getSmsBowerCountries: jest.fn(),
}));
jest.mock("../../../src/registration/automation/sms/smscode", () => ({
  getSmsCodeGgCatalogCountries: jest.fn(),
  getSmsCodeGgCatalogOperators: jest.fn(),
  getSmsCodeGgCatalogProducts: jest.fn(),
  getSmsCodeGgCatalogServices: jest.fn(),
}));

const mockedGetHeroSmsCountries = jest.mocked(getHeroSmsCountries);
const mockedGetHeroSmsOperators = jest.mocked(getHeroSmsOperators);
const mockedGetSmsPoolCountries = jest.mocked(getSmsPoolCountries);
const mockedGetLocalSmsPoolCountries = jest.mocked(getLocalSmsPoolCountries);
const mockedGetSmsPoolPools = jest.mocked(getSmsPoolPools);
const mockedGetSmsPoolServices = jest.mocked(getSmsPoolServices);
const mockedGetSmsBowerCountries = jest.mocked(getSmsBowerCountries);
const mockedGetSmsCodeGgCatalogCountries = jest.mocked(getSmsCodeGgCatalogCountries);
const mockedGetSmsCodeGgCatalogOperators = jest.mocked(getSmsCodeGgCatalogOperators);
const mockedGetSmsCodeGgCatalogProducts = jest.mocked(getSmsCodeGgCatalogProducts);
const mockedGetSmsCodeGgCatalogServices = jest.mocked(getSmsCodeGgCatalogServices);

describe("SettingsController", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it("returns runtime-backed integrations only", async () => {
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        providerId: "openai",
        providerFlow: "codex-oauth",
        signupScenario: "chatgpt",
        agentIdentityEnabled: true,
        mail: { provider: "mailpool" },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
        sub2apiAccountPriority: 1,
      }),
    } as any);

    const config = await controller.getIntegrations();

    expect(config).not.toHaveProperty("flowDelayMs");
    expect(config).not.toHaveProperty("mailPoolEmail");
    expect(config).not.toHaveProperty("mailDuckEmail");
    expect(config).not.toHaveProperty("mailDuckToken");
    expect(config).toHaveProperty("providerId", "openai");
    expect(config).toHaveProperty("providerFlow", "codex-oauth");
    expect(config).toHaveProperty("signupScenario", "chatgpt");
    expect(config).toHaveProperty("agentIdentityEnabled", true);
  });

  it("persists runtime integrations in DB", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const runtimeOverrides = {
      mail: { provider: "mailpool" },
      sms: { provider: "none" },
      providerId: "openai",
      providerFlow: "codex-oauth",
      signupScenario: "chatgpt",
      agentIdentityEnabled: false,
      sub2apiEnabled: false,
      sub2apiApiUrl: "",
      sub2apiApiKey: "",
      sub2apiGroupIds: "",
      sub2apiAccountPriority: 1,
    };
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue(runtimeOverrides),
      ensureProviderRuntimeOverrides: jest.fn().mockResolvedValue(runtimeOverrides),
      setJson,
    } as any);

    const result = await controller.updateIntegrations({
      providerId: "grok",
      providerFlow: "full",
      signupScenario: "chatgpt-phone-first",
      agentIdentityEnabled: true,
      sub2apiApiUrl: "https://sub2api.example.com",
      sub2apiApiKey: "secret",
      sub2apiGroupIds: "1,2",
      sub2apiAccountPriority: "7",
      cprImportApiUrl: "https://cpr.example.com/api/admin/accounts/import",
      cprImportAdminKey: "cpr-secret",
    });

    expect(result).toEqual({ ok: true });
    expect(setJson).toHaveBeenNthCalledWith(1, "runtime_mail_config:grok", {
      provider: "mailpool",
    });
    expect(setJson).toHaveBeenNthCalledWith(2, "runtime_sms_config:grok", {
      provider: "none",
    });
    expect(setJson).toHaveBeenNthCalledWith(3, "runtime_sub2api_config:grok", {
      sub2apiApiUrl: "https://sub2api.example.com",
      sub2apiApiKey: "secret",
      sub2apiGroupIds: "1,2",
      sub2apiAccountPriority: 7,
      sub2apiEnabled: true,
    });
    expect(setJson).toHaveBeenNthCalledWith(4, "runtime_cpr_import_config:grok", {
      cprImportApiUrl: "https://cpr.example.com/api/admin/accounts/import",
      cprImportAdminKey: "cpr-secret",
      cprImportEnabled: true,
    });
    expect(setJson).toHaveBeenNthCalledWith(5, "runtime_provider_config:grok", {
      providerId: "grok",
      providerFlow: "full",
    });
    expect(setJson).toHaveBeenNthCalledWith(6, "runtime_automation_config:grok", {
      signupScenario: "chatgpt-phone-first",
      agentIdentityEnabled: true,
    });
  });

  it("keeps delivery credentials while explicitly disabling Sub2API and CPR", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const runtimeOverrides = {
      mail: { provider: "mailpool" },
      sms: { provider: "none" },
      sub2apiEnabled: true,
      sub2apiApiUrl: "https://sub2api.example.com",
      sub2apiApiKey: "sub2-secret",
      sub2apiGroupIds: "3",
      sub2apiAccountPriority: 5,
      cprImportEnabled: true,
      cprImportApiUrl: "https://cpr.example.com/api/admin/accounts/import",
      cprImportAdminKey: "cpr-secret",
    };
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue(runtimeOverrides),
      ensureProviderRuntimeOverrides: jest.fn().mockResolvedValue(runtimeOverrides),
      setJson,
    } as any);

    await controller.updateIntegrations({
      sub2apiEnabled: false,
      cprImportEnabled: false,
    });

    expect(setJson).toHaveBeenNthCalledWith(3, "runtime_sub2api_config", {
      sub2apiApiUrl: "https://sub2api.example.com",
      sub2apiApiKey: "sub2-secret",
      sub2apiGroupIds: "3",
      sub2apiAccountPriority: 5,
      sub2apiEnabled: false,
    });
    expect(setJson).toHaveBeenNthCalledWith(4, "runtime_cpr_import_config", {
      cprImportApiUrl: "https://cpr.example.com/api/admin/accounts/import",
      cprImportAdminKey: "cpr-secret",
      cprImportEnabled: false,
    });
  });

  it("returns Sub2API groups from the configured admin API", async () => {
    const listGroups = jest.fn().mockResolvedValue([
      {
        id: 3,
        name: "新兵",
        description: "",
        platform: "openai",
        status: "active",
        accountCount: 12,
        activeAccountCount: 10,
        sortOrder: 2,
      },
    ]);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sub2apiEnabled: true,
        sub2apiApiUrl: "https://sub2api.example.com",
        sub2apiApiKey: "secret",
      }),
    } as any, undefined, { listGroups } as any);

    await expect(controller.getSub2ApiGroups()).resolves.toEqual({
      groups: [expect.objectContaining({ id: 3, name: "新兵" })],
    });
    expect(listGroups).toHaveBeenCalledWith({
      apiUrl: "https://sub2api.example.com",
      apiKey: "secret",
    });
  });

  it("does not load Sub2API groups when delivery is disabled", async () => {
    const listGroups = jest.fn();
    const controller = new SettingsController({
      ensureProviderRuntimeOverrides: jest.fn().mockResolvedValue({
        sub2apiEnabled: false,
        sub2apiApiUrl: "https://sub2api.example.com",
        sub2apiApiKey: "stale-secret",
      }),
    } as any, undefined, { listGroups } as any);

    await expect(controller.getSub2ApiGroups("openai")).resolves.toEqual({ groups: [] });
    expect(listGroups).not.toHaveBeenCalled();
  });

  it("reports Sub2API group loading errors without leaking an unhandled exception", async () => {
    const listGroups = jest.fn().mockRejectedValue(new Error("Invalid admin API key"));
    const controller = new SettingsController({
      ensureProviderRuntimeOverrides: jest.fn().mockResolvedValue({
        sub2apiEnabled: true,
        sub2apiApiUrl: "https://sub2api.example.com",
        sub2apiApiKey: "bad-secret",
      }),
    } as any, undefined, { listGroups } as any);

    await expect(controller.getSub2ApiGroups("openai")).rejects.toMatchObject({
      status: 502,
      response: expect.objectContaining({
        message: "Sub2API 分组读取失败: Invalid admin API key",
      }),
    });
  });

  it("persists HeroSMS runtime settings in DB", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: { provider: "mailpool" },
        sms: { provider: "none" },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    const result = await controller.updateIntegrations({
      smsProvider: "herosms",
      smsMaxSuccessfulTokenBindings: "4",
      heroSmsApiKey: "hero-key",
      heroSmsBaseUrl: "https://hero.example/stubs/handler_api.php",
      heroSmsService: "dr",
      heroSmsCountry: "52",
      heroSmsOperator: "dtac",
      heroSmsMinPrice: "0.02",
      heroSmsMaxPrice: "0.08",
      heroSmsPollAttempts: "9",
      heroSmsPollIntervalMs: "1500",
    });

    expect(result).toEqual({ ok: true });
    expect(setJson).toHaveBeenNthCalledWith(2, "runtime_sms_config", {
      provider: "herosms",
      smsMaxSuccessfulTokenBindings: 4,
      heroSmsApiKey: "hero-key",
      heroSmsBaseUrl: "https://hero.example/stubs/handler_api.php",
      heroSmsService: "dr",
      heroSmsCountry: 52,
      heroSmsOperator: "dtac",
      heroSmsMinPrice: 0.02,
      heroSmsMaxPrice: 0.08,
      heroSmsPollAttempts: 9,
      heroSmsPollIntervalMs: 1500,
    });
  });

  it("persists SMSCode v2 runtime settings in DB", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: { provider: "mailpool" },
        sms: { provider: "none" },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    await expect(controller.updateIntegrations({
      smsProvider: "smscode",
      smsCodeGgApiKey: "sc-token",
      smsCodeGgBaseUrl: "https://api.smscode.gg",
      smsCodeGgCountryId: "48",
      smsCodeGgPlatformId: "62",
      smsCodeGgCatalogProductId: "88",
      smsCodeGgOperatorId: "42",
      smsCodeGgMinPrice: "0.20",
      smsCodeGgMaxPrice: "0.50",
      smsCodeGgPreferProvider: "carrier-a",
      smsCodeGgPolicy: "best_success",
      smsCodeGgPollAttempts: "9",
      smsCodeGgPollIntervalMs: "1500",
    })).resolves.toEqual({ ok: true });

    expect(setJson).toHaveBeenNthCalledWith(2, "runtime_sms_config", {
      provider: "smscode",
      smsCodeGgApiKey: "sc-token",
      smsCodeGgBaseUrl: "https://api.smscode.gg",
      smsCodeGgCountryId: 48,
      smsCodeGgPlatformId: 62,
      smsCodeGgCatalogProductId: 88,
      smsCodeGgOperatorId: 42,
      smsCodeGgMinPrice: "0.20",
      smsCodeGgMaxPrice: "0.50",
      smsCodeGgPreferProvider: "carrier-a",
      smsCodeGgPolicy: "best_success",
      smsCodeGgPollAttempts: 9,
      smsCodeGgPollIntervalMs: 1500,
    });
  });

  it("returns SMSCode catalog selections through the official SDK adapter", async () => {
    mockedGetSmsCodeGgCatalogCountries.mockResolvedValueOnce([{
      id: 48,
      code: "co",
      name: "Colombia",
      dialCode: "57",
      emoji: "🇨🇴",
    }]);
    mockedGetSmsCodeGgCatalogServices.mockResolvedValueOnce([{
      id: 62,
      code: "openai",
      name: "OpenAI (ChatGPT)",
    }]);
    mockedGetSmsCodeGgCatalogProducts.mockResolvedValueOnce([{
      id: 1024,
      catalogProductId: 88,
      name: "OpenAI (ChatGPT) - Colombia",
      priceUsd: "0.0800",
      available: 12,
      operatorId: 42,
      operatorName: "Claro",
    }]);
    mockedGetSmsCodeGgCatalogOperators.mockResolvedValueOnce([{
      id: 42,
      code: "claro",
      name: "Claro",
    }]);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "smscode",
          smsCodeGgApiKey: "sc-token",
          smsCodeGgBaseUrl: "https://api.smscode.gg",
          smsCodeGgCountryId: 48,
          smsCodeGgPlatformId: 62,
        },
      }),
    } as any);

    await expect(controller.getSmsCodeGgCountries()).resolves.toEqual({
      countries: [expect.objectContaining({ id: 48, name: "Colombia" })],
    });
    await expect(controller.getSmsCodeGgServices("48")).resolves.toEqual({
      services: [expect.objectContaining({ id: 62, name: "OpenAI (ChatGPT)" })],
    });
    await expect(controller.getSmsCodeGgProducts("48", "62")).resolves.toEqual({
      products: [expect.objectContaining({ id: 1024, catalogProductId: 88, priceUsd: "0.0800" })],
    });
    await expect(controller.getSmsCodeGgOperators("48", "62")).resolves.toEqual({
      operators: [expect.objectContaining({ id: 42, name: "Claro" })],
    });
    expect(mockedGetSmsCodeGgCatalogProducts).toHaveBeenCalledWith({
      apiKey: "sc-token",
      baseUrl: "https://api.smscode.gg",
    }, { countryId: 48, platformId: 62 });
  });

  it("persists SMSPool runtime settings in DB", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: { provider: "mailpool" },
        sms: { provider: "none" },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    const result = await controller.updateIntegrations({
      smsProvider: "sms-pool",
      smsMaxSuccessfulTokenBindings: "5",
      smsPoolApiKey: "sms-pool-key",
      smsPoolBaseUrl: "https://sms-pool.example",
      smsPoolService: "671",
      smsPoolCountry: "1",
      smsPoolPool: "3",
      smsPoolPreferredPhoneNumber: "+1 555 123 4567",
      smsPoolMaxPrice: "0.1",
      smsPoolPricingOption: "0",
      smsPoolPollAttempts: "9",
      smsPoolPollIntervalMs: "1500",
    });

    expect(result).toEqual({ ok: true });
    expect(setJson).toHaveBeenNthCalledWith(2, "runtime_sms_config", {
      provider: "sms-pool",
      smsMaxSuccessfulTokenBindings: 5,
      smsPoolApiKey: "sms-pool-key",
      smsPoolBaseUrl: "https://sms-pool.example",
      smsPoolService: "671",
      smsPoolCountry: 1,
      smsPoolPool: "3",
      smsPoolPreferredPhoneNumber: "15551234567",
      smsPoolMaxPrice: 0.1,
      smsPoolPricingOption: 0,
      smsPoolPollAttempts: 9,
      smsPoolPollIntervalMs: 1500,
    });
  });

  it("persists SMSBower runtime settings in DB", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: { provider: "mailpool" },
        sms: { provider: "none" },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    const result = await controller.updateIntegrations({
      smsProvider: "smsbower",
      smsMaxSuccessfulTokenBindings: "4",
      smsBowerApiKey: "smsbower-key",
      smsBowerBaseUrl: "https://smsbower.example/stubs/handler_api.php",
      smsBowerService: "dr",
      smsBowerCountry: "1",
      smsBowerPreferredPhoneNumber: "+57 318 1231372",
      smsBowerMinPrice: "0.02",
      smsBowerMaxPrice: "0.08",
      smsBowerPollAttempts: "9",
      smsBowerPollIntervalMs: "1500",
    });

    expect(result).toEqual({ ok: true });
    expect(setJson).toHaveBeenNthCalledWith(2, "runtime_sms_config", {
      provider: "smsbower",
      smsMaxSuccessfulTokenBindings: 4,
      smsBowerApiKey: "smsbower-key",
      smsBowerBaseUrl: "https://smsbower.example/stubs/handler_api.php",
      smsBowerService: "dr",
      smsBowerCountry: 1,
      smsBowerPreferredPhoneNumber: "573181231372",
      smsBowerMinPrice: 0.02,
      smsBowerMaxPrice: 0.08,
      smsBowerPollAttempts: 9,
      smsBowerPollIntervalMs: 1500,
    });
  });

  it("persists GrizzlySMS runtime settings in DB", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: { provider: "mailpool" },
        sms: { provider: "none" },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    const result = await controller.updateIntegrations({
      smsProvider: "grizzlysms",
      smsMaxSuccessfulTokenBindings: "4",
      grizzlySmsApiKey: "grizzly-key",
      grizzlySmsBaseUrl: "https://grizzly.example/stubs/handler_api.php",
      grizzlySmsService: "dr",
      grizzlySmsCountry: "1",
      grizzlySmsPreferredPhoneNumber: "+1 555 765 4321",
      grizzlySmsMinPrice: "0.03",
      grizzlySmsMaxPrice: "0.11",
      grizzlySmsPollAttempts: "15",
      grizzlySmsPollIntervalMs: "3000",
    });

    expect(result).toEqual({ ok: true });
    expect(setJson).toHaveBeenNthCalledWith(2, "runtime_sms_config", {
      provider: "grizzlysms",
      smsMaxSuccessfulTokenBindings: 4,
      grizzlySmsApiKey: "grizzly-key",
      grizzlySmsBaseUrl: "https://grizzly.example/stubs/handler_api.php",
      grizzlySmsService: "dr",
      grizzlySmsCountry: 1,
      grizzlySmsPreferredPhoneNumber: "15557654321",
      grizzlySmsMinPrice: 0.03,
      grizzlySmsMaxPrice: 0.11,
      grizzlySmsPollAttempts: 15,
      grizzlySmsPollIntervalMs: 3000,
    });
  });

  it("returns HeroSMS countries from the SMS provider", async () => {
    mockedGetHeroSmsCountries.mockResolvedValueOnce([{
      id: 52,
      rus: "Таиланд",
      eng: "Thailand",
      chn: "泰国",
      visible: true,
      retry: true,
      disabled: false,
    }]);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "herosms",
          heroSmsApiKey: "hero-key",
          heroSmsBaseUrl: "https://hero.example/stubs/handler_api.php",
        },
      }),
    } as any);

    await expect(controller.getHeroSmsCountries()).resolves.toEqual({
      countries: [expect.objectContaining({
        id: 52,
        chn: "泰国",
        disabled: false,
      })],
    });
    expect(mockedGetHeroSmsCountries).toHaveBeenCalledWith({
      apiKey: "hero-key",
      baseUrl: "https://hero.example/stubs/handler_api.php",
    });
  });

  it("returns HeroSMS operators for the selected service and country", async () => {
    mockedGetHeroSmsOperators.mockResolvedValueOnce([
      { name: "any", localName: "任何操作员", availableCount: 761, disabled: false },
      { name: "ais", localName: "AIS", availableCount: 0, disabled: true },
    ]);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "herosms",
          heroSmsApiKey: "hero-key",
          heroSmsBaseUrl: "https://hero.example/stubs/handler_api.php",
          heroSmsService: "dr",
          heroSmsCountry: 182,
        },
      }),
    } as any);

    await expect(controller.getHeroSmsOperators("dr", "52")).resolves.toEqual({
      operators: [
        { name: "any", localName: "任何操作员", availableCount: 761, disabled: false },
        { name: "ais", localName: "AIS", availableCount: 0, disabled: true },
      ],
    });
    expect(mockedGetHeroSmsOperators).toHaveBeenCalledWith({
      apiKey: "hero-key",
      baseUrl: "https://hero.example/stubs/handler_api.php",
    }, {
      service: "dr",
      country: 52,
    });
  });

  it("returns SMSPool countries, services and pools from SMSPool endpoints", async () => {
    mockedGetSmsPoolCountries.mockResolvedValueOnce([{
      id: 1,
      chn: "",
      eng: "United States",
      rus: "",
      name: "United States",
      shortName: "US",
      cc: "1",
      region: "North America",
      visible: true,
      retry: true,
      disabled: false,
    }]);
    mockedGetSmsPoolServices.mockResolvedValueOnce([{
      id: 671,
      name: "OpenAI / ChatGPT",
      favourite: false,
      disabled: false,
    }]);
    mockedGetSmsPoolPools.mockResolvedValueOnce([{
      id: 3,
      name: "Charlie",
      disabled: false,
    }]);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "sms-pool",
          smsPoolBaseUrl: "https://sms-pool.example",
          smsPoolCountry: 1,
        },
      }),
    } as any);

    await expect(controller.getSmsPoolCountries()).resolves.toEqual({
      countries: [expect.objectContaining({
        id: 1,
        eng: "United States",
        disabled: false,
      })],
    });
    await expect(controller.getSmsPoolServices("1")).resolves.toEqual({
      services: [expect.objectContaining({
        id: 671,
        name: "OpenAI / ChatGPT",
      })],
    });
    await expect(controller.getSmsPoolPools()).resolves.toEqual({
      pools: [expect.objectContaining({
        id: 3,
        name: "Charlie",
      })],
    });
    expect(mockedGetSmsPoolCountries).toHaveBeenCalledWith({
      baseUrl: "https://sms-pool.example",
    });
    expect(mockedGetSmsPoolServices).toHaveBeenCalledWith({
      baseUrl: "https://sms-pool.example",
    }, {
      country: 1,
    });
    expect(mockedGetSmsPoolPools).toHaveBeenCalledWith({
      baseUrl: "https://sms-pool.example",
    });
  });

  it("returns empty SMSPool services when the public endpoint fails", async () => {
    mockedGetSmsPoolServices.mockRejectedValueOnce(new Error("network down"));
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "sms-pool",
          smsPoolBaseUrl: "https://sms-pool.example",
          smsPoolCountry: 1,
        },
      }),
    } as any);

    await expect(controller.getSmsPoolServices("1")).resolves.toEqual({
      services: [],
    });
  });

  it("returns empty SMSPool pools when the public endpoint fails", async () => {
    mockedGetSmsPoolPools.mockRejectedValueOnce(new Error("network down"));
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "sms-pool",
          smsPoolBaseUrl: "https://sms-pool.example",
        },
      }),
    } as any);

    await expect(controller.getSmsPoolPools()).resolves.toEqual({
      pools: [],
    });
  });

  it("falls back to local SMSPool countries when the public endpoint fails", async () => {
    mockedGetSmsPoolCountries.mockRejectedValueOnce(new Error("network down"));
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "sms-pool",
          smsPoolBaseUrl: "https://sms-pool.example",
        },
      }),
    } as any);

    await expect(controller.getSmsPoolCountries()).resolves.toEqual({
      countries: [expect.objectContaining({
        id: 43,
        eng: "Argentina",
        shortName: "AR",
        cc: "54",
      })],
    });
    expect(mockedGetLocalSmsPoolCountries).toHaveBeenCalled();
  });

  it("returns SMSBower countries from the configured provider", async () => {
    mockedGetSmsBowerCountries.mockResolvedValueOnce([{
      id: 69,
      rus: "",
      eng: "United States",
      chn: "",
      name: "United States",
      shortName: "US",
      cc: "1",
      visible: true,
      retry: true,
      disabled: false,
    }]);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "smsbower",
          smsBowerApiKey: "smsbower-key",
          smsBowerBaseUrl: "https://smsbower.example/stubs/handler_api.php",
        },
      }),
    } as any);

    await expect(controller.getSmsBowerCountries()).resolves.toEqual({
      countries: [expect.objectContaining({
        id: 69,
        eng: "United States",
        shortName: "US",
        cc: "1",
        disabled: false,
      })],
    });
    expect(mockedGetSmsBowerCountries).toHaveBeenCalledWith({
      apiKey: "smsbower-key",
      baseUrl: "https://smsbower.example/stubs/handler_api.php",
    });
  });

  it("returns no SMSBower countries until SMSBower is configured", async () => {
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "none",
          smsBowerApiKey: "smsbower-key",
        },
      }),
    } as any);

    await expect(controller.getSmsBowerCountries()).resolves.toEqual({
      countries: [],
    });
    expect(mockedGetSmsBowerCountries).not.toHaveBeenCalled();
  });

  it("returns GrizzlySMS countries from the configured provider", async () => {
    mockedGetSmsBowerCountries.mockResolvedValueOnce([{
      id: 1,
      rus: "",
      eng: "United States",
      chn: "",
      name: "United States",
      shortName: "US",
      cc: "1",
      visible: true,
      retry: true,
      disabled: false,
    }]);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "grizzlysms",
          grizzlySmsApiKey: "grizzly-key",
          grizzlySmsBaseUrl: "https://grizzly.example/stubs/handler_api.php",
        },
      }),
    } as any);

    await expect(controller.getGrizzlySmsCountries()).resolves.toEqual({
      countries: [expect.objectContaining({
        id: 1,
        eng: "United States",
        shortName: "US",
        cc: "1",
        disabled: false,
      })],
    });
    expect(mockedGetSmsBowerCountries).toHaveBeenCalledWith({
      apiKey: "grizzly-key",
      label: "GrizzlySMS",
      baseUrl: "https://grizzly.example/stubs/handler_api.php",
    });
  });

  it("returns no GrizzlySMS countries until GrizzlySMS is configured", async () => {
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        sms: {
          provider: "none",
          grizzlySmsApiKey: "grizzly-key",
        },
      }),
    } as any);

    await expect(controller.getGrizzlySmsCountries()).resolves.toEqual({
      countries: [],
    });
    expect(mockedGetSmsBowerCountries).not.toHaveBeenCalled();
  });

  it("persists cfworker integration mail settings only", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: {
          provider: "cfworker",
          apiBase: "https://mail.example.com",
        },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    const result = await controller.updateIntegrations({
      mailProvider: "cfworker",
      mailAdminEmail: "admin@example.com",
    });

    expect(result).toEqual({ ok: true });
    expect(setJson).toHaveBeenNthCalledWith(1, "runtime_mail_config", {
      provider: "cfworker",
      apiBase: "https://mail.example.com",
      adminEmail: "admin@example.com",
    });
  });

  it("persists normalized CatchMail settings independently from CFWorker", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: {
          provider: "mailpool",
          apiBase: "https://mail.example.com",
          catchmailApiBase: "https://api.catchmail.io",
          catchmailDomains: [],
        },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    await controller.updateIntegrations({
      mailProvider: "catchmail",
      mailCatchmailApiBase: "https://api.catchmail.io/",
      mailCatchmailDomains: ["YAHOOMAILX.EU.CC", "@protonmailz.eu.cc", "yahoomailx.eu.cc"],
    });

    expect(setJson).toHaveBeenNthCalledWith(1, "runtime_mail_config", {
      provider: "catchmail",
      apiBase: "https://mail.example.com",
      catchmailApiBase: "https://api.catchmail.io/",
      catchmailDomains: ["yahoomailx.eu.cc", "protonmailz.eu.cc"],
    });
  });

  it("keeps cfworker config unchanged for self-built mail", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        mail: {
          provider: "cfworker",
          apiBase: "https://mail.example.com",
          adminEmail: "admin@example.com",
          adminPassword: "secret",
          domain: "example.com",
        },
        sub2apiEnabled: false,
        sub2apiApiUrl: "",
        sub2apiApiKey: "",
        sub2apiGroupIds: "",
      }),
      setJson,
    } as any);

    const config = await controller.getIntegrations();
    expect(config.mailProvider).toBe("cfworker");

    await controller.updateIntegrations({
      mailProvider: "cfworker",
    });

    expect(setJson).toHaveBeenNthCalledWith(1, "runtime_mail_config", {
      provider: "cfworker",
      apiBase: "https://mail.example.com",
      adminEmail: "admin@example.com",
      adminPassword: "secret",
      domain: "example.com",
    });
  });

  it("returns default schedule settings when none exist", async () => {
    const controller = new SettingsController({
      getJson: jest.fn().mockResolvedValue({
        enabled: false,
        unit: "minutes",
        every: 60,
        count: 1,
        mode: "random",
        windowStart: "",
        windowEnd: "",
      }),
    } as any);

    await expect(controller.getSchedule()).resolves.toEqual({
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
  });

  it("persists schedule settings with normalized time values", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      setJson,
    } as any);

    const result = await controller.updateSchedule({
      enabled: true,
      smsInventoryMonitorEnabled: true,
      smsInventoryMonitorIntervalSeconds: 2,
      providerId: "openai",
      providerFlow: "codex-oauth",
      unit: "hours",
      every: 2,
      count: 3,
      sequentialTaskIntervalMinutes: 7,
      mode: "sequential",
      windowStart: "09:30",
      windowEnd: "18:00",
    });

    expect(result).toEqual({
      enabled: true,
      smsInventoryMonitorEnabled: true,
      smsInventoryMonitorIntervalSeconds: 2,
      providerId: "openai",
      providerFlow: "codex-oauth",
      unit: "hours",
      every: 2,
      count: 3,
      sequentialTaskIntervalMinutes: 7,
      mode: "sequential",
      windowStart: "09:30",
      windowEnd: "18:00",
    });
    expect(setJson).toHaveBeenCalledWith("runtime_schedule_config:openai", {
      enabled: true,
      smsInventoryMonitorEnabled: true,
      smsInventoryMonitorIntervalSeconds: 2,
      providerId: "openai",
      providerFlow: "codex-oauth",
      unit: "hours",
      every: 2,
      count: 3,
      sequentialTaskIntervalMinutes: 7,
      mode: "sequential",
      windowStart: "09:30",
      windowEnd: "18:00",
    });
  });

  it("enforces a two-second minimum interval for SMS inventory monitoring", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      setJson,
    } as any);

    await controller.updateSchedule({
      enabled: false,
      smsInventoryMonitorEnabled: true,
      smsInventoryMonitorIntervalSeconds: 1,
      unit: "minutes",
      every: 60,
      count: 1,
      mode: "random",
      windowStart: "",
      windowEnd: "",
    });

    expect(setJson).toHaveBeenCalledWith("runtime_schedule_config", expect.objectContaining({
      smsInventoryMonitorEnabled: true,
      smsInventoryMonitorIntervalSeconds: 2,
    }));
  });

  it("persists OpenAI OAuth-only schedules", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      setJson,
    } as any);

    const result = await controller.updateSchedule({
      enabled: true,
      providerId: "openai",
      providerFlow: "oauth-only",
      unit: "minutes",
      every: 30,
      count: 1,
      mode: "random",
      windowStart: "",
      windowEnd: "",
    });

    expect(result).toEqual(expect.objectContaining({
      providerId: "openai",
      providerFlow: "oauth-only",
    }));
  });

  it("enforces a five-minute-per-task minimum interval for sequential schedules", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      setJson,
    } as any);

    await controller.updateSchedule({
      enabled: true,
      unit: "minutes",
      every: 12,
      count: 3,
      mode: "sequential",
      windowStart: "",
      windowEnd: "",
    });

    expect(setJson).toHaveBeenCalledWith("runtime_schedule_config", expect.objectContaining({
      unit: "minutes",
      every: 15,
      count: 3,
      sequentialTaskIntervalMinutes: 5,
      mode: "sequential",
    }));
  });

  it("enforces the configured per-task minimum interval for sequential schedules", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      setJson,
    } as any);

    await controller.updateSchedule({
      enabled: true,
      unit: "minutes",
      every: 10,
      count: 3,
      sequentialTaskIntervalMinutes: 4,
      mode: "sequential",
      windowStart: "",
      windowEnd: "",
    });

    expect(setJson).toHaveBeenCalledWith("runtime_schedule_config", expect.objectContaining({
      unit: "minutes",
      every: 12,
      count: 3,
      sequentialTaskIntervalMinutes: 4,
      mode: "sequential",
    }));
  });

  it("persists continuous schedule mode without applying the sequential interval guard", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      setJson,
    } as any);

    const result = await controller.updateSchedule({
      enabled: true,
      unit: "minutes",
      every: 1,
      count: 3,
      mode: "continuous",
      windowStart: "",
      windowEnd: "",
    });

    expect(result).toEqual(expect.objectContaining({
      unit: "minutes",
      every: 1,
      count: 3,
      mode: "continuous",
    }));
    expect(setJson).toHaveBeenCalledWith("runtime_schedule_config", expect.objectContaining({
      unit: "minutes",
      every: 1,
      count: 3,
      mode: "continuous",
    }));
  });

  it("persists normalized node proxy settings", async () => {
    const setJson = jest.fn().mockResolvedValue(undefined);
    const controller = new SettingsController({
      setJson,
    } as any);

    const result = await controller.updateNodeProxy({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090/",
      secret: " secret ",
      selector: "节点选择",
      selectors: ["节点选择", " 漏网之鱼 ", "节点选择"],
      nodes: [
        { name: " HK 01 ", enabled: true },
        { name: "HK 01", enabled: false },
        { name: "US 01", enabled: false },
        { name: "", enabled: true },
      ],
    });

    expect(result).toEqual({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "secret",
      selector: "节点选择",
      selectors: ["节点选择", "漏网之鱼"],
      nodes: [
        { name: "HK 01", enabled: true },
        { name: "US 01", enabled: false },
      ],
    });
    expect(setJson).toHaveBeenCalledWith("runtime_node_proxy_config", result);
  });

  it("returns Clash selectors for node proxy settings", async () => {
    const nodeProxy = {
      listClashSelectors: jest.fn().mockResolvedValue([
        { name: "🔎 OpenAI", now: "🇯🇵日本丨MIXˣ¹", type: "Selector" },
      ]),
    };
    const controller = new SettingsController({
      getJson: jest.fn().mockResolvedValue({
        enabled: true,
        controllerUrl: "http://127.0.0.1:9090",
        secret: "secret",
        selector: "GLOBAL",
        nodes: [],
      }),
    } as any, nodeProxy as any);

    const result = await controller.getNodeProxySelectors();

    expect(result).toEqual({
      selectors: [
        { name: "🔎 OpenAI", now: "🇯🇵日本丨MIXˣ¹", type: "Selector" },
      ],
    });
    expect(nodeProxy.listClashSelectors).toHaveBeenCalledWith({
      controllerUrl: "http://127.0.0.1:9090",
      secret: "secret",
    });
  });
});
