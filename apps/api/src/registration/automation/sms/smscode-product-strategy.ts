export const SMSCODE_PRODUCT_FAILURE_THRESHOLD = 3;
export const SMSCODE_PRODUCT_BACKOFF_MS = 5 * 60 * 1000;
export const SMSCODE_CHEAPER_PROBE_INTERVAL_MS = 5 * 60 * 1000;

export type SmsCodeProductStrategyScope = {
  countryId: number;
  platformId: number;
  catalogProductId: number;
  operatorId: number;
};

export type SmsCodeProductCandidate = {
  productId: number;
  catalogProductId: number;
  priceUsd: string;
  available: number;
  operatorId: number;
  operatorName: string;
};

export type SmsCodeProductPerformance = {
  productId: number;
  consecutiveFailures: number;
  cooldownUntil: Date | null;
  lastSuccessAt: Date | null;
};

export type SmsCodeProductStrategySnapshot = {
  preferredProductId: number | null;
  lastCheaperProbeAt: Date | null;
  products: SmsCodeProductPerformance[];
};

export type SmsCodeProductSelectionReason =
  | "sticky"
  | "cheaper_probe"
  | "configured"
  | "cheapest_available";

export type SmsCodeProductSelection = {
  product: SmsCodeProductCandidate;
  reason: SmsCodeProductSelectionReason;
  preferredProductId: number | null;
};

export type SmsCodeProductFailureResult = {
  consecutiveFailures: number;
  cooldownUntil: Date | null;
};

export type SmsCodeProductNoOfferResult = {
  cooldownUntil: Date;
};

export interface SmsCodeProductStrategyStore {
  getSnapshot(scope: SmsCodeProductStrategyScope): Promise<SmsCodeProductStrategySnapshot>;
  recordSelection(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    reason: SmsCodeProductSelectionReason,
    selectedAt: Date,
  ): Promise<void>;
  recordOtpSuccess(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    receivedAt: Date,
  ): Promise<void>;
  recordOtpTimeout(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    timedOutAt: Date,
    failureThreshold: number,
    backoffMs: number,
  ): Promise<SmsCodeProductFailureResult>;
  recordNoOffer(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    observedAt: Date,
    backoffMs: number,
  ): Promise<SmsCodeProductNoOfferResult>;
}

export class SmsCodeProductSegmentsBackoffError extends Error {
  readonly retryAt: Date;

  constructor(retryAt: Date) {
    super(`SMSCode 当前价格范围内的产品段均在退避，最早可于 ${retryAt.toISOString()} 重试`);
    this.name = "SmsCodeProductSegmentsBackoffError";
    this.retryAt = retryAt;
  }
}

export class SmsCodeProductNoOfferBackoffError extends Error {
  readonly retryAt: Date;

  constructor(retryAt: Date) {
    super(`SMSCode 连续产品段均无可购号码，最早可于 ${retryAt.toISOString()} 重试`);
    this.name = "SmsCodeProductNoOfferBackoffError";
    this.retryAt = retryAt;
  }
}

export function buildSmsCodeProductStrategyScopeKey(scope: SmsCodeProductStrategyScope): string {
  return [
    "smscode",
    scope.countryId,
    scope.platformId,
    scope.catalogProductId,
    scope.operatorId,
  ].join(":");
}

