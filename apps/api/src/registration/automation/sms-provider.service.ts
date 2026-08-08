import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { eq, sql } from "drizzle-orm";

import type { AutomationConfig, RunLogger } from "./automation.types";
import {
  ActivationBroker,
  SMS_ACTIVATION_BLOCKED_STATUS,
  type SmsActivationBindingStore,
  type SmsBindingDraft,
  type SmsBindingSuccess,
} from "./sms/activation-broker";
import { createHeroSmsProvider } from "./sms/hero-sms";
import { createSmsCodeGgProvider } from "./sms/smscode";
import { SqliteSmsCodeProductStrategyStore } from "./sms/smscode-product-strategy.store";
import { createSmsBowerProvider } from "./sms/smsbower";
import { createSmsPoolProvider } from "./sms/sms-pool";
import type { ActivationLease, SmsActivationBroker } from "./sms/provider";
import { normalizeSmsMaxSuccessfulTokenBindings } from "../../platform/config/automation-config";
import { nowIso } from "../../platform/time/datetime";
import { DrizzleService } from "../../platform/persistence/sqlite/drizzle.service";
import { smsActivationBindings } from "../../platform/persistence/sqlite/schema";

type CachedSmsBroker = {
  broker: SmsActivationBroker;
  setLogger(logger?: RunLogger): void;
};

export type ReservedSmsActivation = {
  reservationId: string;
  provider: string;
  activationId: string;
  phoneNumber: string;
  isNewActivation: boolean;
  requestedAnotherSms: boolean;
  round: number;
  createdAt: string;
};

export type ConsumedSmsActivationReservation = {
  reservation: ReservedSmsActivation;
  broker: SmsActivationBroker;
  lease: ActivationLease;
};

type StoredSmsActivationReservation = ConsumedSmsActivationReservation & {
  setLogger?: (logger?: RunLogger) => void;
};

@Injectable()
export class SmsProviderService {
  private readonly brokerCache = new Map<string, CachedSmsBroker>();
  private readonly activationReservations = new Map<string, StoredSmsActivationReservation>();

  constructor(private readonly drizzle: DrizzleService) {}

