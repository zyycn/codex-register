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
import { createHeroSmsProvider } from "./sms/heroSMS";
import type { SmsActivationBroker } from "./sms/provider";
import { nowIso } from "../common/datetime";
import { DrizzleService } from "../database/drizzle.service";
import { smsActivationBindings } from "../database/schema";

type CachedSmsBroker = {
  broker: SmsActivationBroker;
};

@Injectable()
export class SmsProviderService {
  private readonly brokerCache = new Map<string, CachedSmsBroker>();

  constructor(private readonly drizzle: DrizzleService) {}

  create(config: AutomationConfig, logger?: RunLogger): SmsActivationBroker | null {
    if (config.sms.provider !== "herosms") {
      return null;
    }

    const apiKey = String(config.sms.heroSmsApiKey || "").trim();
    if (!apiKey) {
      throw new Error("SMS_PROVIDER=herosms 时必须配置 HERO_SMS_API_KEY");
    }

    const cacheKey = buildHeroSmsBrokerCacheKey(config);
    const cached = this.brokerCache.get(cacheKey);
    if (cached) {
      logger?.info("HeroSMS 接码 broker 已复用", {
        service: config.sms.heroSmsService,
        country: config.sms.heroSmsCountry,
        maxPrice: config.sms.heroSmsMaxPrice,
        maxSuccessfulUsesPerActivation: 3,
      });
      return cached.broker;
    }

    logger?.info("HeroSMS 接码 provider 已启用", {
      service: config.sms.heroSmsService,
      country: config.sms.heroSmsCountry,
      maxPrice: config.sms.heroSmsMaxPrice,
      pollAttempts: config.sms.heroSmsPollAttempts,
      pollIntervalMs: config.sms.heroSmsPollIntervalMs,
      maxSuccessfulUsesPerActivation: 3,
    });

    const broker = new ActivationBroker(
      createHeroSmsProvider({
        apiKey,
        baseUrl: config.sms.heroSmsBaseUrl,
        proxyUrl: config.sms.heroSmsProxyUrl,
        pollAttempts: config.sms.heroSmsPollAttempts,
        pollIntervalMs: config.sms.heroSmsPollIntervalMs,
        defaultRequestOptions: {
          service: config.sms.heroSmsService,
          country: config.sms.heroSmsCountry,
          maxPrice: config.sms.heroSmsMaxPrice,
          fixedPrice: true,
        },
        defaultWaitForCodeOptions: {
          markReady: false,
          completeOnCode: false,
          pollAttempts: config.sms.heroSmsPollAttempts,
          pollIntervalMs: config.sms.heroSmsPollIntervalMs,
        },
        logger,
      }),
      new SqliteSmsActivationBindingStore(this.drizzle),
      "herosms",
    );
    this.brokerCache.set(cacheKey, { broker });
    return broker;
  }
}

class SqliteSmsActivationBindingStore implements SmsActivationBindingStore {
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

  async recordAttempt(binding: SmsBindingDraft): Promise<void> {
    const now = nowIso();
    await this.drizzle.db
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
      });
  }

  async confirmSuccess(binding: SmsBindingSuccess): Promise<{ successfulTokenBindings: number }> {
    const now = nowIso();
    await this.drizzle.db
      .insert(smsActivationBindings)
      .values({
        id: randomUUID(),
        provider: binding.provider,
        activationId: binding.activationId,
        phoneNumber: binding.phoneNumber,
        email: binding.email,
        runId: binding.runId,
        accountId: binding.accountId,
        tokenPresent: binding.tokenPresent,
        status: binding.tokenPresent ? "completed" : "missing_token",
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
          accountId: binding.accountId,
          tokenPresent: binding.tokenPresent,
          status: binding.tokenPresent ? "completed" : "missing_token",
          round: binding.round,
          updatedAt: now,
        },
      });

    return this.getUsage(binding);
  }
}

function buildHeroSmsBrokerCacheKey(config: AutomationConfig): string {
  return JSON.stringify({
    provider: config.sms.provider,
    apiKey: config.sms.heroSmsApiKey,
    baseUrl: config.sms.heroSmsBaseUrl,
    proxyUrl: config.sms.heroSmsProxyUrl,
    service: config.sms.heroSmsService,
    country: config.sms.heroSmsCountry,
    maxPrice: config.sms.heroSmsMaxPrice,
    pollAttempts: config.sms.heroSmsPollAttempts,
    pollIntervalMs: config.sms.heroSmsPollIntervalMs,
  });
}