export function selectSmsCodeProduct(params: {
  candidates: SmsCodeProductCandidate[];
  snapshot: SmsCodeProductStrategySnapshot;
  configuredProductId?: number;
  minPrice?: string;
  maxPrice?: string;
  now?: Date;
  cheaperProbeIntervalMs?: number;
}): SmsCodeProductSelection {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const stateByProductId = new Map(
    params.snapshot.products.map(state => [state.productId, state]),
  );
  const availableCandidates = params.candidates
    .filter(product => product.available > 0)
    .sort(compareProductsByPrice);

  const configuredProductId = normalizePositiveInteger(params.configuredProductId);
  if (configuredProductId) {
    const configuredProduct = availableCandidates.find(product => product.productId === configuredProductId) ?? null;
    if (configuredProduct) {
      const configuredState = stateByProductId.get(configuredProduct.productId);
      if (isProductCoolingDown(configuredState, nowMs)) {
        const retryAt = configuredState?.cooldownUntil && Number.isFinite(configuredState.cooldownUntil.getTime())
          ? configuredState.cooldownUntil
          : new Date(nowMs + SMSCODE_PRODUCT_BACKOFF_MS);
        throw new SmsCodeProductSegmentsBackoffError(retryAt);
      }
      return {
        product: configuredProduct,
        reason: "configured",
        preferredProductId: params.snapshot.preferredProductId,
      };
    }
  }

  const candidates = availableCandidates
    .filter(product => isPriceWithinRange(product.priceUsd, params.minPrice, params.maxPrice));
  const usableCandidates = candidates.filter(product => !isProductCoolingDown(
    stateByProductId.get(product.productId),
    nowMs,
  ));
  const preferredProduct = candidates.find(
    product => product.productId === params.snapshot.preferredProductId,
  ) ?? null;
  const preferredProductUsable = preferredProduct
    ? !isProductCoolingDown(stateByProductId.get(preferredProduct.productId), nowMs)
    : false;

  if (preferredProduct && preferredProductUsable) {
    const probeIntervalMs = Math.max(
      1,
      Math.floor(Number(params.cheaperProbeIntervalMs) || SMSCODE_CHEAPER_PROBE_INTERVAL_MS),
    );
    const lastProbeAtMs = params.snapshot.lastCheaperProbeAt?.getTime();
    const probeDue = lastProbeAtMs != null
      && Number.isFinite(lastProbeAtMs)
      && nowMs - lastProbeAtMs >= probeIntervalMs;
    if (probeDue) {
      const cheaperProduct = usableCandidates.find(
        product => compareDecimalAmounts(product.priceUsd, preferredProduct.priceUsd) < 0,
      );
      if (cheaperProduct) {
        return {
          product: cheaperProduct,
          reason: "cheaper_probe",
          preferredProductId: preferredProduct.productId,
        };
      }
    }

    return {
      product: preferredProduct,
      reason: "sticky",
      preferredProductId: preferredProduct.productId,
    };
  }

  const fallbackProduct = usableCandidates[0];
  if (fallbackProduct) {
    return {
      product: fallbackProduct,
      reason: "cheapest_available",
      preferredProductId: params.snapshot.preferredProductId,
    };
  }

  const earliestRetryAt = params.snapshot.products
    .map(product => product.cooldownUntil)
    .filter((value): value is Date => Boolean(value) && Number.isFinite(value?.getTime()))
    .sort((left, right) => left.getTime() - right.getTime())[0];
  throw new SmsCodeProductSegmentsBackoffError(
    earliestRetryAt && earliestRetryAt.getTime() > nowMs
      ? earliestRetryAt
      : new Date(nowMs + SMSCODE_PRODUCT_BACKOFF_MS),
  );
}

export function compareDecimalAmounts(left: string, right: string): number {
  const normalizedLeft = normalizeDecimal(left);
  const normalizedRight = normalizeDecimal(right);
  if (normalizedLeft.integer.length !== normalizedRight.integer.length) {
    return normalizedLeft.integer.length < normalizedRight.integer.length ? -1 : 1;
  }
  if (normalizedLeft.integer !== normalizedRight.integer) {
    return normalizedLeft.integer < normalizedRight.integer ? -1 : 1;
  }
  const fractionLength = Math.max(normalizedLeft.fraction.length, normalizedRight.fraction.length);
  const leftFraction = normalizedLeft.fraction.padEnd(fractionLength, "0");
  const rightFraction = normalizedRight.fraction.padEnd(fractionLength, "0");
  if (leftFraction === rightFraction) {
    return 0;
  }
  return leftFraction < rightFraction ? -1 : 1;
}

function compareProductsByPrice(left: SmsCodeProductCandidate, right: SmsCodeProductCandidate): number {
  return compareDecimalAmounts(left.priceUsd, right.priceUsd)
    || right.available - left.available
    || left.productId - right.productId;
}

function isPriceWithinRange(price: string, minPrice?: string, maxPrice?: string): boolean {
  return (!minPrice || compareDecimalAmounts(price, minPrice) >= 0)
    && (!maxPrice || compareDecimalAmounts(price, maxPrice) <= 0);
}

function isProductCoolingDown(state: SmsCodeProductPerformance | undefined, nowMs: number): boolean {
  const cooldownUntilMs = state?.cooldownUntil?.getTime();
  return cooldownUntilMs != null
    && Number.isFinite(cooldownUntilMs)
    && cooldownUntilMs > nowMs;
}

function normalizePositiveInteger(value: unknown): number | undefined {
  const parsed = Math.round(Number(value));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function normalizeDecimal(value: string): { integer: string; fraction: string } {
  const raw = String(value ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(raw)) {
    throw new Error(`SMSCode USD 价格无效: ${raw}`);
  }
  const [integerRaw, fractionRaw = ""] = raw.split(".");
  return {
    integer: integerRaw.replace(/^0+(?=\d)/, ""),
    fraction: fractionRaw.replace(/0+$/, ""),
  };
}
