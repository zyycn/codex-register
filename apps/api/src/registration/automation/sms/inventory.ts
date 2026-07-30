import type { AutomationConfig } from "../automation.types";
import { getHeroSmsAvailability } from "./hero-sms";
import { getSmsBowerAvailability } from "./smsbower";
import { getSmsPoolAvailability } from "./sms-pool";

export type SmsInventoryAvailability = {
  provider: string;
  checked: boolean;
  available: boolean;
  availableCount: number;
  price: number | null;
  source: string;
  reason: string;
};

export async function getSmsInventoryAvailability(config: AutomationConfig): Promise<SmsInventoryAvailability> {
  const provider = String(config.sms.provider || "none").trim().toLowerCase();
  if (provider === "none") {
    return buildAvailability(provider, {
      checked: false,
      reason: "sms-provider-disabled",
    });
  }

  if (provider === "herosms") {
    if (!String(config.sms.heroSmsApiKey || "").trim()) {
      return buildAvailability(provider, {
        checked: false,
        reason: "hero-sms-api-key-empty",
      });
    }
    const availability = await getHeroSmsAvailability({
      apiKey: config.sms.heroSmsApiKey,
      baseUrl: config.sms.heroSmsBaseUrl,
    }, {
      service: config.sms.heroSmsService,
      country: config.sms.heroSmsCountry,
      operator: config.sms.heroSmsOperator,
      minPrice: config.sms.heroSmsMinPrice,
      maxPrice: config.sms.heroSmsMaxPrice,
    });
    return buildAvailability(provider, {
      checked: true,
      available: availability.available,
      availableCount: availability.availableCount,
      price: availability.price ?? null,
      source: availability.source,
      reason: availability.available ? "" : "sms-inventory-empty",
    });
  }

  if (provider === "sms-pool") {
    if (!String(config.sms.smsPoolApiKey || "").trim()) {
      return buildAvailability(provider, {
        checked: false,
        reason: "sms-pool-api-key-empty",
      });
    }
    const availability = await getSmsPoolAvailability({
      apiKey: config.sms.smsPoolApiKey,
      baseUrl: config.sms.smsPoolBaseUrl,
    }, {
      service: config.sms.smsPoolService,
      country: config.sms.smsPoolCountry,
      pool: config.sms.smsPoolPool,
      preferredPhoneNumber: config.sms.smsPoolPreferredPhoneNumber,
      maxPrice: config.sms.smsPoolMaxPrice,
      pricingOption: config.sms.smsPoolPricingOption,
    });
    return buildAvailability(provider, {
      checked: true,
      available: availability.available,
      availableCount: availability.availableCount,
      price: availability.price ?? null,
      source: "stock",
      reason: availability.available ? "" : "sms-inventory-empty",
    });
  }

  if (provider === "smsbower") {
    if (!String(config.sms.smsBowerApiKey || "").trim()) {
      return buildAvailability(provider, {
        checked: false,
        reason: "smsbower-api-key-empty",
      });
    }
    const availability = await getSmsBowerAvailability({
      apiKey: config.sms.smsBowerApiKey,
      baseUrl: config.sms.smsBowerBaseUrl,
    }, {
      service: config.sms.smsBowerService,
      country: config.sms.smsBowerCountry,
      minPrice: config.sms.smsBowerMinPrice,
      maxPrice: config.sms.smsBowerMaxPrice,
    });
    return buildAvailability(provider, {
      checked: true,
      available: availability.available,
      availableCount: availability.availableCount,
      price: availability.price ?? null,
      source: availability.providerId ? `provider:${availability.providerId}` : "prices",
      reason: availability.available ? "" : "sms-inventory-empty",
    });
  }

  if (provider === "grizzlysms") {
    if (!String(config.sms.grizzlySmsApiKey || "").trim()) {
      return buildAvailability(provider, {
        checked: false,
        reason: "grizzlysms-api-key-empty",
      });
    }
    const availability = await getSmsBowerAvailability({
      apiKey: config.sms.grizzlySmsApiKey,
      label: "GrizzlySMS",
      baseUrl: config.sms.grizzlySmsBaseUrl,
    }, {
      service: config.sms.grizzlySmsService,
      country: config.sms.grizzlySmsCountry,
      minPrice: config.sms.grizzlySmsMinPrice,
      maxPrice: config.sms.grizzlySmsMaxPrice,
    });
    return buildAvailability(provider, {
      checked: true,
      available: availability.available,
      availableCount: availability.availableCount,
      price: availability.price ?? null,
      source: availability.providerId ? `provider:${availability.providerId}` : "prices",
      reason: availability.available ? "" : "sms-inventory-empty",
    });
  }

  return buildAvailability(provider, {
    checked: false,
    reason: "sms-provider-unsupported",
  });
}

function buildAvailability(
  provider: string,
  input: Partial<Omit<SmsInventoryAvailability, "provider">>,
): SmsInventoryAvailability {
  return {
    provider,
    checked: Boolean(input.checked),
    available: Boolean(input.available),
    availableCount: Math.max(0, Number(input.availableCount || 0)),
    price: typeof input.price === "number" && Number.isFinite(input.price) ? input.price : null,
    source: String(input.source || ""),
    reason: String(input.reason || ""),
  };
}
