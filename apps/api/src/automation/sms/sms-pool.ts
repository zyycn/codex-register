import {
  Agent,
  ProxyAgent,
  fetch as undiciFetch,
  type Dispatcher,
  type RequestInit as UndiciRequestInit,
  type Response as UndiciResponse,
} from "undici";

import type { RunLogger } from "../automation.types";
import { SmsCodeSendNotStartedError, SmsResendCooldownError, type SmsActivation, type SmsProvider, type SmsVerificationCode, type SmsWaitForCodeOptions } from "./provider";
import {
  SMS_POOL_LOCAL_COUNTRIES,
  getSmsPoolLocalCountryById,
  getSmsPoolLocalCountryByShortName,
  normalizeSmsPoolShortName,
  type SmsPoolLocalCountry,
} from "./sms-pool-countries";

const SMS_POOL_DEFAULT_BASE_URL = "https://api.smspool.net";
const SMS_POOL_DEFAULT_SERVICE = "671";
const SMS_POOL_DEFAULT_COUNTRY = 1;
const SMS_POOL_DEFAULT_POLL_ATTEMPTS = 48;
const SMS_POOL_DEFAULT_POLL_INTERVAL_MS = 5000;
const SMS_POOL_NUMBER_RETRY_TIMEOUT_MS = 2 * 60 * 1000;
const SMS_POOL_NUMBER_RETRY_INTERVAL_MS = 5000;
const SMS_POOL_REQUEST_TIMEOUT_MS = 15000;
const SMS_POOL_REQUEST_RETRY_ATTEMPTS = 6;
const SMS_POOL_REQUEST_RETRY_BASE_DELAY_MS = 1000;
const SMS_POOL_REQUEST_RETRY_MAX_DELAY_MS = 10000;
const SMS_POOL_RESEND_INTERVAL_MS = 60 * 1000;
const SMS_POOL_MAX_RESEND_ATTEMPTS = 3;
const SMS_POOL_CODE_PATTERN = /(?<!\d)(\d{4,8})(?!\d)/;
const SMS_POOL_RESEND_RETRY_SECONDS_PATTERN = /try again later in\s+(\d+)\s+seconds?/i;
const SMS_POOL_ACTIVE_RECONCILE_INTERVAL_MS = 30 * 1000;
const SMS_POOL_SEND_NOT_STARTED_PENDING_MS = 45 * 1000;

export interface SmsPoolProviderConfig {
  apiKey: string;
  baseUrl?: string;
  proxyUrl?: string;
  pollAttempts?: number;
  pollIntervalMs?: number;
  defaultRequestOptions?: SmsPoolNumberRequestOptions;
  defaultWaitForCodeOptions?: SmsPoolWaitForCodeOptions;
  ignoredActivationIds?: Set<string>;
  logger?: RunLogger;
}

export interface SmsPoolNumberRequestOptions {
  service: string | number;
  country: string | number;
  pool?: string | number;
  preferredPhoneNumber?: string;
  maxPrice?: number;
  pricingOption?: number;
}

export interface SmsPoolAvailability {
  available: boolean;
  availableCount: number;
  price?: number;
}

interface SmsPoolActivation extends SmsActivation {
  activationId: string;
  phoneNumber: string;
  expiry?: number;
  expiresAt?: Date;
  countryName?: string;
  serviceName?: string;
  pool?: string | number;
  cost?: number;
}

interface SmsPoolVerificationCode extends SmsVerificationCode {
  code: string;
  source: "sms" | "status";
  text?: string;
  rawStatus: unknown;
}

interface SmsPoolWaitForCodeOptions extends SmsWaitForCodeOptions {
  completeOnCode?: boolean;
  pollAttempts?: number;
  pollIntervalMs?: number;
  resendIntervalMs?: number;
  maxResendAttempts?: number;
}

export interface SmsPoolProvider extends SmsProvider<
  SmsPoolActivation,
  SmsPoolVerificationCode
> {
  setLogger(logger?: RunLogger): void;
  requestActivation(): Promise<SmsPoolActivation>;
  requestPhoneNumber(options: SmsPoolNumberRequestOptions): Promise<SmsPoolActivation>;
  getActivationStatus(activationId: string | number): Promise<SmsPoolCheckPayload>;
  getBalance(): Promise<number | null>;
}

export interface SmsPoolCountryOption {
  id: number;
  chn: string;
  eng: string;
  rus: string;
  name: string;
  shortName: string;
  cc: string;
  region: string;
  visible: boolean;
  retry: boolean;
  disabled: boolean;
}

export interface SmsPoolServiceOption {
  id: number;
  name: string;
  favourite: boolean;
  disabled: boolean;
}

export interface SmsPoolPoolOption {
  id: number;
  name: string;
  disabled: boolean;
}

class SmsPoolApiError extends Error {
  readonly endpoint: string;
  readonly httpStatus?: number;
  readonly payload?: unknown;
  readonly originalCause?: unknown;

