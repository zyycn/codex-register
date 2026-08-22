import {
  NoOfferAvailableError,
  NotFoundError,
  OtpTimeoutError,
  SmscodeClient,
  type OrderV2,
  type ProductV2,
  type V2CreateOrderRequest,
} from "@smscode/sdk";

import type { RunLogger } from "../automation.types";
import {
  SmsVerificationCodeTimeoutError,
  type SmsActivation,
  type SmsProvider,
  type SmsVerificationCode,
  type SmsWaitForCodeOptions,
} from "./provider";
import {
  SMSCODE_CHEAPER_PROBE_INTERVAL_MS,
  SMSCODE_PRODUCT_BACKOFF_MS,
  SMSCODE_PRODUCT_FAILURE_THRESHOLD,
  buildSmsCodeProductStrategyScopeKey,
  selectSmsCodeProduct,
  type SmsCodeProductCandidate,
  type SmsCodeProductSelection,
  type SmsCodeProductStrategyScope,
  type SmsCodeProductStrategyStore,
  SmsCodeProductNoOfferBackoffError,
  SmsCodeProductSegmentsBackoffError,
} from "./smscode-product-strategy";

const SMSCODE_DEFAULT_BASE_URL = "https://api.smscode.gg";
const SMSCODE_DEFAULT_POLL_ATTEMPTS = 48;
const SMSCODE_DEFAULT_POLL_INTERVAL_MS = 5000;
const SMSCODE_REQUEST_TIMEOUT_MS = 15000;
const SMSCODE_REQUEST_RETRIES = 2;
const SMSCODE_RESEND_INTERVAL_MS = 60 * 1000;
const SMSCODE_MAX_RESEND_ATTEMPTS = 3;
const SMSCODE_CANCEL_AND_WITHDRAW_MIN_AGE_MS = 2 * 60 * 1000;
const SMSCODE_MAX_NO_OFFER_PRODUCT_ATTEMPTS = 3;
const SMSCODE_NO_OFFER_BACKOFF_MS = 2 * 60 * 1000;
const SMSCODE_ACTIVE_STATUSES = new Set(["ACTIVE", "OTP_RECEIVED"]);

export interface SmsCodeGgProviderConfig {
  apiKey: string;
  baseUrl?: string;
  pollAttempts?: number;
  pollIntervalMs?: number;
  defaultRequestOptions?: SmsCodeGgOrderRequestOptions;
  ignoredActivationIds?: Set<string>;
  productStrategyStore?: SmsCodeProductStrategyStore;
  productFailureThreshold?: number;
  productBackoffMs?: number;
  cheaperProbeIntervalMs?: number;
  logger?: RunLogger;
}

export interface SmsCodeGgOrderRequestOptions {
  countryId?: number;
  platformId?: number;
  productId?: number;
  catalogProductId?: number;
  operatorId?: number;
  minPrice?: string;
  maxPrice?: string;
  preferProvider?: string;
  policy?: "cheapest" | "best_success";
}

export interface SmsCodeGgCatalogCountry {
  id: number;
  code: string;
  name: string;
  dialCode: string;
  emoji: string;
}

export interface SmsCodeGgCatalogService {
  id: number;
  code: string;
  name: string;
}

export interface SmsCodeGgCatalogProduct {
  id: number;
  catalogProductId: number;
  name: string;
  priceUsd: string;
  available: number;
  operatorId: number;
  operatorName: string;
}

export interface SmsCodeGgCatalogOperator {
  id: number;
  code: string;
  name: string;
}

interface SmsCodeGgActivation extends SmsActivation {
  activationId: string;
  phoneNumber: string;
  productId?: number;
  catalogProductId?: number;
  operatorId?: number;
  operatorName?: string;
  priceUsd?: string;
}

type TrackedProduct = {
  scope: SmsCodeProductStrategyScope;
  product: SmsCodeProductCandidate;
  selection?: SmsCodeProductSelection;
};

interface SmsCodeGgVerificationCode extends SmsVerificationCode {
  code: string;
  source: "smscode";
  rawStatus: unknown;
}

export interface SmsCodeGgProvider extends SmsProvider<SmsCodeGgActivation, SmsCodeGgVerificationCode> {
  setLogger(logger?: RunLogger): void;
  requestPhoneNumber(options: SmsCodeGgOrderRequestOptions): Promise<SmsCodeGgActivation>;
  getActivationStatus(activationId: string | number): Promise<OrderV2>;
}

