import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { eq, sql } from "drizzle-orm";

import type { AutomationConfig, RunLogger } from "./automation.types";
import {
  ActivationBroker,
  type SmsActivationBindingStore,
  type SmsBindingDraft,
  type SmsBindingSuccess,
} from "./sms/activation-broker";
import { createHeroSmsProvider } from "./sms/hero-sms";
import { createSmsPoolProvider } from "./sms/sms-pool";
import type { SmsActivationBroker } from "./sms/provider";
import { nowIso } from "../common/datetime";
import { DrizzleService } from "../database/drizzle.service";
import { smsActivationBindings } from "../database/schema";

type CachedSmsBroker = {
  broker: SmsActivationBroker;
  setLogger(logger?: RunLogger): void;
};

@Injectable()
export class SmsProviderService {
  private readonly brokerCache = new Map<string, CachedSmsBroker>();

  constructor(private readonly drizzle: DrizzleService) {}

  create(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker | null {
    if (config.sms.provider === "none") {
      return null;
    }
    if (config.sms.provider === "herosms") {
      return this.createHeroSmsBroker(config, logger);
    }
    if (config.sms.provider === "sms-pool") {
      return this.createSmsPoolBroker(config, logger);
    }
    return null;
  }

  private createHeroSmsBroker(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker {
    const apiKey = String(config.sms.heroSmsApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=herosms 时必须配置 HERO_SMS_API_KEY");
    }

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
        maxSuccessfulUsesPerActivation: 3,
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
      maxSuccessfulUsesPerActivation: 3,
    });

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
      logger,
    });
    const broker = new ActivationBroker(
      provider,
      new SqliteSmsActivationBindingStore(this.drizzle),
      "herosms",
    );
    this.brokerCache.set(cacheKey, { broker, setLogger: (nextLogger) => provider.setLogger(nextLogger) });
    return broker;
  }

  private createSmsPoolBroker(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker {
    const apiKey = String(config.sms.smsPoolApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=sms-pool 时必须配置 SMS_POOL_API_KEY");
    }

    const cacheKey = buildSmsPoolBrokerCacheKey(config);
    const cached = this.brokerCache.get(cacheKey);
    if (cached) {
      cached.setLogger(logger);
      logger?.info("SMSPool 接码 broker 已复用", {
        service: config.sms.smsPoolService,
        country: config.sms.smsPoolCountry,
        pool: config.sms.smsPoolPool || null,
        maxPrice: config.sms.smsPoolMaxPrice,
        pricingOption: config.sms.smsPoolPricingOption,
        maxSuccessfulUsesPerActivation: 3,
      });
      return cached.broker;
    }

    logger?.info("SMSPool 接码 provider 已启用", {
      service: config.sms.smsPoolService,
      country: config.sms.smsPoolCountry,
      pool: config.sms.smsPoolPool || null,
      maxPrice: config.sms.smsPoolMaxPrice,
      pricingOption: config.sms.smsPoolPricingOption,
      pollAttempts: config.sms.smsPoolPollAttempts,
      pollIntervalMs: config.sms.smsPoolPollIntervalMs,
      maxSuccessfulUsesPerActivation: 3,
    });

    const provider = createSmsPoolProvider({
      apiKey,
      baseUrl: config.sms.smsPoolBaseUrl,
      pollAttempts: config.sms.smsPoolPollAttempts,
      pollIntervalMs: config.sms.smsPoolPollIntervalMs,
      defaultRequestOptions: {
        service: config.sms.smsPoolService,
        country: config.sms.smsPoolCountry,
        pool: config.sms.smsPoolPool,
        maxPrice: config.sms.smsPoolMaxPrice,
        pricingOption: config.sms.smsPoolPricingOption,
      },
      defaultWaitForCodeOptions: {
        completeOnCode: false,
        pollAttempts: config.sms.smsPoolPollAttempts,
        pollIntervalMs: config.sms.smsPoolPollIntervalMs,
      },
      logger,
    });
    const broker = new ActivationBroker(
      provider,
      new SqliteSmsActivationBindingStore(this.drizzle),
      "sms-pool",
    );
    this.brokerCache.set(cacheKey, { broker, setLogger: (nextLogger) => provider.setLogger(nextLogger) });
    return broker;
  }
}

