import { createInMemoryDb } from "../../../../src/platform/persistence/sqlite/sqlite";
import { SqliteSmsCodeProductStrategyStore } from "../../../../src/registration/automation/sms/smscode-product-strategy.store";
import {
  SMSCODE_CHEAPER_PROBE_INTERVAL_MS,
  SmsCodeProductSegmentsBackoffError,
  compareDecimalAmounts,
  selectSmsCodeProduct,
  type SmsCodeProductCandidate,
  type SmsCodeProductStrategyScope,
} from "../../../../src/registration/automation/sms/smscode-product-strategy";

const scope: SmsCodeProductStrategyScope = {
  countryId: 34,
  platformId: 20,
  catalogProductId: 2889,
  operatorId: 0,
};

const products: SmsCodeProductCandidate[] = [
  {
    productId: 101,
    catalogProductId: 2889,
    priceUsd: "0.0550",
    available: 10,
    operatorId: 0,
    operatorName: "",
  },
  {
    productId: 102,
    catalogProductId: 2889,
    priceUsd: "0.0948",
    available: 20,
    operatorId: 0,
    operatorName: "",
  },
  {
    productId: 103,
    catalogProductId: 2889,
    priceUsd: "0.0979",
    available: 30,
    operatorId: 0,
    operatorName: "",
  },
];