type ResendBaseline = {
  code?: string;
  revision?: number;
};

type ResolvedProductSelection = {
  scope: SmsCodeProductStrategyScope;
  product: SmsCodeProductCandidate;
  selection: SmsCodeProductSelection;
};

function ensureApiKeyConfigured(config: Pick<SmsCodeGgProviderConfig, "apiKey">): string {
  const apiKey = String(config.apiKey ?? "").trim();
  if (!apiKey) {
    throw new Error("SMSCode API token 未配置");
  }
  return apiKey;
}

function ensureDefaultRequestOptionsConfigured(config: SmsCodeGgProviderConfig): SmsCodeGgOrderRequestOptions {
  if (!config.defaultRequestOptions) {
    throw new Error("SMSCode defaultRequestOptions 未配置，无法申请手机号");
  }
  return config.defaultRequestOptions;
}

function normalizeBaseUrl(config: Pick<SmsCodeGgProviderConfig, "baseUrl">): string {
  const raw = String(config.baseUrl ?? SMSCODE_DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  if (!raw) {
    throw new Error("SMSCode API baseUrl 未配置");
  }
  return raw.replace(/\/v[12]$/i, "");
}

function createClient(config: Pick<SmsCodeGgProviderConfig, "apiKey" | "baseUrl">): SmscodeClient {
  return new SmscodeClient({
    token: ensureApiKeyConfigured(config),
    baseUrl: normalizeBaseUrl(config),
    timeoutMs: SMSCODE_REQUEST_TIMEOUT_MS,
    maxRetries: SMSCODE_REQUEST_RETRIES,
  });
}

export async function getSmsCodeGgCatalogCountries(
  config: Pick<SmsCodeGgProviderConfig, "apiKey" | "baseUrl">,
): Promise<SmsCodeGgCatalogCountry[]> {
  const countries = await createClient(config).catalog.countries();
  return countries
    .filter(country => country.active)
    .map(country => ({
      id: country.id,
      code: String(country.code ?? "").trim(),
      name: country.name,
      dialCode: String(country.dial_code ?? "").trim(),
      emoji: String(country.emoji ?? "").trim(),
    }));
}

export async function getSmsCodeGgCatalogServices(
  config: Pick<SmsCodeGgProviderConfig, "apiKey" | "baseUrl">,
  countryId: number,
): Promise<SmsCodeGgCatalogService[]> {
  const services = await createClient(config).catalog.services({ country_id: countryId });
  return services
    .filter(service => service.active)
    .map(service => ({
      id: service.id,
      code: service.code,
      name: service.name,
    }));
}

export async function getSmsCodeGgCatalogProducts(
  config: Pick<SmsCodeGgProviderConfig, "apiKey" | "baseUrl">,
  filters: { countryId: number; platformId: number; operatorId?: number },
): Promise<SmsCodeGgCatalogProduct[]> {
  const page = await createClient(config).catalog.products({
    country_id: filters.countryId,
    platform_id: filters.platformId,
    ...(parsePositiveInteger(filters.operatorId) ? { operator_id: parsePositiveInteger(filters.operatorId) } : {}),
    limit: 1000,
  });
  return page.products
    .filter(product => product.active && product.available > 0)
    .map(product => normalizeCatalogProduct(product));
}

export async function getSmsCodeGgCatalogOperators(
  config: Pick<SmsCodeGgProviderConfig, "apiKey" | "baseUrl">,
  filters: { countryId: number; platformId: number },
): Promise<SmsCodeGgCatalogOperator[]> {
  const operators = await createClient(config).catalog.operators({
    country_id: filters.countryId,
    platform_id: filters.platformId,
  });
  return operators.map(operator => ({
    id: Number(operator.operator_id ?? 0),
    code: operator.code,
    name: String(operator.name ?? operator.local_name ?? operator.code).trim(),
  }));
}

function normalizeCatalogProduct(product: ProductV2): SmsCodeGgCatalogProduct {
  return {
    id: product.id,
    catalogProductId: Number(product.catalog_product_id ?? 0),
    name: String(product.name ?? "").trim(),
    priceUsd: product.price.amount,
    available: product.available,
    operatorId: Number(product.operator_id ?? 0),
    operatorName: String(product.operator_name ?? "").trim(),
  };
}

function normalizeActivationId(activationId: string | number): string {
  const normalized = String(activationId ?? "").trim();
  if (!normalized) {
    throw new Error("SMSCode activationId 不能为空");
  }
  return normalized;
}

function toOrderId(activationId: string | number): number {
  const parsed = Number(normalizeActivationId(activationId));
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`SMSCode activationId 无效: ${activationId}`);
  }
  return parsed;
}