export class SqliteSmsActivationBindingStore implements SmsActivationBindingStore {
  constructor(private readonly drizzle: DrizzleService) {}

  async getUsage(binding: {
    provider: string;
    activationId: string;
  }): Promise<{ successfulTokenBindings: number }> {
    const [{ count }] = await this.drizzle.db
      .select({ count: sql<number>`count(*)` })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.tokenPresent} = 1
        and ${smsActivationBindings.status} = 'completed'`);
    return { successfulTokenBindings: Number(count || 0) };
  }

  async getReusableActivation(
    provider: string,
    maxSuccessfulTokenBindings: number,
    ignoredActivationIds: readonly string[] = [],
  ): Promise<{ activationId: string; phoneNumber: string; successfulTokenBindings: number } | null> {
    const ignored = ignoredActivationIds
      .map((item) => String(item || "").trim())
      .filter(Boolean);
    const rows = await this.drizzle.db
      .select({
        activationId: smsActivationBindings.activationId,
        phoneNumber: smsActivationBindings.phoneNumber,
        successfulTokenBindings: sql<number>`count(*)`,
        lastUpdatedAt: sql<string>`max(${smsActivationBindings.updatedAt})`,
      })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${provider}
        and ${smsActivationBindings.tokenPresent} = 1
        and ${smsActivationBindings.status} = 'completed'
        and not exists (
          select 1
          from ${smsActivationBindings} pending
          where pending.provider = ${smsActivationBindings.provider}
            and pending.activation_id = ${smsActivationBindings.activationId}
            and pending.status != 'completed'
        )`)
      .groupBy(smsActivationBindings.activationId, smsActivationBindings.phoneNumber)
      .having(sql`count(*) < ${maxSuccessfulTokenBindings}`)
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
      successfulTokenBindings: Number(candidate.successfulTokenBindings || 0),
    };
  }

  async getPendingActivation(
    provider: string,
    ignoredActivationIds: readonly string[] = [],
  ): Promise<{ activationId: string; phoneNumber: string; round: number } | null> {
    const ignored = ignoredActivationIds
      .map((item) => String(item || "").trim())
      .filter(Boolean);
    const rows = await this.drizzle.db
      .select({
        activationId: smsActivationBindings.activationId,
        phoneNumber: smsActivationBindings.phoneNumber,
        round: smsActivationBindings.round,
        lastUpdatedAt: sql<string>`max(${smsActivationBindings.updatedAt})`,
      })
      .from(smsActivationBindings)
      .where(sql`${smsActivationBindings.provider} = ${provider}
        and ${smsActivationBindings.status} = 'pending'
        and ${smsActivationBindings.tokenPresent} = 0`)
      .groupBy(smsActivationBindings.activationId, smsActivationBindings.phoneNumber, smsActivationBindings.round)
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
    };
  }

  async recordAttempt(binding: SmsBindingDraft): Promise<void> {
    const now = nowIso();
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
          updatedAt: now,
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
        updatedAt: now,
      })
      .where(sql`${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.email} = ${binding.email}
        and ${smsActivationBindings.tokenPresent} = 0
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
    status: "archived" | "cancelled";
  }): Promise<void> {
    const now = nowIso();
    await this.drizzle.db
      .update(smsActivationBindings)
      .set({
        status: binding.status,
        updatedAt: now,
      })
      .where(sql`${smsActivationBindings.provider} = ${binding.provider}
        and ${smsActivationBindings.activationId} = ${binding.activationId}
        and ${smsActivationBindings.status} != 'completed'`)
      .run();
  }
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
    maxPrice: config.sms.smsPoolMaxPrice,
    pricingOption: config.sms.smsPoolPricingOption,
    pollAttempts: config.sms.smsPoolPollAttempts,
    pollIntervalMs: config.sms.smsPoolPollIntervalMs,
  });
}
