import { SmsProviderService } from "../src/automation/sms-provider.service";
import type { AutomationConfig } from "../src/automation/automation.types";
import { createInMemoryDb } from "../src/database/sqlite";

function buildConfig(overrides: Partial<AutomationConfig["sms"]> = {}): AutomationConfig {
  return {
    sms: {
      provider: "none",
      heroSmsApiKey: "",
      heroSmsBaseUrl: "https://hero-sms.com/stubs/handler_api.php",
      heroSmsProxyUrl: "",
      heroSmsService: "dr",
      heroSmsCountry: 182,
      heroSmsMaxPrice: 0.3,
      heroSmsPollAttempts: 48,
      heroSmsPollIntervalMs: 5000,
      ...overrides,
    },
  } as AutomationConfig;
}

describe("SmsProviderService", () => {
  function createService(): SmsProviderService {
    return new SmsProviderService(createInMemoryDb() as any);
  }

  it("returns null when SMS provider is disabled", () => {
    const service = createService();

    expect(service.create(buildConfig())).toBeNull();
  });

  it("requires HeroSMS API key when HeroSMS is enabled", () => {
    const service = createService();

    expect(() => service.create(buildConfig({ provider: "herosms" })))
      .toThrow("SMS_PROVIDER=herosms 时必须配置 HERO_SMS_API_KEY");
  });

  it("creates an activation broker for HeroSMS config", async () => {
    const service = createService();
    const logger = {
      info: jest.fn(),
    } as any;

    const broker = service.create(buildConfig({
      provider: "herosms",
      heroSmsApiKey: "key-1",
      heroSmsPollAttempts: 3,
      heroSmsPollIntervalMs: 10,
    }), logger);

    expect(broker).toEqual(expect.objectContaining({
      getActivation: expect.any(Function),
      markAsSucceed: expect.any(Function),
      markAsFailed: expect.any(Function),
    }));
    expect(logger.info).toHaveBeenCalledWith("HeroSMS 接码 provider 已启用", expect.objectContaining({
      service: "dr",
      country: 182,
      pollAttempts: 3,
      pollIntervalMs: 10,
      maxSuccessfulUsesPerActivation: 3,
    }));
  });

  it("reuses the same HeroSMS broker for identical config so phone activations can be used up to three times", () => {
    const service = createService();
    const config = buildConfig({
      provider: "herosms",
      heroSmsApiKey: "key-1",
      heroSmsPollAttempts: 3,
      heroSmsPollIntervalMs: 10,
    });
    const logger = {
      info: jest.fn(),
    } as any;

    const firstBroker = service.create(config, logger);
    const secondBroker = service.create(config, logger);

    expect(secondBroker).toBe(firstBroker);
    expect(logger.info).toHaveBeenLastCalledWith("HeroSMS 接码 broker 已复用", expect.objectContaining({
      service: "dr",
      country: 182,
      maxPrice: 0.3,
      maxSuccessfulUsesPerActivation: 3,
    }));
  });
});