function parsePositiveInteger(value: unknown): number | undefined {
  const parsed = Math.round(Number(value));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function normalizeUsdAmount(value: unknown): string | undefined {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return undefined;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || !/^\d+(?:\.\d+)?$/.test(raw)) {
    throw new Error(`SMSCode USD 价格无效: ${raw}`);
  }
  return raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSmsCodeNoOfferError(error: unknown): boolean {
  if (error instanceof NoOfferAvailableError) {
    return true;
  }
  const values = [
    error instanceof Error ? error.name : "",
    error instanceof Error ? error.message : "",
  ];
  if (isRecord(error)) {
    for (const key of ["name", "message", "code", "error", "type", "title", "details"]) {
      values.push(String(error[key] ?? ""));
    }
  }
  const normalized = values.join(" ").toLowerCase();
  return normalized.includes("no_offer_available")
    || normalized.includes("no offer available")
    || normalized.includes("no_numbers")
    || normalized.includes("no numbers available");
}

function buildCreateOrderBody(options: SmsCodeGgOrderRequestOptions): V2CreateOrderRequest {
  const productId = parsePositiveInteger(options.productId);
  const catalogProductId = parsePositiveInteger(options.catalogProductId);
  if (Boolean(productId) === Boolean(catalogProductId)) {
    throw new Error("SMSCode 必须且只能配置产品 ID 或目录产品 ID 其中之一");
  }

  if (productId) {
    return { product_id: productId, quantity: 1 };
  }

  const body: V2CreateOrderRequest = {
    catalog_product_id: catalogProductId as number,
    quantity: 1,
  };
  const operatorId = parsePositiveInteger(options.operatorId);
  const minPrice = normalizeUsdAmount(options.minPrice);
  const maxPrice = normalizeUsdAmount(options.maxPrice);
  const preferProvider = String(options.preferProvider ?? "").trim();
  if (operatorId) {
    body.operator_id = operatorId;
  }
  if (minPrice) {
    body.min_price = minPrice;
  }
  if (maxPrice) {
    body.max_price = maxPrice;
  }
  if (preferProvider) {
    body.prefer_provider = preferProvider;
  }
  if (options.policy === "best_success") {
    body.policy = "best_success";
  }
  return body;
}

function parseDate(value: unknown): Date | undefined {
  const timestamp = Date.parse(String(value ?? ""));
  return Number.isFinite(timestamp) ? new Date(timestamp) : undefined;
}

function normalizeActivation(order: {
  id: number;
  phone_number?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
  product_id?: number | null;
  catalog_product_id?: number | null;
  operator_id?: number | null;
  operator_name?: string | null;
  amount?: { amount?: string | null } | null;
}): SmsCodeGgActivation {
  const phoneNumber = String(order.phone_number ?? "").replace(/\D/g, "");
  if (!phoneNumber) {
    throw new Error(`SMSCode order ${order.id} 返回缺少 phone_number`);
  }
  const productId = parsePositiveInteger(order.product_id);
  const catalogProductId = parsePositiveInteger(order.catalog_product_id);
  const operatorId = parsePositiveInteger(order.operator_id);
  return {
    activationId: String(order.id),
    phoneNumber,
    activationTime: parseDate(order.created_at) ?? new Date(),
    expiresAt: parseDate(order.expires_at),
    canRequestAnotherSms: true,
    ...(productId ? { productId } : {}),
    ...(catalogProductId ? { catalogProductId } : {}),
    ...(operatorId ? { operatorId } : {}),
    ...(String(order.operator_name ?? "").trim() ? { operatorName: String(order.operator_name).trim() } : {}),
    ...(String(order.amount?.amount ?? "").trim() ? { priceUsd: String(order.amount?.amount).trim() } : {}),
  };
}

function resolvePollAttempts(config: SmsCodeGgProviderConfig, options?: SmsWaitForCodeOptions): number {
  const attempts = Number(options?.pollAttempts ?? config.pollAttempts ?? SMSCODE_DEFAULT_POLL_ATTEMPTS);
  return Number.isFinite(attempts) && attempts > 0 ? Math.floor(attempts) : SMSCODE_DEFAULT_POLL_ATTEMPTS;
}

function resolvePollIntervalMs(config: SmsCodeGgProviderConfig, options?: SmsWaitForCodeOptions): number {
  const intervalMs = Number(options?.pollIntervalMs ?? config.pollIntervalMs ?? SMSCODE_DEFAULT_POLL_INTERVAL_MS);
  return Number.isFinite(intervalMs) && intervalMs > 0 ? Math.floor(intervalMs) : SMSCODE_DEFAULT_POLL_INTERVAL_MS;
}

function buildResendBaseline(order: Pick<OrderV2, "otp_code" | "sms_revision">): ResendBaseline {
  const code = String(order.otp_code ?? "").trim();
  const revision = Number(order.sms_revision);
  return {
    ...(code ? { code } : {}),
    ...(Number.isFinite(revision) && revision >= 0 ? { revision } : {}),
  };
}

async function resolveProductSelection(
  config: SmsCodeGgProviderConfig,
  client: SmscodeClient,
  options: SmsCodeGgOrderRequestOptions,
  excludedProductIds: ReadonlySet<number> = new Set(),
): Promise<ResolvedProductSelection | null> {
  const strategyStore = config.productStrategyStore;
  const countryId = parsePositiveInteger(options.countryId);
  const platformId = parsePositiveInteger(options.platformId);
  if (!strategyStore || !countryId || !platformId) {
    return null;
  }

  try {
    const page = await client.catalog.products({
      country_id: countryId,
      platform_id: platformId,
      ...(parsePositiveInteger(options.operatorId)
        ? { operator_id: parsePositiveInteger(options.operatorId) }
        : {}),
      limit: 1000,
      sort: "price_asc",
    });
    const catalogProducts = (page.products ?? [])
      .filter(product => product.active && product.available > 0)
      .map(product => normalizeCatalogProduct(product));
    const configuredProductId = parsePositiveInteger(options.productId);
    const configuredCatalogProductId = parsePositiveInteger(options.catalogProductId);
    const matchedConfiguredProduct = configuredProductId
      ? catalogProducts.find(product => product.id === configuredProductId)
      : undefined;
    const catalogProductIds = [...new Set(catalogProducts
      .map(product => product.catalogProductId)
      .filter(productId => productId > 0))];
    const catalogProductId = configuredCatalogProductId
      ?? matchedConfiguredProduct?.catalogProductId
      ?? (catalogProductIds.length === 1 ? catalogProductIds[0] : 0);
    if (!catalogProductId) {
      config.logger?.warn("SMSCode 产品段策略无法确定目录产品，回退现有下单策略", {
        countryId,
        platformId,
        configuredProductId: configuredProductId ?? null,
        configuredCatalogProductId: configuredCatalogProductId ?? null,
      });
      return null;
    }

    const candidates: SmsCodeProductCandidate[] = catalogProducts
      .filter(product => product.catalogProductId === catalogProductId)
      .filter(product => !excludedProductIds.has(product.id))
      .map(product => ({
        productId: product.id,
        catalogProductId: product.catalogProductId,
        priceUsd: product.priceUsd,
        available: product.available,
        operatorId: product.operatorId,
        operatorName: product.operatorName,
      }));
    if (configuredProductId && !candidates.some(product => product.productId === configuredProductId)) {
      config.logger?.warn("SMSCode 精确产品当前不在可用目录候选中，直接按产品 ID 下单", {
        countryId,
        platformId,
        configuredProductId,
        catalogProductId,
        excludedProductIds: [...excludedProductIds],
      });
      return null;
    }
    if (candidates.length === 0) {
      config.logger?.warn("SMSCode 产品段目录当前无可用库存，回退现有下单策略", {
        countryId,
        platformId,
        catalogProductId,
        excludedProductIds: [...excludedProductIds],
      });
      return null;
    }

    const scope: SmsCodeProductStrategyScope = {
      countryId,
      platformId,
      catalogProductId,
      operatorId: parsePositiveInteger(options.operatorId) ?? 0,
    };
    const snapshot = await strategyStore.getSnapshot(scope);
    const selection = selectSmsCodeProduct({
      candidates,
      snapshot,
      configuredProductId,
      minPrice: options.minPrice,
      maxPrice: options.maxPrice,
      cheaperProbeIntervalMs: config.cheaperProbeIntervalMs ?? SMSCODE_CHEAPER_PROBE_INTERVAL_MS,
    });
    await strategyStore.recordSelection(scope, selection.product, selection.reason, new Date());
    return {
      scope,
      product: selection.product,
      selection,
    };
  } catch (error) {
    if (error instanceof SmsCodeProductSegmentsBackoffError) {
      throw error;
    }
    config.logger?.warn("SMSCode 产品段策略读取失败，回退现有下单策略", {
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

function buildTrackedProduct(
  options: SmsCodeGgOrderRequestOptions,
  order: {
    product_id?: number | null;
    catalog_product_id?: number | null;
    operator_id?: number | null;
    operator_name?: string | null;
    amount?: { amount?: string | null } | number | null;
  },
  selection: ResolvedProductSelection | null,
): TrackedProduct | null {
  const productId = parsePositiveInteger(order.product_id) ?? selection?.product.productId;
  const catalogProductId = parsePositiveInteger(order.catalog_product_id)
    ?? selection?.product.catalogProductId
    ?? parsePositiveInteger(options.catalogProductId);
  const countryId = parsePositiveInteger(options.countryId);
  const platformId = parsePositiveInteger(options.platformId);
  const orderPriceUsd = typeof order.amount === "object" && order.amount !== null
    ? String(order.amount.amount ?? "").trim()
    : "";
  const priceUsd = String(orderPriceUsd || selection?.product.priceUsd || "").trim();
  if (!productId || !catalogProductId || !countryId || !platformId || !/^\d+(?:\.\d+)?$/.test(priceUsd)) {
    return null;
  }
  const operatorId = parsePositiveInteger(order.operator_id)
    ?? parsePositiveInteger(options.operatorId)
    ?? selection?.product.operatorId
    ?? 0;
  const product: SmsCodeProductCandidate = {
    productId,
    catalogProductId,
    priceUsd,
    available: Math.max(1, selection?.product.available ?? 1),
    operatorId,
    operatorName: String(order.operator_name ?? selection?.product.operatorName ?? "").trim(),
  };
  const scope = selection?.scope ?? {
    countryId,
    platformId,
    catalogProductId,
    operatorId,
  };
  return {
    scope,
    product,
    ...(selection ? { selection: selection.selection } : {}),
  };
}

async function sleepWithStopCheck(ms: number, assertNotStopped?: () => Promise<void>): Promise<void> {
  let remainingMs = Math.max(0, Math.floor(ms));
  while (remainingMs > 0) {
    const sleepMs = Math.min(250, remainingMs);
    await new Promise<void>((resolve) => setTimeout(resolve, sleepMs));
    remainingMs -= sleepMs;
    await assertNotStopped?.();
  }
}

export function createSmsCodeGgProvider(config: SmsCodeGgProviderConfig): SmsCodeGgProvider {
  ensureApiKeyConfigured(config);
  const client = createClient(config);
  const ignoredActivationIds = config.ignoredActivationIds ?? new Set<string>();
  const resendBaselines = new Map<string, ResendBaseline>();
  const trackedProducts = new Map<string, TrackedProduct>();
  const productOutcomes = new Map<string, "success" | "timeout">();
  config.ignoredActivationIds = ignoredActivationIds;

  const recordProductOutcome = async (
    activationId: string,
    outcome: "success" | "timeout",
    order?: {
      product_id?: number | null;
      catalog_product_id?: number | null;
      operator_id?: number | null;
      operator_name?: string | null;
      amount?: { amount?: string | null } | number | null;
      otp_received_at?: string | null;
    },
  ): Promise<void> => {
    const strategyStore = config.productStrategyStore;
    if (!strategyStore || productOutcomes.get(activationId) === outcome) {
      return;
    }
    const trackedFromOrder = order
      ? buildTrackedProduct(config.defaultRequestOptions ?? {}, order, null)
      : null;
    const tracked = trackedFromOrder ?? trackedProducts.get(activationId) ?? null;
    if (!tracked) {
      return;
    }
    trackedProducts.set(activationId, tracked);

    try {
      if (outcome === "success") {
        const receivedAt = parseDate(order?.otp_received_at) ?? new Date();
        await strategyStore.recordOtpSuccess(tracked.scope, tracked.product, receivedAt);
        config.logger?.success("SMSCode 产品段已收到验证码，更新为粘性首选", {
          activationId,
          productId: tracked.product.productId,
          catalogProductId: tracked.product.catalogProductId,
          priceUsd: tracked.product.priceUsd,
          strategyScope: buildSmsCodeProductStrategyScopeKey(tracked.scope),
        });
      } else {
        const failure = await strategyStore.recordOtpTimeout(
          tracked.scope,
          tracked.product,
          new Date(),
          config.productFailureThreshold ?? SMSCODE_PRODUCT_FAILURE_THRESHOLD,
          config.productBackoffMs ?? SMSCODE_PRODUCT_BACKOFF_MS,
        );
        config.logger?.warn("SMSCode 产品段等待验证码超时", {
          activationId,
          productId: tracked.product.productId,
          catalogProductId: tracked.product.catalogProductId,
          priceUsd: tracked.product.priceUsd,
          consecutiveTimeouts: failure.consecutiveFailures,
          cooldownUntil: failure.cooldownUntil?.toISOString() ?? null,
          strategyScope: buildSmsCodeProductStrategyScopeKey(tracked.scope),
        });
      }
      productOutcomes.set(activationId, outcome);
    } catch (error) {
      config.logger?.warn("SMSCode 产品段结果持久化失败，不影响当前验证码流程", {
        activationId,
        productId: tracked.product.productId,
        outcome,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const provider: SmsCodeGgProvider = {
    cancelAndWithdrawMinAgeMs: SMSCODE_CANCEL_AND_WITHDRAW_MIN_AGE_MS,

    setLogger(logger?: RunLogger): void {
      config.logger = logger;
    },

    async requestActivation(): Promise<SmsCodeGgActivation> {
      return provider.requestPhoneNumber(ensureDefaultRequestOptionsConfigured(config));
    },

    async requestPhoneNumber(options: SmsCodeGgOrderRequestOptions): Promise<SmsCodeGgActivation> {
      const noOfferProductIds = new Set<number>();
      let lastNoOfferRetryAt: Date | null = null;

      for (let attempt = 1; attempt <= SMSCODE_MAX_NO_OFFER_PRODUCT_ATTEMPTS; attempt += 1) {
        const strategy = await resolveProductSelection(config, client, options, noOfferProductIds);
        if (!strategy && noOfferProductIds.size > 0) {
          throw new SmsCodeProductNoOfferBackoffError(lastNoOfferRetryAt ?? new Date(
            Date.now() + SMSCODE_NO_OFFER_BACKOFF_MS,
          ));
        }
        const body = strategy
          ? { product_id: strategy.product.productId, quantity: 1 } satisfies V2CreateOrderRequest
          : buildCreateOrderBody(options);
        config.logger?.info("SMSCode 准备购买手机号", {
          countryId: options.countryId ?? null,
          platformId: options.platformId ?? null,
          productId: body.product_id ?? null,
          catalogProductId: body.catalog_product_id ?? null,
          operatorId: body.operator_id ?? null,
          minPrice: body.min_price ?? null,
          maxPrice: body.max_price ?? null,
          policy: body.policy ?? "cheapest",
          selectionReason: strategy?.selection.reason ?? null,
          selectedProductId: strategy?.product.productId ?? null,
          selectedPriceUsd: strategy?.product.priceUsd ?? null,
          noOfferAttempt: strategy ? attempt : null,
        });
        try {
          const result = await client.orders.create(body);
          const order = result.orders[0];
          if (!order) {
            throw new Error("SMSCode 创建订单成功但未返回号码");
          }
          const activation = normalizeActivation(order);
          const tracked = buildTrackedProduct(options, order, strategy);
          if (tracked) {
            trackedProducts.set(activation.activationId, tracked);
            config.logger?.info("SMSCode 手机号购买成功，记录产品段", {
              activationId: activation.activationId,
              productId: tracked.product.productId,
              catalogProductId: tracked.product.catalogProductId,
              priceUsd: tracked.product.priceUsd,
              selectionReason: strategy?.selection.reason ?? null,
              strategyScope: buildSmsCodeProductStrategyScopeKey(tracked.scope),
            });
          }
          return activation;
        } catch (error) {
          if (!isSmsCodeNoOfferError(error) || !strategy) {
            throw error;
          }

          const observedAt = new Date();
          const noOffer = await config.productStrategyStore?.recordNoOffer(
            strategy.scope,
            strategy.product,
            observedAt,
            SMSCODE_NO_OFFER_BACKOFF_MS,
          );
          lastNoOfferRetryAt = noOffer?.cooldownUntil
            ?? new Date(observedAt.getTime() + SMSCODE_NO_OFFER_BACKOFF_MS);
          noOfferProductIds.add(strategy.product.productId);
          if (strategy.selection.reason === "configured") {
            config.logger?.warn("SMSCode 精确产品下单时无可购号码，停止改试其他产品段", {
              productId: strategy.product.productId,
              catalogProductId: strategy.product.catalogProductId,
              priceUsd: strategy.product.priceUsd,
              retryAt: lastNoOfferRetryAt.toISOString(),
              strategyScope: buildSmsCodeProductStrategyScopeKey(strategy.scope),
            });
            throw new SmsCodeProductNoOfferBackoffError(lastNoOfferRetryAt);
          }
          config.logger?.warn("SMSCode 产品段下单时无可购号码，短暂退避并改试其他段", {
            productId: strategy.product.productId,
            catalogProductId: strategy.product.catalogProductId,
            priceUsd: strategy.product.priceUsd,
            noOfferAttempt: attempt,
            maxNoOfferProductAttempts: SMSCODE_MAX_NO_OFFER_PRODUCT_ATTEMPTS,
            retryAt: lastNoOfferRetryAt.toISOString(),
            strategyScope: buildSmsCodeProductStrategyScopeKey(strategy.scope),
          });
          if (attempt >= SMSCODE_MAX_NO_OFFER_PRODUCT_ATTEMPTS) {
            throw new SmsCodeProductNoOfferBackoffError(lastNoOfferRetryAt);
          }
        }
      }

      throw new SmsCodeProductNoOfferBackoffError(lastNoOfferRetryAt ?? new Date(
        Date.now() + SMSCODE_NO_OFFER_BACKOFF_MS,
      ));
    },

    async restoreActivation(activation: Pick<SmsActivation, "activationId" | "phoneNumber">): Promise<SmsCodeGgActivation | null> {
      const activationId = normalizeActivationId(activation.activationId);
      if (ignoredActivationIds.has(activationId)) {
        return null;
      }
      try {
        const order = await provider.getActivationStatus(activationId);
        if (!SMSCODE_ACTIVE_STATUSES.has(String(order.status ?? "").toUpperCase())) {
          return null;
        }
        const activation = {
          ...normalizeActivation(order),
          reusedExisting: true,
          requiresAnotherSms: true,
        };
        const tracked = buildTrackedProduct(config.defaultRequestOptions ?? {}, order, null);
        if (tracked) {
          trackedProducts.set(activation.activationId, tracked);
        }
        return activation;
      } catch (error) {
        if (error instanceof NotFoundError) {
          return null;
        }
        throw error;
      }
    },

    async requestAnotherSms(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      const orderId = toOrderId(normalizedActivationId);
      const order = await client.orders.get(orderId);
      if (!order.can_resend) {
        throw new Error(`SMSCode 当前订单不可重发短信: activationId=${normalizedActivationId}`);
      }
      await client.orders.resend(orderId);
      resendBaselines.set(normalizedActivationId, buildResendBaseline(order));
      return "resent";
    },

    async completeActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      resendBaselines.delete(normalizedActivationId);
      const result = await client.orders.finish(toOrderId(normalizedActivationId));
      trackedProducts.delete(normalizedActivationId);
      productOutcomes.delete(normalizedActivationId);
      return String(result.status ?? "COMPLETED");
    },

    ignoreActivation(activationId: string | number): void {
      ignoredActivationIds.add(normalizeActivationId(activationId));
    },

    async cancelAndWithdraw(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      const orderId = toOrderId(normalizedActivationId);
      const order = await client.orders.get(orderId);
      if (!order.can_cancel) {
        throw new Error(`SMSCode 当前订单不可取消: activationId=${normalizedActivationId}`);
      }
      ignoredActivationIds.add(normalizedActivationId);
      resendBaselines.delete(normalizedActivationId);
      const result = await client.orders.cancel(orderId);
      trackedProducts.delete(normalizedActivationId);
      productOutcomes.delete(normalizedActivationId);
      return String(result.status ?? "CANCELED");
    },

    async cancelActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      try {
        return await provider.cancelAndWithdraw(normalizedActivationId);
      } catch (error) {
        ignoredActivationIds.delete(normalizedActivationId);
        throw error;
      }
    },

    handleBackgroundCancelResult(event): void {
      if (event.error) {
        config.logger?.warn("SMSCode 后台取消 activation 失败，保留本地忽略避免继续复用", {
          activationId: event.activationId,
          reason: event.reason,
          message: event.error instanceof Error ? event.error.message : String(event.error),
        });
        return;
      }
      config.logger?.info("SMSCode 后台取消 activation 完成", {
        activationId: event.activationId,
        reason: event.reason,
        result: event.result ?? "",
      });
    },

    async getActivationStatus(activationId: string | number): Promise<OrderV2> {
      return client.orders.get(toOrderId(activationId));
    },

    async waitForVerificationCode(
      activationId: string | number,
      options: SmsWaitForCodeOptions = {},
    ): Promise<SmsCodeGgVerificationCode> {
      const normalizedActivationId = normalizeActivationId(activationId);
      const orderId = toOrderId(normalizedActivationId);
      const pollAttempts = resolvePollAttempts(config, options);
      const pollIntervalMs = resolvePollIntervalMs(config, options);
      const waitTimeoutMs = Number(options.waitTimeoutMs);
      const deadline = Date.now() + (Number.isFinite(waitTimeoutMs) && waitTimeoutMs > 0
        ? Math.floor(waitTimeoutMs)
        : pollAttempts * pollIntervalMs);
      const resendIntervalMs = Math.max(1, Math.floor(Number(options.resendIntervalMs) || SMSCODE_RESEND_INTERVAL_MS));
      const maxResendAttempts = Math.max(0, Math.floor(Number(options.maxResendAttempts ?? SMSCODE_MAX_RESEND_ATTEMPTS)));
      let resendAttempts = 0;
      let immediateResendPending = Boolean(options.resendImmediately);
      let nextResendAt = Date.now() + (immediateResendPending ? 0 : resendIntervalMs);
      let baseline = resendBaselines.get(normalizedActivationId);

      config.logger?.wait?.("短信验证码等待已开始", {
        provider: "smscode",
        activationId: normalizedActivationId,
        pollAttempts,
        pollIntervalMs,
        productId: trackedProducts.get(normalizedActivationId)?.product.productId ?? null,
        catalogProductId: trackedProducts.get(normalizedActivationId)?.product.catalogProductId ?? null,
        priceUsd: trackedProducts.get(normalizedActivationId)?.product.priceUsd ?? null,
      });

      while (Date.now() < deadline) {
        await options.assertNotStopped?.();
        const now = Date.now();
        if ((immediateResendPending || now >= nextResendAt) && resendAttempts < maxResendAttempts) {
          const shouldRunResendAction = !immediateResendPending || !options.suppressImmediateResendAction;
          resendAttempts += 1;
          immediateResendPending = false;
          try {
            await provider.requestAnotherSms(normalizedActivationId);
            baseline = resendBaselines.get(normalizedActivationId);
            if (shouldRunResendAction) {
              await options.resendAction?.();
            }
          } catch (error) {
            config.logger?.warn("SMSCode 请求下一条短信失败，继续等待验证码", {
              activationId: normalizedActivationId,
              attempt: resendAttempts,
              message: error instanceof Error ? error.message : String(error),
            });
          }
          nextResendAt = now + resendIntervalMs;
        }

        const nextBoundary = resendAttempts < maxResendAttempts ? nextResendAt : deadline;
        const timeoutMs = Math.max(1, Math.min(deadline, nextBoundary) - Date.now());
        try {
          const result = await client.orders.waitForOtp(orderId, {
            timeoutMs,
            pollIntervalMs,
            ...(baseline?.code ? { afterCode: baseline.code } : {}),
            ...(baseline?.revision !== undefined ? { afterRevision: baseline.revision } : {}),
            sleep: (ms) => sleepWithStopCheck(ms, options.assertNotStopped),
          });
          await recordProductOutcome(
            normalizedActivationId,
            "success",
            result.order,
          );
          return {
            code: result.otpCode,
            source: "smscode",
            text: String(result.order.otp_message ?? "").trim() || undefined,
            receivedAt: parseDate(result.order.otp_received_at),
            rawStatus: result.order,
          };
        } catch (error) {
          if (!(error instanceof OtpTimeoutError)) {
            throw error;
          }
          if (Date.now() >= deadline || resendAttempts >= maxResendAttempts) {
            await recordProductOutcome(normalizedActivationId, "timeout");
            throw new SmsVerificationCodeTimeoutError(
              `SMSCode 长时间未收到验证码: activationId=${normalizedActivationId}`,
              normalizedActivationId,
            );
          }
        }
      }

      await recordProductOutcome(normalizedActivationId, "timeout");
      throw new SmsVerificationCodeTimeoutError(
        `SMSCode 长时间未收到验证码: activationId=${normalizedActivationId}`,
        normalizedActivationId,
      );
    },
  };

  return provider;
}
