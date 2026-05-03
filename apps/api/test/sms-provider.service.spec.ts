import { SmsProviderService, SqliteSmsActivationBindingStore } from "../src/automation/sms-provider.service";
import type { AutomationConfig } from "../src/automation/automation.types";
import { createInMemoryDb } from "../src/database/sqlite";
import { smsActivationBindings } from "../src/database/schema";

function buildConfig(overrides: Partial<AutomationConfig["sms"]> = {}): AutomationConfig {
  return {
    sms: {
      provider: "none",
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

  it("requires SMSPool API key when SMSPool is enabled", () => {
    const service = createService();

    expect(() => service.create(buildConfig({ provider: "sms-pool" })))
      .toThrow("SMS_PROVIDER=sms-pool 时必须配置 SMS_POOL_API_KEY");
  });

  it("creates an activation broker for HeroSMS config", async () => {
    const service = createService();
    const logger = {
      info: jest.fn(),
    } as any;

    const broker = service.create(buildConfig({
      provider: "herosms",
      heroSmsApiKey: "key-1",
      heroSmsOperator: "lycamobile",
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
      operator: "lycamobile",
      minPrice: 0,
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
      heroSmsOperator: "lycamobile",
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
      operator: "lycamobile",
      minPrice: 0,
      maxPrice: 0.3,
      maxSuccessfulUsesPerActivation: 3,
    }));
  });

  it("creates an activation broker for SMSPool config", async () => {
    const service = createService();
    const logger = {
      info: jest.fn(),
    } as any;

    const broker = service.create(buildConfig({
      provider: "sms-pool",
      smsPoolApiKey: "key-1",
      smsPoolService: "671",
      smsPoolCountry: 1,
      smsPoolPool: "3",
      smsPoolMaxPrice: 0.1,
      smsPoolPricingOption: 1,
      smsPoolPollAttempts: 3,
      smsPoolPollIntervalMs: 10,
    }), logger);

    expect(broker).toEqual(expect.objectContaining({
      getActivation: expect.any(Function),
      markAsSucceed: expect.any(Function),
      markAsFailed: expect.any(Function),
    }));
    expect(logger.info).toHaveBeenCalledWith("SMSPool 接码 provider 已启用", expect.objectContaining({
      service: "671",
      country: 1,
      pool: "3",
      maxPrice: 0.1,
      pollAttempts: 3,
      pollIntervalMs: 10,
      maxSuccessfulUsesPerActivation: 3,
    }));
  });

  it("allows a later run to take over a stale pending binding for the same activation and email", async () => {
    const db = createInMemoryDb();
    const service = new SmsProviderService(db as any);
    const broker = service.create(buildConfig({
      provider: "herosms",
      heroSmsApiKey: "key-1",
    }));

    await broker?.recordAttempt({
      activationId: "act-1",
      phoneNumber: "15551234567",
      email: "user@example.com",
      runId: "run-old",
      round: 1,
    });
    await expect(broker?.recordAttempt({
      activationId: "act-1",
      phoneNumber: "15551234567",
      email: "user@example.com",
      runId: "run-next",
      round: 2,
    })).resolves.toBeUndefined();

    const rows = await db.db.select().from(smsActivationBindings);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({
      activationId: "act-1",
      email: "user@example.com",
      runId: "run-next",
      status: "pending",
      round: 2,
      tokenPresent: false,
    }));
  });

  it("does not take over a completed token binding for the same activation and email", async () => {
    const db = createInMemoryDb();
    const service = new SmsProviderService(db as any);
    const broker = service.create(buildConfig({
      provider: "herosms",
      heroSmsApiKey: "key-1",
    }));

    await broker?.recordAttempt({
      activationId: "act-1",
      phoneNumber: "15551234567",
      email: "user@example.com",
      runId: "run-old",
      round: 1,
    });
    await broker?.confirmAccountSuccess({
      runId: "run-old",
      email: "user@example.com",
      accountId: "account-1",
      tokenPresent: true,
    });
    await expect(broker?.recordAttempt({
      activationId: "act-1",
      phoneNumber: "15551234567",
      email: "user@example.com",
      runId: "run-next",
      round: 2,
    })).resolves.toBeUndefined();

    const rows = await db.db.select().from(smsActivationBindings);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({
      activationId: "act-1",
      email: "user@example.com",
      runId: "run-old",
      status: "completed",
      round: 1,
      tokenPresent: true,
    }));
  });

  it("marks an activation closed locally so pending rows cannot be restored later", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsActivationBindingStore(db as any);

    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-1",
      phoneNumber: "15551234567",
      email: "user@example.com",
      runId: "run-1",
      round: 1,
    });
    await store.markActivationClosed({
      provider: "sms-pool",
      activationId: "order-1",
      status: "archived",
    });

    const rows = await db.db.select().from(smsActivationBindings);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({
      activationId: "order-1",
      status: "archived",
      tokenPresent: false,
    }));
    await expect(store.getPendingActivation("sms-pool")).resolves.toBeNull();
  });
});