  create(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker | null {
    if (config.sms.provider === "none") {
      return null;
    }
    if (config.sms.provider === "smscode") {
      return this.createSmsCodeGgBroker(config, logger);
    }
    if (config.sms.provider === "herosms") {
      return this.createHeroSmsBroker(config, logger);
    }
    if (config.sms.provider === "sms-pool") {
      return this.createSmsPoolBroker(config, logger);
    }
    if (config.sms.provider === "smsbower") {
      return this.createSmsBowerBroker(config, logger);
    }
    if (config.sms.provider === "grizzlysms") {
      return this.createGrizzlySmsBroker(config, logger);
    }
    return null;
  }

  async reserveActivation(config: AutomationConfig, logger?: RunLogger): Promise<ReservedSmsActivation> {
    const broker = this.create(config, logger);
    if (!broker) {
      throw new Error("SMS provider 未启用，无法抢号");
    }

    const lease = await broker.getActivation();
    const identity = broker.getCurrentActivationIdentity?.();
    const reservation: ReservedSmsActivation = {
      reservationId: randomUUID(),
      provider: String(identity?.provider || config.sms.provider || "sms").trim() || "sms",
      activationId: String(identity?.activationId || lease.activationId || "").trim(),
      phoneNumber: String(identity?.phoneNumber || lease.phoneNumber || "").trim(),
      isNewActivation: Boolean(lease.isNewActivation),
      requestedAnotherSms: Boolean(lease.requestedAnotherSms),
      round: Math.max(1, Math.round(Number(lease.round || 1))),
      createdAt: nowIso(),
    };
    if (!reservation.activationId || !reservation.phoneNumber) {
      await broker.discardAndCancelCurrentActivation("sms-reservation-invalid").catch(() => undefined);
      throw new Error("SMS provider 已抢到号码但返回缺少 activationId 或手机号");
    }

    const cached = this.getCachedBroker(config);
    this.activationReservations.set(reservation.reservationId, {
      reservation,
      broker,
      lease,
      setLogger: cached?.setLogger,
    });
    return reservation;
  }

  consumeActivationReservation(
    reservationId: string,
    config?: AutomationConfig,
    logger?: RunLogger,
  ): ConsumedSmsActivationReservation | null {
    const normalizedReservationId = String(reservationId || "").trim();
    if (!normalizedReservationId) {
      return null;
    }
    const stored = this.activationReservations.get(normalizedReservationId);
    if (!stored) {
      return null;
    }
    this.activationReservations.delete(normalizedReservationId);
    stored.setLogger?.(logger);
    if (!stored.setLogger && config) {
      this.getCachedBroker(config)?.setLogger(logger);
    }
    return {
      reservation: stored.reservation,
      broker: stored.broker,
      lease: stored.lease,
    };
  }

  async cancelActivationReservation(reservationId: string, reason = "sms-reservation-cancelled"): Promise<boolean> {
    const consumed = this.consumeActivationReservation(reservationId);
    if (!consumed) {
      return false;
    }
    await consumed.broker.discardAndCancelCurrentActivation(reason);
    return true;
  }

  private getCachedBroker(config: AutomationConfig): CachedSmsBroker | undefined {
    const provider = String(config.sms.provider || "none").trim().toLowerCase();
    if (provider === "smscode") {
      return this.brokerCache.get(buildSmsCodeGgBrokerCacheKey(config));
    }
    if (provider === "herosms") {
      return this.brokerCache.get(buildHeroSmsBrokerCacheKey(config));
    }
    if (provider === "sms-pool") {
      return this.brokerCache.get(buildSmsPoolBrokerCacheKey(config));
    }
    if (provider === "smsbower") {
      return this.brokerCache.get(buildSmsBowerBrokerCacheKey(config));
    }
    if (provider === "grizzlysms") {
      return this.brokerCache.get(buildGrizzlySmsBrokerCacheKey(config));
    }
    return undefined;
  }

  private createSmsCodeGgBroker(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker {
    const apiKey = String(config.sms.smsCodeGgApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=smscode 时必须配置 SMSCODE_GG_API_KEY");
    }
    const maxSuccessfulUses = normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings);
    const cacheKey = buildSmsCodeGgBrokerCacheKey(config);
    const cached = this.brokerCache.get(cacheKey);
    if (cached) {
      cached.setLogger(logger);
      logger?.info("SMSCode 接码 broker 已复用", {
        countryId: config.sms.smsCodeGgCountryId || null,
        platformId: config.sms.smsCodeGgPlatformId || null,
        productId: config.sms.smsCodeGgProductId || null,
        catalogProductId: config.sms.smsCodeGgCatalogProductId || null,
        operatorId: config.sms.smsCodeGgOperatorId || null,
        maxSuccessfulUsesPerActivation: maxSuccessfulUses,
      });
      return cached.broker;
    }

    logger?.info("SMSCode 接码 provider 已启用", {
      countryId: config.sms.smsCodeGgCountryId || null,
      platformId: config.sms.smsCodeGgPlatformId || null,
      productId: config.sms.smsCodeGgProductId || null,
      catalogProductId: config.sms.smsCodeGgCatalogProductId || null,
      operatorId: config.sms.smsCodeGgOperatorId || null,
      minPrice: config.sms.smsCodeGgMinPrice || null,
      maxPrice: config.sms.smsCodeGgMaxPrice || null,
      policy: config.sms.smsCodeGgPolicy,
      pollAttempts: config.sms.smsCodeGgPollAttempts,
      pollIntervalMs: config.sms.smsCodeGgPollIntervalMs,
      maxSuccessfulUsesPerActivation: maxSuccessfulUses,
    });

    const bindingStore = new SqliteSmsActivationBindingStore(this.drizzle, maxSuccessfulUses);
    const ignoredActivationIds = new Set(bindingStore.listExhaustedActivationIdsSync("smscode"));
    if (ignoredActivationIds.size > 0) {
      logger?.info("SMSCode 已加载本地耗尽号码忽略集", {
        ignoredActivationCount: ignoredActivationIds.size,
      });
    }
    const provider = createSmsCodeGgProvider({
      apiKey,
      baseUrl: config.sms.smsCodeGgBaseUrl,
      pollAttempts: config.sms.smsCodeGgPollAttempts,
      pollIntervalMs: config.sms.smsCodeGgPollIntervalMs,
      defaultRequestOptions: {
        countryId: config.sms.smsCodeGgCountryId,
        platformId: config.sms.smsCodeGgPlatformId,
        productId: config.sms.smsCodeGgProductId,
        catalogProductId: config.sms.smsCodeGgCatalogProductId,
        operatorId: config.sms.smsCodeGgOperatorId,
        minPrice: config.sms.smsCodeGgMinPrice,
        maxPrice: config.sms.smsCodeGgMaxPrice,
        preferProvider: config.sms.smsCodeGgPreferProvider,
        policy: config.sms.smsCodeGgPolicy,
      },
      ignoredActivationIds,
      productStrategyStore: new SqliteSmsCodeProductStrategyStore(this.drizzle),
      logger,
    });
    const broker = new ActivationBroker(
      provider,
      bindingStore,
      "smscode",
      { maxSuccessfulUsesPerActivation: maxSuccessfulUses },
    );
    this.brokerCache.set(cacheKey, { broker, setLogger: (nextLogger) => provider.setLogger(nextLogger) });
    return broker;
  }

  private createHeroSmsBroker(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker {
    const apiKey = String(config.sms.heroSmsApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=herosms 时必须配置 HERO_SMS_API_KEY");
    }
    const maxSuccessfulUses = normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings);

    const cacheKey = buildHeroSmsBrokerCacheKey(config);
    const cached = this.brokerCache.get(cacheKey);
    if (cached) {
      cached.setLogger(logger);
      logger?.info("HeroSMS 接码 broker 已复用", {
        service: config.sms.heroSmsService,
        country: config.sms.heroSmsCountry,
        operator: config.sms.heroSmsOperator || null,
        minPrice: config.sms.heroSmsMinPrice,
        maxPrice: config.sms.heroSmsMaxPrice,
        maxSuccessfulUsesPerActivation: maxSuccessfulUses,
      });
      return cached.broker;
    }

    logger?.info("HeroSMS 接码 provider 已启用", {
      service: config.sms.heroSmsService,
      country: config.sms.heroSmsCountry,
      operator: config.sms.heroSmsOperator || null,
      minPrice: config.sms.heroSmsMinPrice,
      maxPrice: config.sms.heroSmsMaxPrice,
      pollAttempts: config.sms.heroSmsPollAttempts,
      pollIntervalMs: config.sms.heroSmsPollIntervalMs,
      maxSuccessfulUsesPerActivation: maxSuccessfulUses,
    });

    const bindingStore = new SqliteSmsActivationBindingStore(this.drizzle, maxSuccessfulUses);
    const ignoredActivationIds = new Set(bindingStore.listExhaustedActivationIdsSync("herosms"));
    if (ignoredActivationIds.size > 0) {
      logger?.info("HeroSMS 已加载本地耗尽号码忽略集", {
        ignoredActivationCount: ignoredActivationIds.size,
      });
    }
    const provider = createHeroSmsProvider({
      apiKey,
      baseUrl: config.sms.heroSmsBaseUrl,
      pollAttempts: config.sms.heroSmsPollAttempts,
      pollIntervalMs: config.sms.heroSmsPollIntervalMs,
      defaultRequestOptions: {
        service: config.sms.heroSmsService,
        country: config.sms.heroSmsCountry,
        operator: config.sms.heroSmsOperator,
        minPrice: config.sms.heroSmsMinPrice,
        maxPrice: config.sms.heroSmsMaxPrice,
      },
      defaultWaitForCodeOptions: {
        markReady: false,
        completeOnCode: false,
        pollAttempts: config.sms.heroSmsPollAttempts,
        pollIntervalMs: config.sms.heroSmsPollIntervalMs,
      },
      ignoredActivationIds,
      logger,
    });
    const broker = new ActivationBroker(
      provider,
      bindingStore,
      "herosms",
      { maxSuccessfulUsesPerActivation: maxSuccessfulUses },
    );
    this.brokerCache.set(cacheKey, { broker, setLogger: (nextLogger) => provider.setLogger(nextLogger) });
    return broker;
  }

  private createSmsPoolBroker(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker {
    const apiKey = String(config.sms.smsPoolApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=sms-pool 时必须配置 SMS_POOL_API_KEY");
    }
    const maxSuccessfulUses = normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings);

    const cacheKey = buildSmsPoolBrokerCacheKey(config);
    const cached = this.brokerCache.get(cacheKey);
    if (cached) {
      cached.setLogger(logger);
      logger?.info("SMSPool 接码 broker 已复用", {
        service: config.sms.smsPoolService,
        country: config.sms.smsPoolCountry,
        pool: config.sms.smsPoolPool || null,
        preferredPhoneNumber: config.sms.smsPoolPreferredPhoneNumber || null,
        maxPrice: config.sms.smsPoolMaxPrice,
        pricingOption: config.sms.smsPoolPricingOption,
        maxSuccessfulUsesPerActivation: maxSuccessfulUses,
      });
      return cached.broker;
    }

    logger?.info("SMSPool 接码 provider 已启用", {
      service: config.sms.smsPoolService,
      country: config.sms.smsPoolCountry,
      pool: config.sms.smsPoolPool || null,
      preferredPhoneNumber: config.sms.smsPoolPreferredPhoneNumber || null,
      maxPrice: config.sms.smsPoolMaxPrice,
      pricingOption: config.sms.smsPoolPricingOption,
      pollAttempts: config.sms.smsPoolPollAttempts,
      pollIntervalMs: config.sms.smsPoolPollIntervalMs,
      maxSuccessfulUsesPerActivation: maxSuccessfulUses,
    });

    const bindingStore = new SqliteSmsActivationBindingStore(this.drizzle, maxSuccessfulUses);
    const ignoredActivationIds = new Set(bindingStore.listExhaustedActivationIdsSync("sms-pool"));
    if (ignoredActivationIds.size > 0) {
      logger?.info("SMSPool 已加载本地耗尽号码忽略集", {
        ignoredActivationCount: ignoredActivationIds.size,
      });
    }
    const provider = createSmsPoolProvider({
      apiKey,
      baseUrl: config.sms.smsPoolBaseUrl,
      pollAttempts: config.sms.smsPoolPollAttempts,
      pollIntervalMs: config.sms.smsPoolPollIntervalMs,
      defaultRequestOptions: {
        service: config.sms.smsPoolService,
        country: config.sms.smsPoolCountry,
        pool: config.sms.smsPoolPool,
        preferredPhoneNumber: config.sms.smsPoolPreferredPhoneNumber,
        maxPrice: config.sms.smsPoolMaxPrice,
        pricingOption: config.sms.smsPoolPricingOption,
      },
      defaultWaitForCodeOptions: {
        completeOnCode: false,
        pollAttempts: config.sms.smsPoolPollAttempts,
        pollIntervalMs: config.sms.smsPoolPollIntervalMs,
      },
      ignoredActivationIds,
      logger,
    });
    const broker = new ActivationBroker(
      provider,
      bindingStore,
      "sms-pool",
      { maxSuccessfulUsesPerActivation: maxSuccessfulUses },
    );
    this.brokerCache.set(cacheKey, { broker, setLogger: (nextLogger) => provider.setLogger(nextLogger) });
    return broker;
  }

  private createSmsBowerBroker(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker {
    const apiKey = String(config.sms.smsBowerApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=smsbower 时必须配置 SMSBOWER_API_KEY");
    }
    const maxSuccessfulUses = normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings);

    const cacheKey = buildSmsBowerBrokerCacheKey(config);
    const cached = this.brokerCache.get(cacheKey);
    if (cached) {
      cached.setLogger(logger);
      logger?.info("SMSBower 接码 broker 已复用", {
        service: config.sms.smsBowerService,
        country: config.sms.smsBowerCountry,
        preferredPhoneNumber: config.sms.smsBowerPreferredPhoneNumber || null,
        minPrice: config.sms.smsBowerMinPrice,
        maxPrice: config.sms.smsBowerMaxPrice,
        maxSuccessfulUsesPerActivation: maxSuccessfulUses,
      });
      return cached.broker;
    }

    logger?.info("SMSBower 接码 provider 已启用", {
      service: config.sms.smsBowerService,
      country: config.sms.smsBowerCountry,
      preferredPhoneNumber: config.sms.smsBowerPreferredPhoneNumber || null,
      minPrice: config.sms.smsBowerMinPrice,
      maxPrice: config.sms.smsBowerMaxPrice,
      pollAttempts: config.sms.smsBowerPollAttempts,
      pollIntervalMs: config.sms.smsBowerPollIntervalMs,
      maxSuccessfulUsesPerActivation: maxSuccessfulUses,
    });

    const bindingStore = new SqliteSmsActivationBindingStore(this.drizzle, maxSuccessfulUses);
    const ignoredActivationIds = new Set(bindingStore.listExhaustedActivationIdsSync("smsbower"));
    if (ignoredActivationIds.size > 0) {
      logger?.info("SMSBower 已加载本地耗尽号码忽略集", {
        ignoredActivationCount: ignoredActivationIds.size,
      });
    }
    const provider = createSmsBowerProvider({
      apiKey,
      baseUrl: config.sms.smsBowerBaseUrl,
      pollAttempts: config.sms.smsBowerPollAttempts,
      pollIntervalMs: config.sms.smsBowerPollIntervalMs,
      defaultRequestOptions: {
        service: config.sms.smsBowerService,
        country: config.sms.smsBowerCountry,
        minPrice: config.sms.smsBowerMinPrice,
        maxPrice: config.sms.smsBowerMaxPrice,
      },
      defaultWaitForCodeOptions: {
        completeOnCode: false,
        pollAttempts: config.sms.smsBowerPollAttempts,
        pollIntervalMs: config.sms.smsBowerPollIntervalMs,
      },
      ignoredActivationIds,
      logger,
    });
    const broker = new ActivationBroker(
      provider,
      bindingStore,
      "smsbower",
      {
        maxSuccessfulUsesPerActivation: maxSuccessfulUses,
        preferredPhoneNumber: config.sms.smsBowerPreferredPhoneNumber,
      },
    );
    this.brokerCache.set(cacheKey, { broker, setLogger: (nextLogger) => provider.setLogger(nextLogger) });
    return broker;
  }

  private createGrizzlySmsBroker(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker {
    const apiKey = String(config.sms.grizzlySmsApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=grizzlysms 时必须配置 GRIZZLYSMS_API_KEY");
    }
    const maxSuccessfulUses = normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings);

    const cacheKey = buildGrizzlySmsBrokerCacheKey(config);
    const cached = this.brokerCache.get(cacheKey);
    if (cached) {
      cached.setLogger(logger);
      logger?.info("GrizzlySMS 接码 broker 已复用", {
        service: config.sms.grizzlySmsService,
        country: config.sms.grizzlySmsCountry,
        preferredPhoneNumber: config.sms.grizzlySmsPreferredPhoneNumber || null,
        minPrice: config.sms.grizzlySmsMinPrice,
        maxPrice: config.sms.grizzlySmsMaxPrice,
        maxSuccessfulUsesPerActivation: maxSuccessfulUses,
      });
      return cached.broker;
    }

    logger?.info("GrizzlySMS 接码 provider 已启用", {
      service: config.sms.grizzlySmsService,
      country: config.sms.grizzlySmsCountry,
      preferredPhoneNumber: config.sms.grizzlySmsPreferredPhoneNumber || null,
      minPrice: config.sms.grizzlySmsMinPrice,
      maxPrice: config.sms.grizzlySmsMaxPrice,
      pollAttempts: config.sms.grizzlySmsPollAttempts,
      pollIntervalMs: config.sms.grizzlySmsPollIntervalMs,
      maxSuccessfulUsesPerActivation: maxSuccessfulUses,
    });

    const bindingStore = new SqliteSmsActivationBindingStore(this.drizzle, maxSuccessfulUses);
    const ignoredActivationIds = new Set(bindingStore.listExhaustedActivationIdsSync("grizzlysms"));
    if (ignoredActivationIds.size > 0) {
      logger?.info("GrizzlySMS 已加载本地耗尽号码忽略集", {
        ignoredActivationCount: ignoredActivationIds.size,
      });
    }
    const provider = createSmsBowerProvider({
      apiKey,
      label: "GrizzlySMS",
      baseUrl: config.sms.grizzlySmsBaseUrl,
      pollAttempts: config.sms.grizzlySmsPollAttempts,
      pollIntervalMs: config.sms.grizzlySmsPollIntervalMs,
      defaultRequestOptions: {
        service: config.sms.grizzlySmsService,
        country: config.sms.grizzlySmsCountry,
        minPrice: config.sms.grizzlySmsMinPrice,
        maxPrice: config.sms.grizzlySmsMaxPrice,
      },
      defaultWaitForCodeOptions: {
        completeOnCode: false,
        pollAttempts: config.sms.grizzlySmsPollAttempts,
        pollIntervalMs: config.sms.grizzlySmsPollIntervalMs,
      },
      ignoredActivationIds,
      logger,
    });
    const broker = new ActivationBroker(
      provider,
      bindingStore,
      "grizzlysms",
      {
        maxSuccessfulUsesPerActivation: maxSuccessfulUses,
        preferredPhoneNumber: config.sms.grizzlySmsPreferredPhoneNumber,
      },
    );
    this.brokerCache.set(cacheKey, { broker, setLogger: (nextLogger) => provider.setLogger(nextLogger) });
    return broker;
  }
}

export class SqliteSmsActivationBindingStore implements SmsActivationBindingStore {
  constructor(
    private readonly drizzle: DrizzleService,
    private readonly maxSuccessfulTokenBindings = 3,
  ) {}