  constructor(
    endpoint: string,
    message: string,
    options: { httpStatus?: number; payload?: unknown; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "SmsPoolApiError";
    this.endpoint = endpoint;
    this.httpStatus = options.httpStatus;
    this.payload = options.payload;
    this.originalCause = options.cause;
  }
}

interface SmsPoolPurchasePayload {
  success?: number | string | boolean;
  number?: string | number;
  phonenumber?: string | number;
  cc?: string | number;
  order_id?: string | number;
  orderid?: string | number;
  country?: string;
  service?: string;
  pool?: string | number;
  expires_in?: string | number;
  expiration?: string | number;
  message?: string;
  cost?: string | number;
  current_balance?: string | number;
}

interface SmsPoolCheckPayload {
  status?: string | number;
  sms?: string | number;
  full_sms?: string;
  code?: string | number;
  message?: string;
  success?: number | string | boolean;
  errors?: SmsPoolErrorItem[];
}

interface SmsPoolActiveOrderPayload {
  timestamp?: string;
  order_code?: string | number;
  orderid?: string | number;
  order_id?: string | number;
  phonenumber?: string | number;
  number?: string | number;
  code?: string | number;
  full_code?: string;
  full_sms?: string;
  short_name?: string;
  service?: string;
  status?: string;
  expiry?: string | number;
  time_left?: string | number;
  country?: string;
  pool?: string | number;
}

interface SmsPoolErrorItem {
  message?: string;
  param?: string;
  description?: string;
}

type SmsPoolRequestBody = Record<string, string | number | boolean | undefined | null>;

type SmsPoolDeliveredCodeSnapshot = {
  code: string;
  text: string;
};

function ensureApiKeyConfigured(config: Pick<SmsPoolProviderConfig, "apiKey">): string {
  const apiKey = String(config.apiKey ?? "").trim();
  if (!apiKey) {
    throw new Error("SMSPool apiKey 未配置");
  }
  return apiKey;
}

function ensureDefaultRequestOptionsConfigured(config: SmsPoolProviderConfig): SmsPoolNumberRequestOptions {
  if (!config.defaultRequestOptions) {
    throw new Error("SMSPool defaultRequestOptions 未配置，无法申请手机号");
  }
  return config.defaultRequestOptions;
}

function normalizeBaseUrl(config: Pick<SmsPoolProviderConfig, "baseUrl">): string {
  const baseUrl = String(config.baseUrl ?? SMS_POOL_DEFAULT_BASE_URL).trim();
  if (!baseUrl) {
    throw new Error("SMSPool baseUrl 未配置");
  }
  return baseUrl.replace(/\/+$/, "");
}

function buildDispatcher(config: SmsPoolProviderConfig): Dispatcher {
  const proxyUrl = String(config.proxyUrl ?? "").trim();
  return proxyUrl
    ? new ProxyAgent({
      uri: proxyUrl,
      requestTls: { rejectUnauthorized: false },
    })
    : new Agent({
      connect: { rejectUnauthorized: false },
    });
}

function ensureServiceConfigured(options: Pick<SmsPoolNumberRequestOptions, "service">): string {
  const service = String(options.service ?? "").trim();
  if (!service) {
    throw new Error("SMSPool service 未配置");
  }
  return service;
}

function ensureCountryConfigured(options: Pick<SmsPoolNumberRequestOptions, "country">): string {
  const country = String(options.country ?? "").trim();
  if (!country) {
    throw new Error("SMSPool country 未配置");
  }
  return country;
}

function normalizeActivationId(activationId: string | number): string {
  const normalized = String(activationId ?? "").trim();
  if (!normalized) {
    throw new Error("SMSPool activationId 不能为空");
  }
  return normalized;
}

function normalizePool(pool: unknown): string | undefined {
  const normalized = String(pool ?? "").trim();
  return normalized || undefined;
}

function normalizeComparableText(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeComparableDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function normalizePreferredPhoneNumber(value: unknown): string | undefined {
  const normalized = normalizeComparableDigits(value);
  return normalized || undefined;
}

function isSmsPoolActiveOrderServiceCompatible(service: string, requestedService: string): boolean {
  if (!service) {
    return true;
  }
  if (service === requestedService || service.includes(requestedService)) {
    return true;
  }
  const requestedServiceDigits = normalizeComparableDigits(requestedService);
  if (!requestedServiceDigits) {
    return false;
  }
  const serviceDigits = normalizeComparableDigits(service);
  return serviceDigits ? serviceDigits === requestedServiceDigits : true;
}

function isSmsPoolActiveOrderCountryCompatible(order: SmsPoolActiveOrderPayload, requestedCountry: string | number): boolean {
  const requestedMeta = getSmsPoolCountryMetaByRequestCountry(requestedCountry);
  if (!requestedMeta) {
    return true;
  }
  const orderMeta = getSmsPoolCountryMetaByPayload(order);
  if (orderMeta) {
    return orderMeta.id === requestedMeta.id;
  }
  const phoneNumber = normalizeActiveOrderPhoneNumber(order, requestedMeta);
  return normalizeComparableDigits(phoneNumber).startsWith(requestedMeta.cc);
}

function getSmsPoolActiveOrderId(order: SmsPoolActiveOrderPayload): string {
  return String(order.order_code ?? order.order_id ?? order.orderid ?? "").trim();
}

function getSmsPoolActiveOrderStatus(order: SmsPoolActiveOrderPayload): string {
  return String(order.status ?? "").trim().toLowerCase();
}

function isSmsPoolActiveOrderExpired(order: SmsPoolActiveOrderPayload): boolean {
  const timeLeft = parseOptionalNumber(order.time_left);
  if (timeLeft != null && timeLeft <= 0) {
    return true;
  }
  const expiresAt = parseSmsPoolExpiry(order.expiry);
  return Boolean(expiresAt && Date.now() >= expiresAt.getTime());
}

function isSmsPoolCompletedActiveOrder(order: SmsPoolActiveOrderPayload): boolean {
  return ["completed", "complete"].includes(getSmsPoolActiveOrderStatus(order));
}

function isSmsPoolRestorableActiveOrderExpired(order: SmsPoolActiveOrderPayload): boolean {
  if (isSmsPoolCompletedActiveOrder(order)) {
    return false;
  }
  return isSmsPoolActiveOrderExpired(order);
}

function isSmsPoolReusableActiveOrderStatus(status: string, allowCompleted: boolean): boolean {
  if (!status) {
    return true;
  }
  if (["pending", "waiting", "active", "0"].includes(status)) {
    return true;
  }
  if (status.startsWith("resend")) {
    return true;
  }
  return allowCompleted && ["completed", "complete"].includes(status);
}

function isSmsPoolActiveOrderPhoneCompatible(order: SmsPoolActiveOrderPayload, phoneNumber: string): boolean {
  const expected = normalizeComparableDigits(phoneNumber);
  const actual = normalizeComparableDigits(normalizeActiveOrderPhoneNumber(order));
  if (!expected || !actual) {
    return true;
  }
  return expected === actual;
}

function isSmsPoolActiveOrderPreferredPhoneCompatible(
  order: SmsPoolActiveOrderPayload,
  preferredPhoneNumber: unknown,
  requestedCountry: string | number,
): boolean {
  const expected = normalizePreferredPhoneNumber(preferredPhoneNumber);
  if (!expected) {
    return true;
  }
  const countryMeta = getSmsPoolCountryMetaByRequestCountry(requestedCountry);
  const actual = normalizeComparableDigits(normalizeActiveOrderPhoneNumber(order, countryMeta));
  return actual === expected;
}

function resolveMaxPrice(options: SmsPoolNumberRequestOptions): number | undefined {
  const maxPrice = Number(options.maxPrice);
  return Number.isFinite(maxPrice) && maxPrice >= 0 ? maxPrice : undefined;
}

function resolvePricingOption(options: SmsPoolNumberRequestOptions): number {
  const parsed = Math.round(Number(options.pricingOption));
  return parsed === 0 ? 0 : 1;
}

function parseOptionalNumber(value: unknown): number | undefined {
  if (value == null || value === "") {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseOptionalInteger(value: unknown): number | undefined {
  if (value == null || value === "") {
    return undefined;
  }
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseOptionalBoolean(value: unknown): boolean | undefined {
  if (value == null) {
    return undefined;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no"].includes(normalized)) {
    return false;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isSuccessValue(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value === 1;
  }
  const normalized = String(value).trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "success";
}

function formatPayload(payload: unknown): string {
  if (typeof payload === "string") {
    return payload;
  }
  if (isRecord(payload) && Array.isArray(payload.errors)) {
    const details = payload.errors
      .map((item: SmsPoolErrorItem) => [item.param, item.message, item.description].filter(Boolean).join(": "))
      .filter(Boolean)
      .join("; ");
    if (details) {
      return details;
    }
  }
  if (isRecord(payload) && payload.message) {
    return String(payload.message);
  }
  try {
    return JSON.stringify(payload);
  } catch {
    return String(payload);
  }
}

function createApiError(endpoint: string, payload: unknown, httpStatus?: number): SmsPoolApiError {
  return new SmsPoolApiError(
    endpoint,
    `SMSPool ${endpoint} 请求失败: ${formatPayload(payload)}`,
    { httpStatus, payload },
  );
}

function createTransportError(endpoint: string, input: string | URL, error: unknown): SmsPoolApiError {
  const url = new URL(String(input));
  const causeMessage = error instanceof Error && error.message
    ? error.message
    : String(error || "unknown transport error");
  return new SmsPoolApiError(
    endpoint,
    `SMSPool ${endpoint} 网络请求失败: ${causeMessage}; url=${url.toString()}`,
    {
      payload: {
        reason: "transport_error",
        message: causeMessage,
        url: url.toString(),
      },
      cause: error,
    },
  );
}

async function smsPoolFetch(
  config: SmsPoolProviderConfig,
  endpoint: string,
  input: string | URL,
  init: UndiciRequestInit = {},
) {
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => {
    timeoutController.abort();
  }, SMS_POOL_REQUEST_TIMEOUT_MS);
  timeout.unref?.();

  try {
    return await undiciFetch(input, {
      ...init,
      dispatcher: buildDispatcher(config),
      signal: init.signal ?? timeoutController.signal,
    } satisfies UndiciRequestInit);
  } catch (error) {
    throw createTransportError(
      endpoint,
      input,
      timeoutController.signal.aborted
        ? new Error(`request timeout after ${SMS_POOL_REQUEST_TIMEOUT_MS}ms`)
        : error,
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function readResponseBody(response: UndiciResponse): Promise<unknown> {
  const text = (await response.text()).trim();
  if (!text) {
    return "";
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function appendSearchParamValue(searchParams: URLSearchParams, key: string, value: unknown): void {
  if (value == null) {
    return;
  }
  const normalized = typeof value === "boolean" ? (value ? "1" : "0") : String(value).trim();
  if (!normalized) {
    return;
  }
  searchParams.set(key, normalized);
}

async function requestSmsPoolApi(
  config: SmsPoolProviderConfig,
  endpoint: string,
  bodyValues: SmsPoolRequestBody = {},
): Promise<unknown> {
  const url = new URL(`${normalizeBaseUrl(config)}${endpoint}`);
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(bodyValues)) {
    appendSearchParamValue(body, key, value);
  }

  for (let attempt = 1; attempt <= SMS_POOL_REQUEST_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const response = await smsPoolFetch(config, endpoint, url, {
        method: "POST",
        body,
        headers: {
          Accept: "application/json, text/plain;q=0.9, */*;q=0.8",
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });
      const payload = await readResponseBody(response);
      if (!response.ok) {
        throw createApiError(endpoint, payload, response.status);
      }
      if (isSmsPoolFailurePayload(payload)) {
        throw createApiError(endpoint, payload, response.status);
      }
      return payload;
    } catch (error) {
      if (!isRetryableSmsPoolApiError(error) || attempt >= SMS_POOL_REQUEST_RETRY_ATTEMPTS) {
        throw error;
      }
      const delayMs = resolveSmsPoolRequestRetryDelayMs(attempt);
      config.logger?.warn("SMSPool 请求失败，准备重试", {
        endpoint,
        attempt,
        maxAttempts: SMS_POOL_REQUEST_RETRY_ATTEMPTS,
        delayMs,
        message: formatSmsPoolError(error),
      });
      await delay(delayMs);
    }
  }

  throw new Error(`SMSPool ${endpoint} 请求失败: retry exhausted`);
}

async function requestSmsPoolPublicApi(
  config: Pick<SmsPoolProviderConfig, "baseUrl" | "proxyUrl" | "logger">,
  endpoint: string,
  query: Record<string, unknown> = {},
): Promise<unknown> {
  const resolvedConfig = config as SmsPoolProviderConfig;
  const url = new URL(`${normalizeBaseUrl(resolvedConfig)}${endpoint}`);
  for (const [key, value] of Object.entries(query)) {
    appendSearchParamValue(url.searchParams, key, value);
  }
  const response = await smsPoolFetch(resolvedConfig, endpoint, url, {
    method: "GET",
    headers: {
      Accept: "application/json, text/plain;q=0.9, */*;q=0.8",
    },
  });
  const payload = await readResponseBody(response);
  if (!response.ok) {
    throw createApiError(endpoint, payload, response.status);
  }
  if (isSmsPoolFailurePayload(payload)) {
    throw createApiError(endpoint, payload, response.status);
  }
  return payload;
}

function isSmsPoolFailurePayload(payload: unknown): boolean {
  if (typeof payload === "string") {
    const normalized = payload.trim();
    return normalized.startsWith("ERROR")
      || normalized.startsWith("NO_")
      || normalized.startsWith("BAD_")
      || normalized.startsWith("INVALID_");
  }
  if (!isRecord(payload)) {
    return false;
  }
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    return true;
  }
  if (payload.success !== undefined && !isSuccessValue(payload.success)) {
    return true;
  }
  return false;
}

function isRetryableSmsPoolApiError(error: unknown): error is SmsPoolApiError {
  if (!(error instanceof SmsPoolApiError)) {
    return false;
  }
  if (isSmsPoolResendUnavailableError(error)) {
    return false;
  }
  const status = error.httpStatus ?? 0;
  if (status === 429 || status >= 500) {
    return true;
  }
  const message = error.message.toLowerCase();
  return message.includes("timeout")
    || message.includes("network")
    || message.includes("abort")
    || message.includes("fetch failed")
    || message.includes("econnreset")
    || message.includes("temporarily");
}

function isSmsPoolResendUnavailableError(error: unknown): boolean {
  if (!(error instanceof SmsPoolApiError)) {
    return false;
  }
  if (error.endpoint !== "/sms/resend") {
    return false;
  }
  const message = formatPayload(error.payload).toLowerCase();
  return message.includes("phonenumber is not available")
    && message.includes("try again later");
}

function parseSmsPoolResendRetryAfterSeconds(error: unknown): number | null {
  if (!(error instanceof SmsPoolApiError) || error.endpoint !== "/sms/resend") {
    return null;
  }
  const message = formatPayload(error.payload);
  const match = SMS_POOL_RESEND_RETRY_SECONDS_PATTERN.exec(message);
  if (!match) {
    return null;
  }
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : null;
}

function isNoNumbersError(error: unknown): boolean {
  if (!(error instanceof SmsPoolApiError)) {
    return false;
  }
  const message = formatPayload(error.payload).toLowerCase();
  return message.includes("no numbers")
    || message.includes("no number")
    || message.includes("not found")
    || message.includes("out of stock")
    || message.includes("unavailable");
}

function formatSmsPoolError(error: unknown): string {
  if (error instanceof SmsPoolApiError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function resolveSmsPoolRequestRetryDelayMs(attempt: number): number {
  const retryIndex = Math.max(0, attempt - 1);
  const delayMs = SMS_POOL_REQUEST_RETRY_BASE_DELAY_MS * (2 ** retryIndex);
  return Math.min(delayMs, SMS_POOL_REQUEST_RETRY_MAX_DELAY_MS);
}

function createNoNumbersTimeoutError(payload: unknown): SmsPoolApiError {
  return new SmsPoolApiError(
    "/purchase/sms",
    `SMSPool 取号超时: ${SMS_POOL_NUMBER_RETRY_TIMEOUT_MS / 1000} 秒内仍无号码: ${formatPayload(payload)}`,
    { payload },
  );
}

function createPriceExceededError(options: SmsPoolNumberRequestOptions, price: number, maxPrice: number): SmsPoolApiError {
  return new SmsPoolApiError(
    "/request/price",
    `SMSPool 当前价格超过最高单价: service=${ensureServiceConfigured(options)} country=${ensureCountryConfigured(options)} pool=${normalizePool(options.pool) ?? ""} price=${price} maxPrice=${maxPrice}`,
    {
      payload: {
        service: ensureServiceConfigured(options),
        country: ensureCountryConfigured(options),
        pool: normalizePool(options.pool) ?? null,
        price,
        maxPrice,
      },
    },
  );
}

function extractPrice(payload: unknown): number | undefined {
  if (!isRecord(payload)) {
    return undefined;
  }
  return parseOptionalNumber(payload.price)
    ?? parseOptionalNumber(payload.high_price)
    ?? parseOptionalNumber(payload.cost);
}

function extractSmsPoolStockAmount(payload: unknown): number {
  if (typeof payload === "number") {
    return Number.isFinite(payload) && payload > 0 ? payload : 0;
  }
  if (typeof payload === "string") {
    const parsed = Number(payload);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  if (Array.isArray(payload)) {
    return payload.reduce((sum, item) => sum + extractSmsPoolStockAmount(item), 0);
  }
  if (!isRecord(payload)) {
    return 0;
  }

  const directAmount = parseOptionalNumber(payload.amount)
    ?? parseOptionalNumber(payload.stock)
    ?? parseOptionalNumber(payload.quantity)
    ?? parseOptionalNumber(payload.count)
    ?? parseOptionalNumber(payload.available);
  if (directAmount != null) {
    return Math.max(0, directAmount);
  }

  return Object.entries(payload).reduce((sum, [key, value]) => {
    if (["success", "status", "message", "price", "high_price", "cost", "balance"].includes(key)) {
      return sum;
    }
    return sum + extractSmsPoolStockAmount(value);
  }, 0);
}

async function assertPriceWithinLimit(
  config: SmsPoolProviderConfig,
  options: SmsPoolNumberRequestOptions,
): Promise<void> {
  const maxPrice = resolveMaxPrice(options);
  if (maxPrice == null) {
    return;
  }

  const payload = await fetchSmsPoolPrice(config, options);
  const price = extractPrice(payload);
  if (price == null) {
    throw createApiError("/request/price", payload);
  }
  if (price > maxPrice) {
    throw createPriceExceededError(options, price, maxPrice);
  }
  config.logger?.info("SMSPool 当前价格已确认", {
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
    pool: normalizePool(options.pool) ?? null,
    preferredPhoneNumber: normalizePreferredPhoneNumber(options.preferredPhoneNumber) ?? null,
    price,
    maxPrice,
  });
}

export async function getSmsPoolAvailability(
  config: Pick<SmsPoolProviderConfig, "apiKey" | "baseUrl" | "proxyUrl" | "logger">,
  options: SmsPoolNumberRequestOptions,
): Promise<SmsPoolAvailability> {
  const providerConfig = config as SmsPoolProviderConfig;
  const pricePayload = await fetchSmsPoolPrice(providerConfig, options);
  const price = extractPrice(pricePayload);
  const maxPrice = resolveMaxPrice(options);
  if (price == null) {
    throw createApiError("/request/price", pricePayload);
  }
  if (maxPrice != null && price > maxPrice) {
    throw createPriceExceededError(options, price, maxPrice);
  }

  const stockPayload = await requestSmsPoolApi(providerConfig, "/sms/stock", {
    key: ensureApiKeyConfigured(providerConfig),
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
    pool: normalizePool(options.pool),
  });
  const availableCount = extractSmsPoolStockAmount(stockPayload);
  return {
    available: availableCount > 0,
    availableCount,
    price,
  };
}

async function fetchSmsPoolPrice(
  config: SmsPoolProviderConfig,
  options: SmsPoolNumberRequestOptions,
): Promise<unknown> {
  return requestSmsPoolApi(config, "/request/price", {
    key: ensureApiKeyConfigured(config),
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
  });
}

function normalizePurchasePayload(payload: unknown, countryMeta: SmsPoolLocalCountry | null = null): SmsPoolActivation {
  if (!isRecord(payload)) {
    throw new Error(`SMSPool /purchase/sms 返回格式异常: ${formatPayload(payload)}`);
  }
  const raw = payload as SmsPoolPurchasePayload;
  const activationId = String(raw.order_id ?? raw.orderid ?? "").trim();
  const phoneNumber = normalizePhoneNumber(raw, countryMeta);
  if (!activationId || !phoneNumber) {
    throw new Error(`SMSPool /purchase/sms 返回缺少 order_id 或 number: ${formatPayload(payload)}`);
  }
  const absoluteExpiry = parseSmsPoolExpirySeconds(raw.expiration);
  const expiresAt = absoluteExpiry != null
    ? new Date(absoluteExpiry * 1000)
    : parseSmsPoolRelativeExpiry(raw.expires_in);
  return applySmsPoolCountryMeta({
    activationId,
    phoneNumber,
    expiry: absoluteExpiry ?? getSmsPoolExpirySecondsFromDate(expiresAt),
    activationTime: new Date(),
    expiresAt,
    canRequestAnotherSms: true,
    countryName: String(raw.country ?? "").trim() || undefined,
    serviceName: String(raw.service ?? "").trim() || undefined,
    pool: raw.pool,
    cost: parseOptionalNumber(raw.cost),
  }, countryMeta);
}

function normalizeActiveOrderPayload(
  payload: SmsPoolActiveOrderPayload,
  countryMeta: SmsPoolLocalCountry | null = null,
): SmsPoolActivation | null {
  const activationId = String(payload.order_code ?? payload.order_id ?? payload.orderid ?? "").trim();
  const resolvedCountryMeta = countryMeta ?? getSmsPoolCountryMetaByPayload(payload);
  const phoneNumber = normalizeActiveOrderPhoneNumber(payload, resolvedCountryMeta);
  if (!activationId || !phoneNumber) {
    return null;
  }
  const expiry = parseSmsPoolExpirySeconds(payload.expiry);
  const activationTime = parseSmsPoolDate(payload.timestamp);
  const status = getSmsPoolActiveOrderStatus(payload);
  const requiresAnotherSms = ["completed", "complete"].includes(status);
  return applySmsPoolCountryMeta({
    activationId,
    phoneNumber,
    expiry,
    activationTime: activationTime && activationTime.getTime() <= Date.now()
      ? activationTime
      : new Date(),
    expiresAt: expiry != null ? new Date(expiry * 1000) : undefined,
    canRequestAnotherSms: true,
    reusedExisting: true,
    requiresAnotherSms,
    countryName: String(payload.country ?? payload.short_name ?? "").trim() || undefined,
    serviceName: String(payload.service ?? "").trim() || undefined,
    pool: payload.pool,
  }, resolvedCountryMeta);
}

function normalizePhoneNumber(
  payload: SmsPoolPurchasePayload,
  countryMeta: SmsPoolLocalCountry | null = null,
): string {
  return normalizeSmsPoolPhoneNumber(payload, countryMeta);
}

function normalizeSmsPoolPhoneNumber(
  payload: { phonenumber?: unknown; number?: unknown; cc?: unknown },
  countryMeta: SmsPoolLocalCountry | null = null,
): string {
  const phoneNumber = String(payload.phonenumber ?? "").replace(/^\+/, "").trim();
  const countryCode = String(countryMeta?.cc ?? payload.cc ?? "").replace(/^\+/, "").trim();
  if (phoneNumber && (!countryCode || phoneNumber.startsWith(countryCode))) {
    return phoneNumber;
  }
  const localNumber = String(payload.number ?? phoneNumber ?? "").replace(/^\+/, "").trim();
  if (countryCode && localNumber) {
    if (localNumber.startsWith(countryCode) && localNumber.length > countryCode.length + 8) {
      return localNumber;
    }
    return `${countryCode}${localNumber}`.trim();
  }
  return localNumber;
}

function getSmsPoolCountryMetaByRequestCountry(country: string | number): SmsPoolLocalCountry | null {
  return getSmsPoolLocalCountryById(country);
}

function getSmsPoolCountryMetaByPayload(payload: {
  short_name?: unknown;
  country?: unknown;
}): SmsPoolLocalCountry | null {
  const byShortName = getSmsPoolLocalCountryByShortName(String(payload.short_name ?? ""));
  if (byShortName) {
    return byShortName;
  }
  const countryName = normalizeComparableText(payload.country);
  if (!countryName) {
    return null;
  }
  return SMS_POOL_LOCAL_COUNTRIES.find(country => normalizeComparableText(country.name) === countryName) ?? null;
}

function applySmsPoolCountryMeta<T extends SmsPoolActivation>(
  activation: T,
  countryMeta: SmsPoolLocalCountry | null,
): T {
  if (!countryMeta) {
    return activation;
  }
  return {
    ...activation,
    countryIso: normalizeSmsPoolShortName(countryMeta.shortName),
    countryDialCode: countryMeta.cc,
  };
}

function normalizeActiveOrderPhoneNumber(
  payload: SmsPoolActiveOrderPayload,
  countryMeta: SmsPoolLocalCountry | null = null,
): string {
  return normalizeSmsPoolPhoneNumber(
    payload as { phonenumber?: unknown; number?: unknown; cc?: unknown },
    countryMeta ?? getSmsPoolCountryMetaByPayload(payload),
  );
}

function parseSmsPoolExpiry(value: unknown): Date | undefined {
  const expiry = parseSmsPoolExpirySeconds(value);
  if (expiry == null) {
    return undefined;
  }
  const date = new Date(expiry * 1000);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

function parseSmsPoolExpirySeconds(value: unknown): number | undefined {
  const parsed = parseOptionalNumber(value);
  if (parsed == null) {
    return undefined;
  }
  const seconds = Math.abs(parsed) < 1e12 ? parsed : parsed / 1000;
  return Number.isFinite(seconds) ? Math.floor(seconds) : undefined;
}

function getSmsPoolExpirySecondsFromDate(expiresAt?: Date): number | undefined {
  const timestamp = expiresAt?.getTime();
  return timestamp != null && Number.isFinite(timestamp) ? Math.floor(timestamp / 1000) : undefined;
}

function parseSmsPoolRelativeExpiry(value: unknown): Date | undefined {
  const seconds = parseOptionalNumber(value);
  if (seconds == null || seconds <= 0) {
    return undefined;
  }
  return new Date(Date.now() + seconds * 1000);
}

function parseSmsPoolDate(value: unknown): Date | undefined {
  const normalized = String(value ?? "").trim();
  if (!normalized) {
    return undefined;
  }
  const parsed = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(normalized)
    ? normalized
    : `${normalized.replace(" ", "T")}Z`);
  return Number.isFinite(parsed) ? new Date(parsed) : undefined;
}

function normalizeCheckPayload(payload: unknown): SmsPoolCheckPayload {
  if (!isRecord(payload)) {
    throw new Error(`SMSPool /sms/check 返回格式异常: ${formatPayload(payload)}`);
  }
  return payload as SmsPoolCheckPayload;
}

function extractCodeFromCheckPayload(payload: SmsPoolCheckPayload): SmsPoolVerificationCode | null {
  const sms = String(payload.sms ?? payload.code ?? "").trim();
  const fullSms = String(payload.full_sms ?? "").trim();
  const code = sms && sms !== "0"
    ? sms.match(SMS_POOL_CODE_PATTERN)?.[1] ?? sms
    : fullSms.match(SMS_POOL_CODE_PATTERN)?.[1];
  if (!code) {
    return null;
  }
  return {
    code,
    source: "sms",
    text: fullSms || sms,
    rawStatus: payload,
  };
}

function extractCodeFromActiveOrder(payload: SmsPoolActiveOrderPayload): SmsPoolVerificationCode | null {
  const codeValue = String(payload.code ?? "").trim();
  const text = String(payload.full_code ?? payload.full_sms ?? "").trim();
  const code = codeValue && codeValue !== "0"
    ? codeValue.match(SMS_POOL_CODE_PATTERN)?.[1] ?? codeValue
    : text.match(SMS_POOL_CODE_PATTERN)?.[1];
  if (!code) {
    return null;
  }
  return {
    code,
    source: "sms",
    text: text || codeValue,
    rawStatus: payload,
  };
}

function isSmsPoolCodeSendInProgress(payload: unknown): boolean {
  if (!isRecord(payload)) {
    return false;
  }
  const status = String(payload.status ?? "").trim().toLowerCase();
  return status === "8" || status === "activating";
}

function isSmsPoolPendingWithoutCode(statusPayload: unknown, activeOrder: unknown): boolean {
  const isPending = (payload: unknown) => {
    if (!isRecord(payload)) {
      return false;
    }
    const status = String(payload.status ?? "").trim().toLowerCase();
    return status === "1" || status === "pending";
  };
  const hasCode = (payload: unknown) => {
    if (!isRecord(payload)) {
      return false;
    }
    if ("full_sms" in payload || "sms" in payload) {
      return Boolean(extractCodeFromCheckPayload(payload as SmsPoolCheckPayload));
    }
    return Boolean(extractCodeFromActiveOrder(payload as SmsPoolActiveOrderPayload));
  };
  return isPending(statusPayload)
    && (!activeOrder || isPending(activeOrder))
    && !hasCode(statusPayload)
    && !hasCode(activeOrder);
}

function snapshotSmsPoolVerification(verification: SmsPoolVerificationCode): SmsPoolDeliveredCodeSnapshot {
  return {
    code: String(verification.code || "").trim(),
    text: String(verification.text || "").trim(),
  };
}

function isFreshSmsPoolVerification(
  lastDeliveredSnapshot: SmsPoolDeliveredCodeSnapshot | undefined,
  verification: SmsPoolVerificationCode,
): boolean {
  if (!lastDeliveredSnapshot) {
    return true;
  }
  const snapshot = snapshotSmsPoolVerification(verification);
  return snapshot.code !== lastDeliveredSnapshot.code || snapshot.text !== lastDeliveredSnapshot.text;
}

function findSmsPoolActiveOrderById(
  orders: SmsPoolActiveOrderPayload[],
  activationId: string,
): SmsPoolActiveOrderPayload | null {
  return orders.find((order) => {
    const orderId = String(order.order_code ?? order.order_id ?? order.orderid ?? "").trim();
    return orderId === activationId;
  }) ?? null;
}

async function fetchActiveOrders(config: SmsPoolProviderConfig): Promise<SmsPoolActiveOrderPayload[]> {
  const payload = await requestSmsPoolApi(config, "/request/active", {
    key: ensureApiKeyConfigured(config),
  });
  if (Array.isArray(payload)) {
    return payload.filter(isRecord) as SmsPoolActiveOrderPayload[];
  }
  if (payload === "" || payload == null) {
    return [];
  }
  if (isRecord(payload) && Array.isArray(payload.orders)) {
    return payload.orders.filter(isRecord) as SmsPoolActiveOrderPayload[];
  }
  throw new Error(`SMSPool /request/active 返回格式异常: ${formatPayload(payload)}`);
}

async function findReusableActiveActivation(
  config: SmsPoolProviderConfig,
  options: SmsPoolNumberRequestOptions,
): Promise<SmsPoolActivation | null> {
  const activeOrders = await fetchActiveOrders(config);
  const ignoredActivationIds = config.ignoredActivationIds ?? new Set<string>();
  const requestedService = normalizeComparableText(ensureServiceConfigured(options));
  const hasPreferredPhoneNumber = Boolean(normalizePreferredPhoneNumber(options.preferredPhoneNumber));
  const reusableOrder = activeOrders.find((order) => {
    const activationId = getSmsPoolActiveOrderId(order);
    if (!activationId) {
      return false;
    }
    if (ignoredActivationIds.has(activationId) && !hasPreferredPhoneNumber) {
      return false;
    }
    if (!isSmsPoolReusableActiveOrderStatus(getSmsPoolActiveOrderStatus(order), true)) {
      return false;
    }
    const service = normalizeComparableText(order.service);
    if (!isSmsPoolActiveOrderServiceCompatible(service, requestedService)) {
      return false;
    }
    if (!isSmsPoolActiveOrderCountryCompatible(order, options.country)) {
      return false;
    }
    if (!isSmsPoolActiveOrderPreferredPhoneCompatible(order, options.preferredPhoneNumber, options.country)) {
      return false;
    }
    return !isSmsPoolRestorableActiveOrderExpired(order);
  }) ?? null;

  config.logger?.info("SMSPool 已购买 active 号码检查完成", {
    activeCount: activeOrders.length,
    ignoredActiveCount: activeOrders.filter((order) => {
      const activationId = getSmsPoolActiveOrderId(order);
      return ignoredActivationIds.has(activationId);
    }).length,
    reusable: Boolean(reusableOrder),
    service: options.service,
    country: options.country,
    pool: normalizePool(options.pool) ?? null,
    preferredPhoneNumber: normalizePreferredPhoneNumber(options.preferredPhoneNumber) ?? null,
  });

  if (!reusableOrder) {
    return null;
  }
  const reusableActivationId = getSmsPoolActiveOrderId(reusableOrder);
  return applyPreferredActiveOrderUsageBypass(
    normalizeActiveOrderPayload(reusableOrder, getSmsPoolCountryMetaByRequestCountry(options.country)),
    hasPreferredPhoneNumber && ignoredActivationIds.has(reusableActivationId),
  );
}

function applyPreferredActiveOrderUsageBypass(
  activation: SmsPoolActivation | null,
  shouldBypassLocalUsageLimit: boolean,
): SmsPoolActivation | null {
  if (!activation || !shouldBypassLocalUsageLimit) {
    return activation;
  }
  return {
    ...activation,
    bypassLocalUsageLimit: true,
  };
}

async function findActiveActivationById(
  config: SmsPoolProviderConfig,
  options: SmsPoolNumberRequestOptions,
  activationId: string,
): Promise<SmsPoolActivation | null> {
  const normalizedActivationId = String(activationId || "").trim();
  if (!normalizedActivationId) {
    return null;
  }
  let activeOrders: SmsPoolActiveOrderPayload[];
  try {
    activeOrders = await fetchActiveOrders(config);
  } catch (error) {
    config.logger?.warn("SMSPool 购买后 active 回查失败，使用购买响应号码", {
      activationId: normalizedActivationId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
  const order = activeOrders.find(order => getSmsPoolActiveOrderId(order) === normalizedActivationId) ?? null;
  if (!order) {
    config.logger?.warn("SMSPool 购买后 active 回查未找到订单", {
      activationId: normalizedActivationId,
      activeCount: activeOrders.length,
    });
    return null;
  }
  const activation = normalizeActiveOrderPayload(order, getSmsPoolCountryMetaByRequestCountry(options.country));
  config.logger?.info("SMSPool 购买后 active 回查完成", {
    activationId: normalizedActivationId,
    activePhoneNumber: activation?.phoneNumber ?? null,
    activeStatus: getSmsPoolActiveOrderStatus(order),
  });
  return activation;
}

async function requestSmsPoolNumberWithRetry(
  config: SmsPoolProviderConfig,
  options: SmsPoolNumberRequestOptions,
): Promise<SmsPoolActivation> {
  const deadline = Date.now() + SMS_POOL_NUMBER_RETRY_TIMEOUT_MS;
  let lastErrorPayload: unknown;

  while (true) {
    try {
      await assertPriceWithinLimit(config, options);
      config.logger?.info("SMSPool 准备购买手机号", {
        service: ensureServiceConfigured(options),
        country: ensureCountryConfigured(options),
        pool: normalizePool(options.pool) ?? null,
        preferredPhoneNumber: normalizePreferredPhoneNumber(options.preferredPhoneNumber) ?? null,
        maxPrice: resolveMaxPrice(options) ?? null,
        pricingOption: resolvePricingOption(options),
      });
      const payload = await requestSmsPoolApi(config, "/purchase/sms", {
        key: ensureApiKeyConfigured(config),
        service: ensureServiceConfigured(options),
        country: ensureCountryConfigured(options),
        pool: normalizePool(options.pool),
        max_price: resolveMaxPrice(options),
        pricing_option: resolvePricingOption(options),
        phonenumber: normalizePreferredPhoneNumber(options.preferredPhoneNumber),
      });
      const activation = normalizePurchasePayload(payload, getSmsPoolCountryMetaByRequestCountry(options.country));
      const maxPrice = resolveMaxPrice(options);
      if (activation.cost != null && maxPrice != null && activation.cost > maxPrice) {
        await requestSmsPoolCancel(config, activation.activationId, activation.expiry);
        throw createPriceExceededError(options, activation.cost, maxPrice);
      }
      return await findActiveActivationById(config, options, activation.activationId) ?? activation;
    } catch (error) {
      if (!isNoNumbersError(error) || normalizePreferredPhoneNumber(options.preferredPhoneNumber)) {
        throw error;
      }
      lastErrorPayload = error instanceof SmsPoolApiError ? error.payload : error;
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        throw createNoNumbersTimeoutError(lastErrorPayload);
      }
      await delay(Math.min(SMS_POOL_NUMBER_RETRY_INTERVAL_MS, remainingMs));
    }
  }
}

function resolvePollAttempts(
  config: SmsPoolProviderConfig,
  options?: SmsPoolWaitForCodeOptions,
): number {
  const attempts = options?.pollAttempts ?? config.pollAttempts ?? SMS_POOL_DEFAULT_POLL_ATTEMPTS;
  return attempts > 0 ? Math.floor(attempts) : SMS_POOL_DEFAULT_POLL_ATTEMPTS;
}

function resolvePollIntervalMs(
  config: SmsPoolProviderConfig,
  options?: SmsPoolWaitForCodeOptions,
): number {
  const intervalMs = options?.pollIntervalMs ?? config.pollIntervalMs ?? SMS_POOL_DEFAULT_POLL_INTERVAL_MS;
  return intervalMs > 0 ? Math.floor(intervalMs) : SMS_POOL_DEFAULT_POLL_INTERVAL_MS;
}

function resolveResendIntervalMs(options?: SmsPoolWaitForCodeOptions): number {
  const intervalMs = options?.resendIntervalMs ?? SMS_POOL_RESEND_INTERVAL_MS;
  return intervalMs > 0 ? Math.floor(intervalMs) : SMS_POOL_RESEND_INTERVAL_MS;
}

function resolveMaxResendAttempts(options?: SmsPoolWaitForCodeOptions): number {
  const attempts = options?.maxResendAttempts ?? SMS_POOL_MAX_RESEND_ATTEMPTS;
  return attempts >= 0 ? Math.floor(attempts) : SMS_POOL_MAX_RESEND_ATTEMPTS;
}

function resolveWaitTimeoutMs(options?: SmsPoolWaitForCodeOptions): number | undefined {
  const timeoutMs = Number(options?.waitTimeoutMs);
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.floor(timeoutMs) : undefined;
}

async function assertSmsPoolWaitActive(options?: SmsPoolWaitForCodeOptions): Promise<void> {
  await options?.assertNotStopped?.();
  if (await options?.shouldAbort?.()) {
    throw new Error("SMSPool 验证码等待已取消");
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function delayWithStopCheck(ms: number, waitOptions?: SmsPoolWaitForCodeOptions): Promise<void> {
  const totalMs = Math.max(0, Number(ms) || 0);
  const chunkMs = Math.min(250, Math.max(50, totalMs || 50));
  let remainingMs = totalMs;

  await assertSmsPoolWaitActive(waitOptions);
  while (remainingMs > 0) {
    const sleepMs = Math.min(chunkMs, remainingMs);
    await delay(sleepMs);
    remainingMs -= sleepMs;
    await assertSmsPoolWaitActive(waitOptions);
  }
}

function shouldContinueSmsPolling(attempt: number, pollAttempts: number, deadline?: number): boolean {
  if (attempt > pollAttempts) {
    return false;
  }
  return deadline == null || Date.now() <= deadline;
}

function resolveNextPollDelayMs(
  nextAttempt: number,
  pollAttempts: number,
  deadline: number | undefined,
  pollIntervalMs: number,
): number {
  if (nextAttempt > pollAttempts) {
    return 0;
  }
  if (deadline == null) {
    return pollIntervalMs;
  }
  return Math.max(0, Math.min(pollIntervalMs, deadline - Date.now()));
}

function logSmsPoolPolling(
  config: SmsPoolProviderConfig,
  meta: {
    activationId: string;
    attempt: number;
    pollAttempts: number;
    waitTimeoutMs?: number;
    resendAttempts: number;
  },
): void {
  if (meta.attempt !== 1 && meta.attempt % 6 !== 0) {
    return;
  }
  config.logger?.wait?.("SMSPool 短信验证码轮询中", {
    activationId: meta.activationId,
    attempt: meta.attempt,
    pollAttempts: meta.pollAttempts,
    waitTimeoutMs: meta.waitTimeoutMs ?? null,
    resendAttempts: meta.resendAttempts,
  });
}

async function requestSmsPoolCancel(
  config: SmsPoolProviderConfig,
  activationId: string | number,
  expiry?: number,
): Promise<string> {
  const payload = await requestSmsPoolApi(config, "/sms/cancel", {
    key: ensureApiKeyConfigured(config),
    orderid: normalizeActivationId(activationId),
    expiry,
  });
  return formatPayload(payload);
}

export function createSmsPoolProvider(config: SmsPoolProviderConfig): SmsPoolProvider {
  ensureApiKeyConfigured(config);
  const ignoredActivationIds = config.ignoredActivationIds ?? new Set<string>();
  config.ignoredActivationIds = ignoredActivationIds;
  const activationExpiryById = new Map<string, number>();
  const deliveredCodeSnapshotById = new Map<string, SmsPoolDeliveredCodeSnapshot>();

  function rememberActivation(activation: SmsPoolActivation): SmsPoolActivation {
    const expiry = activation.expiry ?? getSmsPoolExpirySecondsFromDate(activation.expiresAt);
    if (expiry != null) {
      activationExpiryById.set(normalizeActivationId(activation.activationId), expiry);
    }
    return activation;
  }

  const provider: SmsPoolProvider = {
    setLogger(logger?: RunLogger): void {
      config.logger = logger;
    },

    async requestActivation(): Promise<SmsPoolActivation> {
      return provider.requestPhoneNumber(ensureDefaultRequestOptionsConfigured(config));
    },

    async requestPhoneNumber(options: SmsPoolNumberRequestOptions): Promise<SmsPoolActivation> {
      const reusableActivation = await findReusableActiveActivation(config, options);
      if (reusableActivation) {
        return rememberActivation(reusableActivation);
      }
      return rememberActivation(await requestSmsPoolNumberWithRetry(config, options));
    },

    async restoreActivation(activation: Pick<SmsActivation, "activationId" | "phoneNumber">): Promise<SmsPoolActivation | null> {
      const activationId = normalizeActivationId(activation.activationId);
      const activeOrders = await fetchActiveOrders(config);
      const matchingOrders = activeOrders.filter((order) => getSmsPoolActiveOrderId(order) === activationId);
      const restorableOrder = matchingOrders.find((order) => (
        isSmsPoolActiveOrderPhoneCompatible(order, activation.phoneNumber)
        && isSmsPoolReusableActiveOrderStatus(getSmsPoolActiveOrderStatus(order), true)
        && !isSmsPoolRestorableActiveOrderExpired(order)
      )) ?? null;
      const restoredActivation = restorableOrder ? normalizeActiveOrderPayload(restorableOrder) : null;

      config.logger?.info("SMSPool 冷却号码平台 active 校验完成", {
        activationId,
        activeCount: activeOrders.length,
        matchingCount: matchingOrders.length,
        restorable: Boolean(restoredActivation),
        statuses: matchingOrders.map((order) => ({
          status: order.status ?? null,
          expiry: order.expiry ?? null,
          timeLeft: order.time_left ?? null,
        })),
      });

      return restoredActivation
        ? rememberActivation({
          ...restoredActivation,
          reusedExisting: true,
          requiresAnotherSms: true,
        })
        : null;
    },

    async requestAnotherSms(activationId: string | number): Promise<string> {
      const payload = await requestSmsPoolApi(config, "/sms/resend", {
        key: ensureApiKeyConfigured(config),
        orderid: normalizeActivationId(activationId),
      });
      return formatPayload(payload);
    },

    async completeActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      const expiry = activationExpiryById.get(normalizedActivationId);
      ignoredActivationIds.add(normalizedActivationId);
      try {
        const cancelResult = await requestSmsPoolCancel(config, normalizedActivationId, expiry);
        activationExpiryById.delete(normalizedActivationId);
        deliveredCodeSnapshotById.delete(normalizedActivationId);
        config.logger?.info("SMSPool activation 已按单个 orderid 归档", {
          activationId: normalizedActivationId,
          expiry: expiry ?? null,
          cancelResult,
        });
        return cancelResult;
      } catch (error) {
        ignoredActivationIds.add(normalizedActivationId);
        config.logger?.warn("SMSPool activation 按单个 orderid 归档失败，保留本地忽略避免继续复用", {
          activationId: normalizedActivationId,
          expiry: expiry ?? null,
          message: formatSmsPoolError(error),
        });
        return `cancel_failed: ${formatSmsPoolError(error)}`;
      }
    },

    async unarchiveActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      const payload = await requestSmsPoolApi(config, "/sms/unarchive", {
        key: ensureApiKeyConfigured(config),
        orderid: normalizedActivationId,
      });
      ignoredActivationIds.delete(normalizedActivationId);
      config.logger?.info("SMSPool activation 已取消存档", {
        activationId: normalizedActivationId,
        result: formatPayload(payload),
      });
      return formatPayload(payload);
    },

    ignoreActivation(activationId: string | number): void {
      ignoredActivationIds.add(normalizeActivationId(activationId));
    },

    async cancelAndWithdraw(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      const result = await requestSmsPoolCancel(
        config,
        normalizedActivationId,
        activationExpiryById.get(normalizedActivationId),
      );
      activationExpiryById.delete(normalizedActivationId);
      deliveredCodeSnapshotById.delete(normalizedActivationId);
      return result;
    },

    async cancelActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      try {
        return await provider.cancelAndWithdraw(normalizedActivationId);
      } catch (error) {
        ignoredActivationIds.delete(normalizedActivationId);
        throw error;
      }
    },

    handleBackgroundCancelResult(event): void {
      if (event.error) {
        config.logger?.warn("SMSPool 后台取消 activation 失败，保留本地忽略避免继续复用", {
          activationId: event.activationId,
          reason: event.reason,
          message: formatSmsPoolError(event.error),
        });
        return;
      }
      config.logger?.info("SMSPool 后台取消 activation 完成", {
        activationId: event.activationId,
        reason: event.reason,
        result: event.result ?? "",
      });
    },

    async getActivationStatus(activationId: string | number): Promise<SmsPoolCheckPayload> {
      const payload = await requestSmsPoolApi(config, "/sms/check", {
        key: ensureApiKeyConfigured(config),
        orderid: normalizeActivationId(activationId),
      });
      return normalizeCheckPayload(payload);
    },

    async getBalance(): Promise<number | null> {
      const payload = await requestSmsPoolApi(config, "/request/balance", {
        key: ensureApiKeyConfigured(config),
      });
      return isRecord(payload) ? parseOptionalNumber(payload.balance) ?? null : null;
    },

    async waitForVerificationCode(
      activationId: string | number,
      options: SmsPoolWaitForCodeOptions = {},
    ): Promise<SmsPoolVerificationCode> {
      const normalizedActivationId = normalizeActivationId(activationId);
      const waitOptions = {
        ...config.defaultWaitForCodeOptions,
        ...options,
      };
      const shouldCompleteOnCode = waitOptions.completeOnCode ?? false;
      const pollAttempts = resolvePollAttempts(config, waitOptions);
      const pollIntervalMs = resolvePollIntervalMs(config, waitOptions);
      const resendIntervalMs = resolveResendIntervalMs(waitOptions);
      const maxResendAttempts = resolveMaxResendAttempts(waitOptions);
      const waitTimeoutMs = resolveWaitTimeoutMs(waitOptions);
      const effectivePollAttempts = waitTimeoutMs != null
        ? Math.max(pollAttempts, Math.ceil(waitTimeoutMs / pollIntervalMs) + 1)
        : pollAttempts;
      const deadline = waitTimeoutMs != null ? Date.now() + waitTimeoutMs : undefined;
      let resendAttempts = 0;
      let nextResendAt = Date.now() + (waitOptions.resendImmediately ? 0 : resendIntervalMs);
      let lastStatus: unknown;
      let sawCodeSendStarted = false;
      let lastActiveReconcileAt = 0;
      let lastActiveOrder: SmsPoolActiveOrderPayload | null = null;
      let pendingWithoutCodeSince: number | null = null;
      let immediateResendPending = Boolean(waitOptions.resendImmediately);

      config.logger?.wait?.("短信验证码等待已开始", {
        provider: "sms-pool",
        activationId: normalizedActivationId,
        waitTimeoutMs: waitTimeoutMs ?? null,
        resendIntervalMs,
        maxResendAttempts,
      });

      for (let attempt = 1; shouldContinueSmsPolling(attempt, effectivePollAttempts, deadline); attempt += 1) {
        await assertSmsPoolWaitActive(waitOptions);
        try {
          const current = Date.now();
          if (immediateResendPending || (current >= nextResendAt && resendAttempts < maxResendAttempts)) {
            const isImmediateResend = immediateResendPending;
            if (!isImmediateResend) {
              const status = await provider.getActivationStatus(normalizedActivationId);
              lastStatus = status;
              const codeFromStatus = extractCodeFromCheckPayload(status);
              if (
                codeFromStatus
                && isFreshSmsPoolVerification(deliveredCodeSnapshotById.get(normalizedActivationId), codeFromStatus)
              ) {
                deliveredCodeSnapshotById.set(normalizedActivationId, snapshotSmsPoolVerification(codeFromStatus));
                if (shouldCompleteOnCode) {
                  await provider.completeActivation(normalizedActivationId);
                }
                return codeFromStatus;
              }

              const activeOrders = await fetchActiveOrders(config);
              const activeOrder = activeOrders.find((order) => {
                const orderId = String(order.order_code ?? order.order_id ?? order.orderid ?? "").trim();
                return orderId === normalizedActivationId;
              });
              if (activeOrder) {
                lastStatus = activeOrder;
                const codeFromActiveOrder = extractCodeFromActiveOrder(activeOrder);
                if (
                  codeFromActiveOrder
                  && isFreshSmsPoolVerification(deliveredCodeSnapshotById.get(normalizedActivationId), codeFromActiveOrder)
                ) {
                  deliveredCodeSnapshotById.set(normalizedActivationId, snapshotSmsPoolVerification(codeFromActiveOrder));
                  if (shouldCompleteOnCode) {
                    await provider.completeActivation(normalizedActivationId);
                  }
                  return codeFromActiveOrder;
                }
              }
            }

            const shouldRunResendAction = !isImmediateResend || !waitOptions.suppressImmediateResendAction;
            const shouldSnapshotExistingCode = isImmediateResend;
            resendAttempts += 1;
            immediateResendPending = false;
            let hasDeliveredSnapshot = deliveredCodeSnapshotById.has(normalizedActivationId);
            if (!hasDeliveredSnapshot && shouldSnapshotExistingCode) {
              try {
                const status = await provider.getActivationStatus(normalizedActivationId);
                const existingCode = extractCodeFromCheckPayload(status);
                if (existingCode) {
                  deliveredCodeSnapshotById.set(normalizedActivationId, snapshotSmsPoolVerification(existingCode));
                } else {
                  const activeOrders = await fetchActiveOrders(config);
                  const activeOrder = activeOrders.find((order) => {
                    const orderId = String(order.order_code ?? order.order_id ?? order.orderid ?? "").trim();
                    return orderId === normalizedActivationId;
                  });
                  const existingActiveCode = activeOrder ? extractCodeFromActiveOrder(activeOrder) : null;
                  if (existingActiveCode) {
                    deliveredCodeSnapshotById.set(normalizedActivationId, snapshotSmsPoolVerification(existingActiveCode));
                  }
                }
                hasDeliveredSnapshot = deliveredCodeSnapshotById.has(normalizedActivationId);
              } catch (snapshotError) {
                config.logger?.warn("SMSPool 复用前旧验证码快照记录失败，继续请求下一条短信", {
                  activationId: normalizedActivationId,
                  attempt,
                  resendAttempt: resendAttempts,
                  message: formatSmsPoolError(snapshotError),
                });
              }
            }
            let providerReadyForAnotherSms = false;
            const shouldRequestProviderResend = hasDeliveredSnapshot || isImmediateResend;
            if (shouldRequestProviderResend) {
              try {
                const result = await provider.requestAnotherSms(normalizedActivationId);
                providerReadyForAnotherSms = true;
                config.logger?.info("SMSPool 已请求下一条短信，开始等待新验证码", {
                  activationId: normalizedActivationId,
                  attempt,
                  resendAttempt: resendAttempts,
                  maxResendAttempts,
                  hadDeliveredSnapshot: hasDeliveredSnapshot,
                  immediateResend: isImmediateResend,
                  result,
                });
              } catch (resendError) {
                if (isSmsPoolResendUnavailableError(resendError)) {
                  const message = formatSmsPoolError(resendError);
                  const retryAfterSeconds = parseSmsPoolResendRetryAfterSeconds(resendError);
                  config.logger?.warn("SMSPool 下一条短信当前不可用，继续等待平台验证码", {
                    activationId: normalizedActivationId,
                    attempt,
                    resendAttempt: resendAttempts,
                    maxResendAttempts,
                    retryAfterSeconds,
                    message,
                  });
                  nextResendAt = retryAfterSeconds != null
                    ? Math.max(nextResendAt, current + retryAfterSeconds * 1000)
                    : nextResendAt;
                  providerReadyForAnotherSms = false;
                  if (retryAfterSeconds != null) {
                    throw new SmsResendCooldownError(message, retryAfterSeconds);
                  }
                  continue;
                }
                config.logger?.warn("SMSPool 下一条短信请求失败，继续等待验证码", {
                  activationId: normalizedActivationId,
                  attempt,
                  resendAttempt: resendAttempts,
                  maxResendAttempts,
                  message: formatSmsPoolError(resendError),
                });
              }
            } else {
              providerReadyForAnotherSms = true;
              config.logger?.info("SMSPool 首条短信未到，跳过平台 resend，仅触发页面重发", {
                activationId: normalizedActivationId,
                attempt,
                resendAttempt: resendAttempts,
                maxResendAttempts,
              });
            }
            if (providerReadyForAnotherSms && shouldRunResendAction) {
              try {
                config.logger?.action("短信验证码页面重发已触发", {
                  provider: "sms-pool",
                  activationId: normalizedActivationId,
                  attempt,
                  resendAttempt: resendAttempts,
                  maxResendAttempts,
                });
                await waitOptions.resendAction?.();
              } catch (resendActionError) {
                config.logger?.warn("短信验证码页面重发动作失败，继续等待验证码", {
                  activationId: normalizedActivationId,
                  attempt,
                  resendAttempt: resendAttempts,
                  maxResendAttempts,
                  message: formatSmsPoolError(resendActionError),
                });
              }
            }
            nextResendAt = current + resendIntervalMs;
          }

          logSmsPoolPolling(config, {
            activationId: normalizedActivationId,
            attempt,
            pollAttempts: effectivePollAttempts,
          waitTimeoutMs,
          resendAttempts,
        });
          const status = await provider.getActivationStatus(normalizedActivationId);
          lastStatus = status;
          if (isSmsPoolCodeSendInProgress(status)) {
            sawCodeSendStarted = true;
          }
          const codeFromStatus = extractCodeFromCheckPayload(status);
          if (codeFromStatus && isFreshSmsPoolVerification(deliveredCodeSnapshotById.get(normalizedActivationId), codeFromStatus)) {
            deliveredCodeSnapshotById.set(normalizedActivationId, snapshotSmsPoolVerification(codeFromStatus));
            if (shouldCompleteOnCode) {
              await provider.completeActivation(normalizedActivationId);
            }
            return codeFromStatus;
          }

          const shouldReconcileActiveOrder = attempt === 1
            || current - lastActiveReconcileAt >= SMS_POOL_ACTIVE_RECONCILE_INTERVAL_MS;
          const activeOrder: SmsPoolActiveOrderPayload | null = shouldReconcileActiveOrder
            ? findSmsPoolActiveOrderById(await fetchActiveOrders(config), normalizedActivationId)
            : lastActiveOrder;
          if (shouldReconcileActiveOrder) {
            lastActiveReconcileAt = current;
            lastActiveOrder = activeOrder ?? null;
          }
          const codeFromActiveOrder = activeOrder ? extractCodeFromActiveOrder(activeOrder) : null;
          if (isSmsPoolCodeSendInProgress(activeOrder)) {
            sawCodeSendStarted = true;
            pendingWithoutCodeSince = null;
          }

          config.logger?.wait?.("SMSPool 验证码状态对账", {
            activationId: normalizedActivationId,
            attempt,
            pollAttempts: effectivePollAttempts,
            checkStatus: status.status ?? null,
            checkCodePresent: Boolean(codeFromStatus),
            activeFound: Boolean(activeOrder),
            activeStatus: activeOrder?.status ?? null,
            activeCodePresent: Boolean(codeFromActiveOrder),
            activeTimeLeft: activeOrder?.time_left ?? null,
            activeReconciled: shouldReconcileActiveOrder,
            resendAttempts,
          });

          if (activeOrder) {
            lastStatus = activeOrder;
            if (codeFromActiveOrder && isFreshSmsPoolVerification(deliveredCodeSnapshotById.get(normalizedActivationId), codeFromActiveOrder)) {
              deliveredCodeSnapshotById.set(normalizedActivationId, snapshotSmsPoolVerification(codeFromActiveOrder));
              if (shouldCompleteOnCode) {
                await provider.completeActivation(normalizedActivationId);
              }
              return codeFromActiveOrder;
            }
          }
          if (sawCodeSendStarted && isSmsPoolPendingWithoutCode(status, activeOrder)) {
            pendingWithoutCodeSince ??= current;
          } else {
            pendingWithoutCodeSince = null;
          }
          if (
            pendingWithoutCodeSince != null
            && current - pendingWithoutCodeSince >= SMS_POOL_SEND_NOT_STARTED_PENDING_MS
          ) {
            throw new SmsCodeSendNotStartedError(
              `SMSPool 验证码发送未成立: activationId=${normalizedActivationId} checkStatus=${formatPayload(status)} activeStatus=${formatPayload(activeOrder)}`,
            );
          }

        } catch (error) {
          if (!isRetryableSmsPoolApiError(error)) {
            throw error;
          }
          lastStatus = error.message;
          config.logger?.warn("SMSPool 状态轮询网络异常，继续等待短信验证码", {
            activationId: normalizedActivationId,
            endpoint: error.endpoint,
            attempt,
            pollAttempts: effectivePollAttempts,
            message: error.message,
          });
        }

        const sleepMs = resolveNextPollDelayMs(attempt + 1, effectivePollAttempts, deadline, pollIntervalMs);
        if (sleepMs > 0) {
          await delayWithStopCheck(sleepMs, waitOptions);
        }
      }

      throw new Error(
        `SMSPool 长时间未收到验证码: activationId=${normalizedActivationId} lastStatus=${formatPayload(lastStatus)}`,
      );
    },
  };

  return provider;
}

export async function getSmsPoolCountries(
  config: Pick<SmsPoolProviderConfig, "baseUrl" | "proxyUrl" | "logger"> = {},
): Promise<SmsPoolCountryOption[]> {
  const payload = await requestSmsPoolPublicApi(config, "/country/retrieve_all");
  if (!Array.isArray(payload)) {
    throw new Error(`SMSPool /country/retrieve_all 返回格式异常: ${formatPayload(payload)}`);
  }
  return payload
    .map((item): SmsPoolCountryOption | null => {
      if (!isRecord(item)) {
        return null;
      }
      const id = parseOptionalInteger(item.ID ?? item.id);
      if (id == null) {
        return null;
      }
      return {
        id,
        chn: "",
        eng: String(item.name ?? "").trim(),
        rus: "",
        name: String(item.name ?? "").trim(),
        shortName: String(item.short_name ?? item.shortName ?? "").trim(),
        cc: String(item.cc ?? "").trim(),
        region: String(item.region ?? "").trim(),
        visible: true,
        retry: true,
        disabled: false,
      };
    })
    .filter((item): item is SmsPoolCountryOption => item != null)
    .sort((left, right) => left.id - right.id);
}

export function getLocalSmsPoolCountries(): SmsPoolCountryOption[] {
  return SMS_POOL_LOCAL_COUNTRIES.map(country => ({
    id: country.id,
    chn: "",
    eng: country.name,
    rus: "",
    name: country.name,
    shortName: country.shortName,
    cc: country.cc,
    region: country.region,
    visible: true,
    retry: true,
    disabled: false,
  })).sort((left, right) => left.id - right.id);
}

export async function getSmsPoolServices(
  config: Pick<SmsPoolProviderConfig, "baseUrl" | "proxyUrl" | "logger"> = {},
  options: { country?: string | number } = {},
): Promise<SmsPoolServiceOption[]> {
  const payload = await requestSmsPoolPublicApi(config, "/service/retrieve_all", {
    country: options.country,
  });
  if (!Array.isArray(payload)) {
    throw new Error(`SMSPool /service/retrieve_all 返回格式异常: ${formatPayload(payload)}`);
  }
  return payload
    .map((item): SmsPoolServiceOption | null => {
      if (!isRecord(item)) {
        return null;
      }
      const id = parseOptionalInteger(item.ID ?? item.id);
      if (id == null) {
        return null;
      }
      return {
        id,
        name: String(item.name ?? "").trim(),
        favourite: Boolean(parseOptionalBoolean(item.favourite)),
        disabled: false,
      };
    })
    .filter((item): item is SmsPoolServiceOption => item != null)
    .sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id);
}

export async function getSmsPoolPools(
  config: Pick<SmsPoolProviderConfig, "baseUrl" | "proxyUrl" | "logger"> = {},
): Promise<SmsPoolPoolOption[]> {
  const payload = await requestSmsPoolPublicApi(config, "/pool/retrieve_all");
  if (!Array.isArray(payload)) {
    throw new Error(`SMSPool /pool/retrieve_all 返回格式异常: ${formatPayload(payload)}`);
  }
  return payload
    .map((item): SmsPoolPoolOption | null => {
      if (!isRecord(item)) {
        return null;
      }
      const id = parseOptionalInteger(item.ID ?? item.id);
      if (id == null) {
        return null;
      }
      return {
        id,
        name: String(item.name ?? "").trim(),
        disabled: false,
      };
    })
    .filter((item): item is SmsPoolPoolOption => item != null)
    .sort((left, right) => left.id - right.id);
}