describe("SMSCode product strategy", () => {
  it("keeps using the OTP-successful product while the cheaper probe is not due", () => {
    const now = new Date("2026-08-08T14:00:00.000Z");
    const selection = selectSmsCodeProduct({
      candidates: products,
      snapshot: {
        preferredProductId: 102,
        lastCheaperProbeAt: new Date(now.getTime() - SMSCODE_CHEAPER_PROBE_INTERVAL_MS + 1000),
        products: [],
      },
      now,
    });

    expect(selection).toEqual(expect.objectContaining({
      reason: "sticky",
      product: expect.objectContaining({ productId: 102 }),
    }));
  });

  it("honors an explicitly configured product before sticky history", () => {
    const now = new Date("2026-08-08T14:00:00.000Z");
    const selection = selectSmsCodeProduct({
      candidates: products,
      configuredProductId: 101,
      snapshot: {
        preferredProductId: 102,
        lastCheaperProbeAt: new Date(now.getTime() - SMSCODE_CHEAPER_PROBE_INTERVAL_MS + 1000),
        products: [],
      },
      now,
    });

    expect(selection).toEqual(expect.objectContaining({
      reason: "configured",
      product: expect.objectContaining({ productId: 101 }),
    }));
  });

  it("periodically probes the cheapest lower-priced product", () => {
    const now = new Date("2026-08-08T14:00:00.000Z");
    const selection = selectSmsCodeProduct({
      candidates: products,
      snapshot: {
        preferredProductId: 102,
        lastCheaperProbeAt: new Date(now.getTime() - SMSCODE_CHEAPER_PROBE_INTERVAL_MS),
        products: [],
      },
      now,
    });

    expect(selection).toEqual(expect.objectContaining({
      reason: "cheaper_probe",
      product: expect.objectContaining({ productId: 101 }),
    }));
  });

  it("skips a product segment while its OTP-timeout backoff is active", () => {
    const now = new Date("2026-08-08T14:00:00.000Z");
    const selection = selectSmsCodeProduct({
      candidates: products,
      snapshot: {
        preferredProductId: null,
        lastCheaperProbeAt: null,
        products: [{
          productId: 101,
          consecutiveFailures: 3,
          cooldownUntil: new Date(now.getTime() + 60000),
          lastSuccessAt: null,
        }],
      },
      maxPrice: "0.0950",
      now,
    });

    expect(selection).toEqual(expect.objectContaining({
      reason: "cheapest_available",
      product: expect.objectContaining({ productId: 102 }),
    }));
  });

  it("does not fall back when the explicitly configured product is cooling down", () => {
    const now = new Date("2026-08-08T14:00:00.000Z");

    expect(() => selectSmsCodeProduct({
      candidates: products,
      configuredProductId: 101,
      snapshot: {
        preferredProductId: null,
        lastCheaperProbeAt: null,
        products: [{
          productId: 101,
          consecutiveFailures: 3,
          cooldownUntil: new Date(now.getTime() + 60000),
          lastSuccessAt: null,
        }],
      },
      maxPrice: "0.0950",
      now,
    })).toThrow(SmsCodeProductSegmentsBackoffError);
  });

  it("refuses to order when every eligible segment is backing off", () => {
    const now = new Date("2026-08-08T14:00:00.000Z");

    expect(() => selectSmsCodeProduct({
      candidates: products.slice(0, 2),
      snapshot: {
        preferredProductId: 102,
        lastCheaperProbeAt: now,
        products: products.slice(0, 2).map((product, index) => ({
          productId: product.productId,
          consecutiveFailures: 3,
          cooldownUntil: new Date(now.getTime() + (index + 1) * 60000),
          lastSuccessAt: null,
        })),
      },
      now,
    })).toThrow(SmsCodeProductSegmentsBackoffError);
  });

  it("compares USD decimal strings without floating point conversion", () => {
    expect(compareDecimalAmounts("0.1000", "0.1")).toBe(0);
    expect(compareDecimalAmounts("0.0948", "0.1000")).toBeLessThan(0);
    expect(compareDecimalAmounts("10.0001", "9.9999")).toBeGreaterThan(0);
  });

  it("persists three consecutive OTP timeouts, applies five-minute backoff, and resets on OTP success", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsCodeProductStrategyStore(db as any);
    const product = products[1];
    const startedAt = new Date("2026-08-08T14:00:00.000Z");

    await store.recordSelection(scope, product, "configured", startedAt);
    await store.recordOtpTimeout(scope, product, startedAt, 3, 5 * 60 * 1000);
    await store.recordOtpTimeout(scope, product, new Date(startedAt.getTime() + 1000), 3, 5 * 60 * 1000);
    const failure = await store.recordOtpTimeout(
      scope,
      product,
      new Date(startedAt.getTime() + 2000),
      3,
      5 * 60 * 1000,
    );

    expect(failure).toEqual({
      consecutiveFailures: 3,
      cooldownUntil: new Date(startedAt.getTime() + 2000 + 5 * 60 * 1000),
    });
    await expect(store.getSnapshot(scope)).resolves.toEqual(expect.objectContaining({
      preferredProductId: null,
      products: [expect.objectContaining({
        productId: product.productId,
        consecutiveFailures: 3,
        cooldownUntil: failure.cooldownUntil,
      })],
    }));

    const receivedAt = new Date(startedAt.getTime() + 3000);
    await store.recordOtpSuccess(scope, product, receivedAt);
    await expect(store.getSnapshot(scope)).resolves.toEqual(expect.objectContaining({
      preferredProductId: product.productId,
      lastCheaperProbeAt: receivedAt,
      products: [expect.objectContaining({
        productId: product.productId,
        consecutiveFailures: 0,
        cooldownUntil: null,
        lastSuccessAt: receivedAt,
      })],
    }));
  });

  it("backs off a product with no purchasable offer without changing its OTP timeout count", async () => {
    const db = createInMemoryDb();
    const store = new SqliteSmsCodeProductStrategyStore(db as any);
    const product = products[0];
    const startedAt = new Date("2026-08-08T14:00:00.000Z");

    await store.recordOtpTimeout(scope, product, startedAt, 3, 5 * 60 * 1000);
    await store.recordOtpTimeout(scope, product, new Date(startedAt.getTime() + 1000), 3, 5 * 60 * 1000);
    const noOffer = await store.recordNoOffer(
      scope,
      product,
      new Date(startedAt.getTime() + 2000),
      5 * 60 * 1000,
    );

    expect(noOffer).toEqual({
      cooldownUntil: new Date(startedAt.getTime() + 2000 + 5 * 60 * 1000),
    });
    await expect(store.getSnapshot(scope)).resolves.toEqual(expect.objectContaining({
      products: [expect.objectContaining({
        productId: product.productId,
        consecutiveFailures: 2,
        cooldownUntil: noOffer.cooldownUntil,
      })],
    }));
  });
});