  async getUsage(binding: {
    provider: string;
    activationId: string;
  }): Promise<{ successfulTokenBindings: number }> {
    const [{ closedCount }] = await this.drizzle.db
      .select({ closedCount: sql<number>`count(*)` })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.status} in (${SMS_ACTIVATION_BLOCKED_STATUS}, 'cancelled', 'archived')`);
    if (Number(closedCount || 0) > 0) {
      return { successfulTokenBindings: this.maxSuccessfulTokenBindings };
    }

    const [{ count }] = await this.drizzle.db
      .select({ count: sql<number>`count(*)` })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.tokenPresent} = 1
        and ${smsActivationBindings.status} = 'completed'`);
    return { successfulTokenBindings: Number(count || 0) };
  }

  async listExhaustedActivationIds(provider: string): Promise<string[]> {
    return this.listExhaustedActivationIdsSync(provider);
  }

  listExhaustedActivationIdsSync(provider: string): string[] {
    const rows = this.drizzle.db
      .select({
        activationId: smsActivationBindings.activationId,
        closedCount: sql<number>`
          sum(case when ${smsActivationBindings.status} in (${SMS_ACTIVATION_BLOCKED_STATUS}, 'cancelled', 'archived') then 1 else 0 end)
        `,
        successfulTokenBindings: sql<number>`
          sum(case when ${smsActivationBindings.status} = 'completed' and ${smsActivationBindings.tokenPresent} = 1 then 1 else 0 end)
        `,
      })
      .from(smsActivationBindings)
      .where(eq(smsActivationBindings.provider, provider))
      .groupBy(smsActivationBindings.activationId)
      .having(sql`
        sum(case when ${smsActivationBindings.status} in (${SMS_ACTIVATION_BLOCKED_STATUS}, 'cancelled', 'archived') then 1 else 0 end) > 0
        or sum(case when ${smsActivationBindings.status} = 'completed' and ${smsActivationBindings.tokenPresent} = 1 then 1 else 0 end) >= ${this.maxSuccessfulTokenBindings}
      `)
      .all() as Array<{
      activationId: string;
      closedCount: number;
      successfulTokenBindings: number;
    }>;
    return rows.map(row => String(row.activationId || "").trim()).filter(Boolean);
  }

  async getPreferredReusableActivation(
    provider: string,
    preferredPhoneNumber: string,
    ignoredActivationIds: readonly string[] = [],
    maxSuccessfulTokenBindings = this.maxSuccessfulTokenBindings,
  ): Promise<{ activationId: string; phoneNumber: string; round: number; nodeProxy?: string | null } | null> {
    const normalizedPhoneNumber = normalizePhoneNumberDigits(preferredPhoneNumber);
    if (!normalizedPhoneNumber) {
      return null;
    }
    const ignored = ignoredActivationIds
      .map((item) => String(item || "").trim())
      .filter(Boolean);
    const rows = await this.drizzle.db
      .select({
        activationId: smsActivationBindings.activationId,
        phoneNumber: smsActivationBindings.phoneNumber,
        round: sql<number>`max(${smsActivationBindings.round})`,
        nodeProxy: smsActivationBindings.nodeProxy,
        closedCount: sql<number>`
          sum(case when ${smsActivationBindings.status} in (${SMS_ACTIVATION_BLOCKED_STATUS}, 'cancelled', 'archived') then 1 else 0 end)
        `,
        successfulTokenBindings: sql<number>`
          sum(case when ${smsActivationBindings.status} = 'completed' and ${smsActivationBindings.tokenPresent} = 1 then 1 else 0 end)
        `,
        lastUpdatedAt: sql<string>`max(${smsActivationBindings.updatedAt})`,
      })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${provider}
        and replace(replace(replace(replace(replace(${smsActivationBindings.phoneNumber}, '+', ''), ' ', ''), '-', ''), '(', ''), ')', '') = ${normalizedPhoneNumber}`)
      .groupBy(
        smsActivationBindings.activationId,
        smsActivationBindings.phoneNumber,
        smsActivationBindings.nodeProxy,
      )
      .having(sql`
        sum(case when ${smsActivationBindings.status} in (${SMS_ACTIVATION_BLOCKED_STATUS}, 'cancelled', 'archived') then 1 else 0 end) = 0
        and sum(case when ${smsActivationBindings.status} = 'completed' and ${smsActivationBindings.tokenPresent} = 1 then 1 else 0 end) < ${maxSuccessfulTokenBindings}
      `)
      .orderBy(sql`max(${smsActivationBindings.updatedAt}) desc`)
      .limit(Math.max(10, ignored.length + 1));

    const ignoredSet = new Set(ignored);
    const candidate = rows.find((row) => !ignoredSet.has(row.activationId));
    if (!candidate?.activationId || !candidate.phoneNumber) {
      return null;
    }
    const successfulTokenBindings = Math.max(0, Math.floor(Number(candidate.successfulTokenBindings || 0)));
    return {
      activationId: candidate.activationId,
      phoneNumber: candidate.phoneNumber,
      round: Math.max(1, Math.floor(Number(candidate.round || successfulTokenBindings + 1))),
      nodeProxy: candidate.nodeProxy || null,
    };
  }

  async getCooldownReadyActivation(
    provider: string,
    ignoredActivationIds: readonly string[] = [],
  ): Promise<{ activationId: string; phoneNumber: string; round: number; nodeProxy?: string | null } | null> {
    const ignored = ignoredActivationIds
      .map((item) => String(item || "").trim())
      .filter(Boolean);
    const rows = await this.drizzle.db
      .select({
        activationId: smsActivationBindings.activationId,
        phoneNumber: smsActivationBindings.phoneNumber,
        round: smsActivationBindings.round,
        nodeProxy: smsActivationBindings.nodeProxy,
        cooldownUntil: smsActivationBindings.cooldownUntil,
        lastUpdatedAt: sql<string>`max(${smsActivationBindings.updatedAt})`,
      })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${provider}
        and ${smsActivationBindings.status} = 'cooldown'
        and ${smsActivationBindings.tokenPresent} = 0
        and ${smsActivationBindings.cooldownUntil} is not null
        and ${smsActivationBindings.cooldownUntil} <= ${nowIso()}`)
      .groupBy(
        smsActivationBindings.activationId,
        smsActivationBindings.phoneNumber,
        smsActivationBindings.round,
        smsActivationBindings.nodeProxy,
        smsActivationBindings.cooldownUntil,
      )
      .orderBy(sql`max(${smsActivationBindings.updatedAt}) desc`)
      .limit(Math.max(10, ignored.length + 1));

    const ignoredSet = new Set(ignored);
    const candidate = rows.find((row) => !ignoredSet.has(row.activationId));
    if (!candidate?.activationId || !candidate.phoneNumber) {
      return null;
    }

    return {
      activationId: candidate.activationId,
      phoneNumber: candidate.phoneNumber,
      round: Math.max(1, Math.floor(Number(candidate.round || 1))),
      nodeProxy: candidate.nodeProxy || null,
    };
  }

  async getActivationNodeProxy(binding: {
    provider: string;
    activationId: string;
  }): Promise<string | null> {
    const [row] = await this.drizzle.db
      .select({
        nodeProxy: smsActivationBindings.nodeProxy,
      })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.nodeProxy} is not null
        and ${smsActivationBindings.nodeProxy} != ''`)
      .orderBy(sql`${smsActivationBindings.updatedAt} desc`)
      .limit(1);
    return row?.nodeProxy ? String(row.nodeProxy) : null;
  }

  async setActivationNodeProxy(binding: {
    provider: string;
    activationId: string;
    phoneNumber: string;
    nodeProxy: string;
  }): Promise<void> {
    const nodeProxy = String(binding.nodeProxy || "").trim();
    if (!nodeProxy) {
      return;
    }
    const now = nowIso();
    const update = await this.drizzle.db
      .update(smsActivationBindings)
      .set({
        nodeProxy,
        updatedAt: now,
      })
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}`)
      .run();
    if (update.changes > 0) {
      return;
    }

    const normalizedActivationId = String(binding.activationId || "").trim();
    const normalizedPhoneNumber = String(binding.phoneNumber || "").trim();
    if (!normalizedActivationId || !normalizedPhoneNumber) {
      return;
    }
    await this.drizzle.db
      .insert(smsActivationBindings)
      .values({
        id: randomUUID(),
        provider: binding.provider,
        activationId: normalizedActivationId,
        phoneNumber: normalizedPhoneNumber,
        email: `${binding.provider}:${normalizedActivationId}:node-proxy@sms.local`,
        runId: `sms-activation-node-proxy:${binding.provider}:${normalizedActivationId}`,
        accountId: null,
        tokenPresent: false,
        status: "reserved",
        round: 1,
        cooldownUntil: null,
        nodeProxy,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: smsActivationBindings.runId,
        set: {
          nodeProxy,
          phoneNumber: normalizedPhoneNumber,
          updatedAt: now,
        },
      })
      .run();
  }

  async recordAttempt(binding: SmsBindingDraft): Promise<void> {
    const now = nowIso();
    const nodeProxy = await this.getActivationNodeProxy(binding);
    const insert = await this.drizzle.db
      .insert(smsActivationBindings)
      .values({
        id: randomUUID(),
        provider: binding.provider,
        activationId: binding.activationId,
        phoneNumber: binding.phoneNumber,
        email: binding.email,
        runId: binding.runId,
        accountId: null,
        tokenPresent: false,
        status: "pending",
        round: binding.round,
        cooldownUntil: null,
        nodeProxy,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: smsActivationBindings.runId,
        set: {
          provider: binding.provider,
          activationId: binding.activationId,
          phoneNumber: binding.phoneNumber,
          email: binding.email,
          status: "pending",
          round: binding.round,
          cooldownUntil: null,
          updatedAt: now,
          nodeProxy: sql`case
            when ${smsActivationBindings.activationId} = excluded.activation_id
              then coalesce(${smsActivationBindings.nodeProxy}, excluded.node_proxy)
            else excluded.node_proxy
          end`,
        },
      })
      .onConflictDoNothing({
        target: [
          smsActivationBindings.activationId,
          smsActivationBindings.email,
        ],
      })
      .run();

    if (insert.changes > 0) {
      return;
    }

    await this.drizzle.db
      .update(smsActivationBindings)
      .set({
        provider: binding.provider,
        phoneNumber: binding.phoneNumber,
        runId: binding.runId,
        status: "pending",
        round: binding.round,
        cooldownUntil: null,
        updatedAt: now,
      })
      .where(sql`${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.email} = ${binding.email}
        and ${smsActivationBindings.tokenPresent} = 0
        and ${smsActivationBindings.status} != 'completed'`)
      .run();
  }

  async markActivationCooldown(binding: {
    provider: string;
    activationId: string;
    cooldownUntil: Date;
  }): Promise<void> {
    const now = nowIso();
    await this.drizzle.db
      .update(smsActivationBindings)
      .set({
        status: "cooldown",
        cooldownUntil: binding.cooldownUntil.toISOString(),
        updatedAt: now,
      })
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.status} != 'completed'`)
      .run();
  }

  async confirmSuccess(binding: SmsBindingSuccess): Promise<{ successfulTokenBindings: number; confirmed: boolean }> {
    const now = nowIso();
    const update = await this.drizzle.db
      .update(smsActivationBindings)
      .set({
        accountId: binding.accountId,
        tokenPresent: binding.tokenPresent,
        status: binding.tokenPresent ? "completed" : "missing_token",
        round: binding.round,
        cooldownUntil: null,
        updatedAt: now,
      })
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.runId} = ${binding.runId}
        and ${smsActivationBindings.email} = ${binding.email}`)
      .run();

    const usage = await this.getUsage(binding);
    return {
      ...usage,
      confirmed: update.changes > 0,
    };
  }

  async markActivationClosed(binding: {
    provider: string;
    activationId: string;
    status: "archived" | "cancelled" | typeof SMS_ACTIVATION_BLOCKED_STATUS;
  }): Promise<void> {
    const now = nowIso();
    await this.drizzle.db
      .update(smsActivationBindings)
      .set({
        status: binding.status,
        cooldownUntil: null,
        updatedAt: now,
      })
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.status} != 'completed'`)
      .run();
  }

  async rememberClosedActivation(binding: {
    provider: string;
    activationId: string;
    phoneNumber: string;
    status: "archived" | "cancelled" | typeof SMS_ACTIVATION_BLOCKED_STATUS;
  }): Promise<void> {
    const normalizedActivationId = String(binding.activationId || "").trim();
    const normalizedPhoneNumber = String(binding.phoneNumber || "").trim();
    if (!normalizedActivationId || !normalizedPhoneNumber) {
      return;
    }

    const now = nowIso();
    const tombstoneRunId = `sms-activation:${binding.provider}:${normalizedActivationId}`;
    const tombstoneEmail = `${binding.provider}:${normalizedActivationId}@sms.local`;
    await this.drizzle.db
      .insert(smsActivationBindings)
      .values({
        id: randomUUID(),
        provider: binding.provider,
        activationId: normalizedActivationId,
        phoneNumber: normalizedPhoneNumber,
        email: tombstoneEmail,
        runId: tombstoneRunId,
        accountId: null,
        tokenPresent: false,
        status: binding.status,
        round: 1,
        cooldownUntil: null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: smsActivationBindings.runId,
        set: {
          provider: binding.provider,
          activationId: normalizedActivationId,
          phoneNumber: normalizedPhoneNumber,
          email: tombstoneEmail,
          status: binding.status,
          cooldownUntil: null,
          updatedAt: now,
        },
      })
      .run();
  }
}

function buildSmsCodeGgBrokerCacheKey(config: AutomationConfig): string {
  return JSON.stringify({
    provider: config.sms.provider,
    apiKey: config.sms.smsCodeGgApiKey,
    baseUrl: config.sms.smsCodeGgBaseUrl,
    countryId: config.sms.smsCodeGgCountryId,
    platformId: config.sms.smsCodeGgPlatformId,
    productId: config.sms.smsCodeGgProductId,
    catalogProductId: config.sms.smsCodeGgCatalogProductId,
    operatorId: config.sms.smsCodeGgOperatorId,
    minPrice: config.sms.smsCodeGgMinPrice,
    maxPrice: config.sms.smsCodeGgMaxPrice,
    preferProvider: config.sms.smsCodeGgPreferProvider,
    policy: config.sms.smsCodeGgPolicy,
    pollAttempts: config.sms.smsCodeGgPollAttempts,
    pollIntervalMs: config.sms.smsCodeGgPollIntervalMs,
    maxSuccessfulUsesPerActivation: normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings),
  });
}

function buildHeroSmsBrokerCacheKey(config: AutomationConfig): string {
  return JSON.stringify({
    provider: config.sms.provider,
    apiKey: config.sms.heroSmsApiKey,
    baseUrl: config.sms.heroSmsBaseUrl,
    service: config.sms.heroSmsService,
    country: config.sms.heroSmsCountry,
    operator: config.sms.heroSmsOperator,
    minPrice: config.sms.heroSmsMinPrice,
    maxPrice: config.sms.heroSmsMaxPrice,
    pollAttempts: config.sms.heroSmsPollAttempts,
    pollIntervalMs: config.sms.heroSmsPollIntervalMs,
    maxSuccessfulUsesPerActivation: normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings),
  });
}

function buildSmsPoolBrokerCacheKey(config: AutomationConfig): string {
  return JSON.stringify({
    provider: config.sms.provider,
    apiKey: config.sms.smsPoolApiKey,
    baseUrl: config.sms.smsPoolBaseUrl,
    service: config.sms.smsPoolService,
    country: config.sms.smsPoolCountry,
    pool: config.sms.smsPoolPool,
    preferredPhoneNumber: config.sms.smsPoolPreferredPhoneNumber,
    maxPrice: config.sms.smsPoolMaxPrice,
    pricingOption: config.sms.smsPoolPricingOption,
    pollAttempts: config.sms.smsPoolPollAttempts,
    pollIntervalMs: config.sms.smsPoolPollIntervalMs,
    maxSuccessfulUsesPerActivation: normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings),
  });
}

function buildSmsBowerBrokerCacheKey(config: AutomationConfig): string {
  return JSON.stringify({
    provider: config.sms.provider,
    apiKey: config.sms.smsBowerApiKey,
    baseUrl: config.sms.smsBowerBaseUrl,
    service: config.sms.smsBowerService,
    country: config.sms.smsBowerCountry,
    preferredPhoneNumber: config.sms.smsBowerPreferredPhoneNumber,
    minPrice: config.sms.smsBowerMinPrice,
    maxPrice: config.sms.smsBowerMaxPrice,
    pollAttempts: config.sms.smsBowerPollAttempts,
    pollIntervalMs: config.sms.smsBowerPollIntervalMs,
    maxSuccessfulUsesPerActivation: normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings),
  });
}

function buildGrizzlySmsBrokerCacheKey(config: AutomationConfig): string {
  return JSON.stringify({
    provider: config.sms.provider,
    apiKey: config.sms.grizzlySmsApiKey,
    baseUrl: config.sms.grizzlySmsBaseUrl,
    service: config.sms.grizzlySmsService,
    country: config.sms.grizzlySmsCountry,
    preferredPhoneNumber: config.sms.grizzlySmsPreferredPhoneNumber,
    minPrice: config.sms.grizzlySmsMinPrice,
    maxPrice: config.sms.grizzlySmsMaxPrice,
    pollAttempts: config.sms.grizzlySmsPollAttempts,
    pollIntervalMs: config.sms.grizzlySmsPollIntervalMs,
    maxSuccessfulUsesPerActivation: normalizeSmsMaxSuccessfulTokenBindings(config.sms.smsMaxSuccessfulTokenBindings),
  });
}

function normalizePhoneNumberDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}
