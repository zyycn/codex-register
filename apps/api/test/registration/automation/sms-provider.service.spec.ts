import { SmsProviderService, SqliteSmsActivationBindingStore } from "../../../src/registration/automation/sms-provider.service";
import type { AutomationConfig } from "../../../src/registration/automation/automation.types";
import { createInMemoryDb } from "../../../src/platform/persistence/sqlite/sqlite";
import { smsActivationBindings } from "../../../src/platform/persistence/sqlite/schema";

function buildConfig(overrides: Partial<AutomationConfig["sms"]> = {}): AutomationConfig {
  return {
    sms: {
      provider: "none",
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

  it("requires SMSCode API token when SMSCode is enabled", () => {
    const service = createService();

    expect(() => service.create(buildConfig({ provider: "smscode" })))
      .toThrow("SMS_PROVIDER=smscode 时必须配置 SMSCODE_GG_API_KEY");
  });

  it("creates and reuses an activation broker for SMSCode v2 config", () => {
    const service = createService();
    const logger = { info: jest.fn() } as any;
    const config = buildConfig({
      provider: "smscode",
      smsCodeGgApiKey: "sc-token",
      smsCodeGgCatalogProductId: 88,
      smsCodeGgOperatorId: 42,
      smsCodeGgMinPrice: "0.20",
      smsCodeGgMaxPrice: "0.50",
      smsCodeGgPolicy: "best_success",
      smsCodeGgPollAttempts: 3,
      smsCodeGgPollIntervalMs: 10,
    });

    const firstBroker = service.create(config, logger);
    const secondBroker = service.create(config, logger);

    expect(firstBroker).toEqual(expect.objectContaining({
      getActivation: expect.any(Function),
      markAsSucceed: expect.any(Function),
      markAsFailed: expect.any(Function),
    }));
    expect(secondBroker).toBe(firstBroker);
    expect(logger.info).toHaveBeenCalledWith("SMSCode 接码 provider 已启用", expect.objectContaining({
      catalogProductId: 88,
      operatorId: 42,
      minPrice: "0.20",
      maxPrice: "0.50",
      policy: "best_success",
      pollAttempts: 3,
      pollIntervalMs: 10,
    }));
    expect(logger.info).toHaveBeenLastCalledWith("SMSCode 接码 broker 已复用", expect.objectContaining({
      catalogProductId: 88,
      operatorId: 42,
    }));
  });

  it("requires SMSPool API key when SMSPool is enabled", () => {
    const service = createService();

    expect(() => service.create(buildConfig({ provider: "sms-pool" })))
      .toThrow("SMS_PROVIDER=sms-pool 时必须配置 SMS_POOL_API_KEY");
  });

  it("requires SMSBower API key when SMSBower is enabled", () => {
    const service = createService();

    expect(() => service.create(buildConfig({ provider: "smsbower" })))
      .toThrow("SMS_PROVIDER=smsbower 时必须配置 SMSBOWER_API_KEY");
  });

  it("requires GrizzlySMS API key when GrizzlySMS is enabled", () => {
    const service = createService();

    expect(() => service.create(buildConfig({ provider: "grizzlysms" })))
      .toThrow("SMS_PROVIDER=grizzlysms 时必须配置 GRIZZLYSMS_API_KEY");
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
      smsPoolPreferredPhoneNumber: "15551234567",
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
      preferredPhoneNumber: "15551234567",
      maxPrice: 0.1,
      pollAttempts: 3,
      pollIntervalMs: 10,
      maxSuccessfulUsesPerActivation: 3,
    }));
  });

  it("does not reuse SMSPool brokers across different preferred phone numbers", () => {
    const service = createService();
    const firstBroker = service.create(buildConfig({
      provider: "sms-pool",
      smsPoolApiKey: "key-1",
      smsPoolPreferredPhoneNumber: "15551234567",
    }));
    const secondBroker = service.create(buildConfig({
      provider: "sms-pool",
      smsPoolApiKey: "key-1",
      smsPoolPreferredPhoneNumber: "15557654321",
    }));

    expect(secondBroker).not.toBe(firstBroker);
  });

  it("creates an activation broker for SMSBower config", async () => {
    const service = createService();
    const logger = {
      info: jest.fn(),
    } as any;

    const broker = service.create(buildConfig({
      provider: "smsbower",
      smsBowerApiKey: "key-1",
      smsBowerService: "dr",
      smsBowerCountry: 1,
      smsBowerMinPrice: 0.02,
      smsBowerMaxPrice: 0.1,
      smsBowerPollAttempts: 3,
      smsBowerPollIntervalMs: 10,
    }), logger);

    expect(broker).toEqual(expect.objectContaining({
      getActivation: expect.any(Function),
      markAsSucceed: expect.any(Function),
      markAsFailed: expect.any(Function),
    }));
    expect(logger.info).toHaveBeenCalledWith("SMSBower 接码 provider 已启用", expect.objectContaining({
      service: "dr",
      country: 1,
      minPrice: 0.02,
      maxPrice: 0.1,
      pollAttempts: 3,
      pollIntervalMs: 10,
      maxSuccessfulUsesPerActivation: 3,
    }));
  });

  it("creates an activation broker for GrizzlySMS config", async () => {
    const service = createService();
    const logger = {
      info: jest.fn(),
    } as any;

    const broker = service.create(buildConfig({
      provider: "grizzlysms",
      grizzlySmsApiKey: "key-1",
      grizzlySmsService: "dr",
      grizzlySmsCountry: 1,
      grizzlySmsMinPrice: 0.02,
      grizzlySmsMaxPrice: 0.1,
      grizzlySmsPollAttempts: 3,
      grizzlySmsPollIntervalMs: 10,
    }), logger);

    expect(broker).toEqual(expect.objectContaining({
      getActivation: expect.any(Function),
      markAsSucceed: expect.any(Function),
      markAsFailed: expect.any(Function),
    }));
    expect(logger.info).toHaveBeenCalledWith("GrizzlySMS 接码 provider 已启用", expect.objectContaining({
      service: "dr",
      country: 1,
      minPrice: 0.02,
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

  it("marks an activation closed locally without making it cooldown-restorable", async () => {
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
    await expect(store.getCooldownReadyActivation("sms-pool")).resolves.toBeNull();
  });

  it("persists node proxy per activation and restores it for later phone reuse", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsActivationBindingStore(db as any);

    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-node",
      phoneNumber: "15551234567",
      email: "first@example.com",
      runId: "run-node-1",
      round: 1,
    });
    await store.setActivationNodeProxy({
      provider: "sms-pool",
      activationId: "order-node",
      phoneNumber: "15551234567",
      nodeProxy: "HK 01",
    });
    await store.markActivationCooldown({
      provider: "sms-pool",
      activationId: "order-node",
      cooldownUntil: new Date(Date.now() - 1000),
    });

    await expect(store.getActivationNodeProxy({
      provider: "sms-pool",
      activationId: "order-node",
    })).resolves.toBe("HK 01");
    await expect(store.getCooldownReadyActivation("sms-pool")).resolves.toEqual({
      activationId: "order-node",
      phoneNumber: "15551234567",
      round: 1,
      nodeProxy: "HK 01",
    });
  });

  it("does not carry an old run node proxy when the same run switches to a new activation", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsActivationBindingStore(db as any);

    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-old",
      phoneNumber: "15550000001",
      email: "user@example.com",
      runId: "run-switch",
      round: 2,
    });
    await store.setActivationNodeProxy({
      provider: "sms-pool",
      activationId: "order-old",
      phoneNumber: "15550000001",
      nodeProxy: "DE 01",
    });

    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-new",
      phoneNumber: "15550000002",
      email: "user@example.com",
      runId: "run-switch",
      round: 1,
    });

    const rows = await db.db
      .select()
      .from(smsActivationBindings)
      .orderBy(smsActivationBindings.createdAt);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({
      activationId: "order-new",
      phoneNumber: "15550000002",
      nodeProxy: null,
      round: 1,
    }));
    await expect(store.getActivationNodeProxy({
      provider: "sms-pool",
      activationId: "order-new",
    })).resolves.toBeNull();
  });

  it("treats blocked activations as fully used so active provider orders are skipped", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsActivationBindingStore(db as any);

    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-blocked",
      phoneNumber: "15551234567",
      email: "user@example.com",
      runId: "run-1",
      round: 1,
    });
    await store.markActivationClosed({
      provider: "sms-pool",
      activationId: "order-blocked",
      status: "blocked",
    });

    await expect(store.getUsage({
      provider: "sms-pool",
      activationId: "order-blocked",
    })).resolves.toEqual({ successfulTokenBindings: 3 });
  });

  it("lists exhausted activation ids from closed orders and three completed token bindings", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsActivationBindingStore(db as any);

    for (let index = 1; index <= 3; index += 1) {
      await store.recordAttempt({
        provider: "sms-pool",
        activationId: "order-three-uses",
        phoneNumber: "15551234567",
        email: `user-${index}@example.com`,
        runId: `run-completed-${index}`,
        round: index,
      });
      await store.confirmSuccess({
        provider: "sms-pool",
        activationId: "order-three-uses",
        phoneNumber: "15551234567",
        email: `user-${index}@example.com`,
        runId: `run-completed-${index}`,
        accountId: `account-${index}`,
        tokenPresent: true,
        round: index,
      });
    }
    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-one-use",
      phoneNumber: "15557654321",
      email: "single@example.com",
      runId: "run-single",
      round: 1,
    });
    await store.confirmSuccess({
      provider: "sms-pool",
      activationId: "order-one-use",
      phoneNumber: "15557654321",
      email: "single@example.com",
      runId: "run-single",
      accountId: "account-single",
      tokenPresent: true,
      round: 1,
    });
    await store.rememberClosedActivation({
      provider: "sms-pool",
      activationId: "order-archived",
      phoneNumber: "15559876543",
      status: "archived",
    });
    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-cooldown",
      phoneNumber: "15550001111",
      email: "cooldown@example.com",
      runId: "run-cooldown",
      round: 1,
    });
    await store.markActivationCooldown({
      provider: "sms-pool",
      activationId: "order-cooldown",
      cooldownUntil: new Date(Date.now() - 1000),
    });

    expect(new Set(store.listExhaustedActivationIdsSync("sms-pool"))).toEqual(new Set([
      "order-three-uses",
      "order-archived",
    ]));
  });

  it.each(["cancelled", "archived"] as const)(
    "treats %s activations as fully used so provider active orders are not restored",
    async (status) => {
      const db = createInMemoryDb();
      const store = new SqliteSmsActivationBindingStore(db as any);

      await store.rememberClosedActivation({
        provider: "sms-pool",
        activationId: `order-${status}`,
        phoneNumber: "15551234567",
        status,
      });

      await expect(store.getUsage({
        provider: "sms-pool",
        activationId: `order-${status}`,
      })).resolves.toEqual({ successfulTokenBindings: 3 });
    },
  );

  it("persists a closed activation tombstone even when no run attempt was recorded", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsActivationBindingStore(db as any);

    await store.rememberClosedActivation({
      provider: "sms-pool",
      activationId: "order-cancelled-before-attempt",
      phoneNumber: "15551234567",
      status: "cancelled",
    });

    const rows = await db.db.select().from(smsActivationBindings);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({
      provider: "sms-pool",
      activationId: "order-cancelled-before-attempt",
      phoneNumber: "15551234567",
      email: "sms-pool:order-cancelled-before-attempt@sms.local",
      runId: "sms-activation:sms-pool:order-cancelled-before-attempt",
      status: "cancelled",
      tokenPresent: false,
    }));
  });

  it("returns only cooldown-ready activations for broker startup restoration", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsActivationBindingStore(db as any);
    const readyUntil = new Date(Date.now() - 1000);

    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-cooldown",
      phoneNumber: "15551234567",
      email: "first@example.com",
      runId: "run-1",
      round: 1,
    });
    await store.markActivationCooldown({
      provider: "sms-pool",
      activationId: "order-cooldown",
      cooldownUntil: readyUntil,
    });
    await store.recordAttempt({
      provider: "sms-pool",
      activationId: "order-pending",
      phoneNumber: "15557654321",
      email: "second@example.com",
      runId: "run-2",
      round: 1,
    });
    await store.confirmSuccess({
      provider: "sms-pool",
      activationId: "order-completed",
      phoneNumber: "15559876543",
      email: "third@example.com",
      runId: "run-2",
      accountId: "account-2",
      tokenPresent: true,
      round: 1,
    });

    await expect(store.getCooldownReadyActivation("sms-pool")).resolves.toEqual({
      activationId: "order-cooldown",
      phoneNumber: "15551234567",
      round: 1,
      nodeProxy: null,
    });
  });
});
