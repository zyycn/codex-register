import {
  Agent,
  ProxyAgent,
  fetch as undiciFetch,
  type Dispatcher,
  type RequestInit as UndiciRequestInit,
  type Response as UndiciResponse,
} from "undici";

import type { RunLogger } from "../automation.types";
import type {
  SmsActivation,
  SmsProvider,
  SmsVerificationCode,
  SmsWaitForCodeOptions,
} from "./provider";

const HERO_SMS_DEFAULT_BASE_URL = "https://hero-sms.com/stubs/handler_api.php";
const HERO_SMS_NATIVE_API_PATH = "/api/v1";
const HERO_SMS_DEFAULT_POLL_ATTEMPTS = 48;
const HERO_SMS_DEFAULT_POLL_INTERVAL_MS = 5000;
const HERO_SMS_NUMBER_RETRY_TIMEOUT_MS = 2 * 60 * 1000;
const HERO_SMS_NUMBER_RETRY_INTERVAL_MS = 5000;
const HERO_SMS_REQUEST_RETRY_ATTEMPTS = 3;
const HERO_SMS_REQUEST_RETRY_BASE_DELAY_MS = 1000;
const HERO_SMS_REQUEST_RETRY_MAX_DELAY_MS = 5000;
const HERO_SMS_RESEND_INTERVAL_MS = 60 * 1000;
const HERO_SMS_MAX_RESEND_ATTEMPTS = 3;
const HERO_SMS_CANCEL_AND_WITHDRAW_MIN_AGE_MS = 125 * 1000;
const HERO_SMS_TERMINAL_ACTIVATION_STATUSES = new Set([
  "6",
  "8",
  "status_cancel",
  "cancel",
  "canceled",
  "cancelled",
  "finished",
  "refunded",
]);
const HERO_SMS_CODE_PATTERN = /(?<!\d)(\d{4,8})(?!\d)/;

interface DeliveredActivationSnapshot {
  activationStatus: string;
  smsCode?: string;
  smsText?: string;
  repeated?: number;
  smsId?: string;
  smsDate?: string;
}

interface HeroSmsOtpItem {
  id?: string | number;
  phoneFrom?: string;
  code?: string;
  text?: string;
  service?: string;
  date?: string;
  type?: string;
}

interface HeroSmsAllSmsPayload {
  data?: HeroSmsOtpItem[];
  meta?: unknown;
}

interface HeroSmsActiveActivation {
  activationId?: string | number;
  serviceCode?: string;
  phoneNumber?: string | number;
  activationCost?: string | number;
  activationStatus?: string;
  smsCode?: string;
  smsText?: string;
  receiveSmsDate?: string | number;
  lastSmsId?: string | number;
  last_sms_id?: string | number;
  activationTime?: string | number;
  activationEndTime?: string | number;
  repeated?: string | number;
  countryCode?: string | number;
  countryPhoneCode?: string | number;
  canGetAnotherSms?: string | number | boolean;
  currency?: string | number;
  activationOperator?: string;
}

interface HeroSmsActiveActivationsPayload {
  status?: string;
  data?: HeroSmsActiveActivation[];
}

interface HeroSmsActivationOffer {
  prices?: {
    default?: string | number;
    retail?: string | number;
    min?: string | number;
  };
  counts?: {
    total?: string | number;
    physical?: string | number;
    defaultPrice?: string | number;
  };
  map?: Record<string, unknown>;
}

interface HeroSmsActivationOffersPayload {
  data?: Record<string, Record<string, HeroSmsActivationOffer>>;
}

interface HeroSmsCountryPayload {
  id?: string | number;
  rus?: string;
  eng?: string;
  chn?: string;
  visible?: string | number;
  retry?: string | number;
}

interface HeroSmsLeftMenuOperator {
  name?: string;
  localName?: string;
  activationsCount?: string | number;
  countPhysical?: string | number;
  freePriceOffers?: unknown;
  verificationsOffers?: unknown;
}

interface HeroSmsLeftMenuServiceOffers {
  operators?: HeroSmsLeftMenuOperator[];
}

export interface HeroSmsCountryOption {
  id: number;
  rus: string;
  eng: string;
  chn: string;
  visible: boolean;
  retry: boolean;
  disabled: boolean;
}

export interface HeroSmsOperatorOption {
  name: string;
  localName: string;
  availableCount: number;
  disabled: boolean;
}

export interface HeroSmsAvailability {
  available: boolean;
  availableCount: number;
  price?: number;
  source: "active" | "offers";
}

export interface HeroSmsProviderConfig {
  apiKey: string;
  baseUrl?: string;
  proxyUrl?: string;
  pollAttempts?: number;
  pollIntervalMs?: number;
  defaultRequestOptions?: HeroSmsNumberRequestOptions;
  defaultWaitForCodeOptions?: HeroSmsWaitForCodeOptions;
  ignoredActivationIds?: Set<string>;
  logger?: RunLogger;
}

export interface HeroSmsNumberRequestOptions {
  service: string;
  country: number;
  operator?: string | string[];
  minPrice?: number;
  maxPrice?: number;
  fixedPrice?: boolean;
  ref?: string;
  phoneException?: string | string[];
}

interface HeroSmsActivation extends SmsActivation {
  activationId: string;
  phoneNumber: string;
  expiresAt?: Date;
  activationCost?: number;
  currency?: number;
  countryCode?: number;
  countryPhoneCode?: number;
  canGetAnotherSms?: boolean;
  activationTime?: Date;
  activationEndTime?: Date;
  activationOperator?: string;
}

interface HeroSmsStatusPayload {
  verificationType?: number;
  sms?: {
    dateTime?: string;
    code?: string;
    text?: string;
  };
  call?: {
    from?: string;
    text?: string;
    code?: string;
    dateTime?: string;
    url?: string;
    parsingCount?: number;
  };
}

interface HeroSmsVerificationCode extends SmsVerificationCode {
  code: string;
  source: "sms" | "call" | "status";
  text?: string;
  receivedAt?: Date;
  verificationType?: number;
  rawStatus: unknown;
}

interface HeroSmsWaitForCodeOptions extends SmsWaitForCodeOptions {
  markReady?: boolean;
  completeOnCode?: boolean;
  pollAttempts?: number;
  pollIntervalMs?: number;
  resendIntervalMs?: number;
  maxResendAttempts?: number;
}

export interface HeroSmsProvider extends SmsProvider<
  HeroSmsActivation,
  HeroSmsVerificationCode
> {
  setLogger(logger?: RunLogger): void;
  requestActivation(): Promise<HeroSmsActivation>;
  requestPhoneNumber(options: HeroSmsNumberRequestOptions): Promise<HeroSmsActivation>;
  markActivationReady(activationId: string | number): Promise<string>;
  completeActivation(activationId: string | number): Promise<string>;
  cancelAndWithdraw(activationId: string | number): Promise<string>;
  cancelActivation(activationId: string | number): Promise<string>;
  getActivationStatus(activationId: string | number): Promise<string>;
  getActivationStatusV2(activationId: string | number): Promise<string | HeroSmsStatusPayload>;
  getAllSms(activationId: string | number, options?: { size?: number; page?: number }): Promise<HeroSmsOtpItem[]>;
  waitForVerificationCode(
    activationId: string | number,
    options?: HeroSmsWaitForCodeOptions,
  ): Promise<HeroSmsVerificationCode>;
}

interface HeroSmsApiErrorPayload {
  title?: string;
  details?: string;
  info?: unknown;
}

interface HeroSmsPriceCandidate {
  service: string;
  country: number;
  cost: number;
  count: number;
}

type HeroSmsOperatorOffer = HeroSmsOperatorOption & {
  freePriceOffers?: unknown;
  verificationsOffers?: unknown;
};

class HeroSmsApiError extends Error {
  readonly action: string;
  readonly httpStatus?: number;
  readonly payload: unknown;
  readonly cause?: unknown;

  constructor(
    action: string,
    message: string,
    options: { httpStatus?: number; payload?: unknown; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "HeroSmsApiError";
    this.action = action;
    this.httpStatus = options.httpStatus;
    this.payload = options.payload;
    this.cause = options.cause;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function ensureApiKeyConfigured(config: HeroSmsProviderConfig): string {
  const apiKey = String(config.apiKey ?? "").trim();
  if (!apiKey) {
    throw new Error("HeroSMS apiKey 未配置");
  }
  return apiKey;
}

function ensureDefaultRequestOptionsConfigured(
  config: HeroSmsProviderConfig,
): HeroSmsNumberRequestOptions {
  if (!config.defaultRequestOptions) {
    throw new Error("HeroSMS defaultRequestOptions 未配置，无法申请手机号");
  }
  return config.defaultRequestOptions;
}

function normalizeBaseUrl(config: HeroSmsProviderConfig): string {
  const baseUrl = String(config.baseUrl ?? HERO_SMS_DEFAULT_BASE_URL).trim();
  if (!baseUrl) {
    throw new Error("HeroSMS baseUrl 未配置");
  }
  return baseUrl;
}

function normalizeNativeApiBaseUrl(config: HeroSmsProviderConfig): string {
  const baseUrl = new URL(normalizeBaseUrl(config));
  return `${baseUrl.origin}${HERO_SMS_NATIVE_API_PATH}`;
}

function buildDispatcher(config: HeroSmsProviderConfig): Dispatcher {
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

async function heroSmsFetch(
  config: HeroSmsProviderConfig,
  action: string,
  input: string | URL,
  init: UndiciRequestInit = {},
) {
  try {
    return await undiciFetch(input, {
      ...init,
      dispatcher: buildDispatcher(config),
    } satisfies UndiciRequestInit);
  } catch (error) {
    throw createTransportError(action, input, error);
  }
}

function normalizeListValue(value?: string | string[]): string | undefined {
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item).trim()).filter(Boolean);
    return items.length > 0 ? items.join(",") : undefined;
  }

  const normalized = String(value ?? "").trim();
  return normalized || undefined;
}

function normalizeCommaSeparatedList(value?: string | string[]): string[] {
  const rawItems = Array.isArray(value)
    ? value.flatMap(item => String(item ?? "").split(","))
    : String(value ?? "").split(",");
  return rawItems
    .map(item => item.trim())
    .filter(Boolean);
}

function setOptionalQuery(
  searchParams: URLSearchParams,
  key: string,
  value: unknown,
): void {
  if (value == null) {
    return;
  }

  if (typeof value === "boolean") {
    searchParams.set(key, value ? "true" : "false");
    return;
  }

  const normalized = String(value).trim();
  if (!normalized) {
    return;
  }

  searchParams.set(key, normalized);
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
  if (normalized === "true" || normalized === "1") {
    return true;
  }
  if (normalized === "false" || normalized === "0") {
    return false;
  }
  return undefined;
}

function isApiErrorPayload(value: unknown): value is HeroSmsApiErrorPayload {
  return isRecord(value) && ("title" in value || "details" in value);
}

function isFailureString(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const normalized = value.trim();
  if (!normalized) {
    return false;
  }
  if (normalized.startsWith("ACCESS_") || normalized.startsWith("STATUS_")) {
    return false;
  }

  return normalized.startsWith("BAD_")
    || normalized.startsWith("NO_")
    || normalized.startsWith("WRONG_")
    || normalized.startsWith("ERROR_")
    || normalized.startsWith("BANNED")
    || normalized === "CHANNELS_LIMIT"
    || normalized === "OPERATORS_NOT_FOUND"
    || normalized === "EARLY_CANCEL_DENIED";
}

function formatPayload(payload: unknown): string {
  if (typeof payload === "string") {
    return payload;
  }

  if (isApiErrorPayload(payload)) {
    const title = String(payload.title ?? "").trim();
    const details = String(payload.details ?? "").trim();
    return [title, details].filter(Boolean).join(": ");
  }

  try {
    return JSON.stringify(payload);
  } catch {
    return String(payload);
  }
}

function createApiError(action: string, payload: unknown, httpStatus?: number): HeroSmsApiError {
  const message = `HeroSMS ${action} 请求失败: ${formatPayload(payload)}`;
  return new HeroSmsApiError(action, message, { httpStatus, payload });
}

function createTransportError(action: string, input: string | URL, error: unknown): HeroSmsApiError {
  const url = new URL(String(input));
  url.searchParams.delete("api_key");
  url.searchParams.delete("apiKey");
  const causeMessage = error instanceof Error && error.message
    ? error.message
    : String(error || "unknown transport error");
  return new HeroSmsApiError(
    action,
    `HeroSMS ${action} 网络请求失败: ${causeMessage}; url=${url.toString()}`,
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

function isNoNumbersPayload(payload: unknown): boolean {
  if (typeof payload === "string") {
    return payload.trim().startsWith("NO_NUMBERS");
  }

  if (isApiErrorPayload(payload)) {
    const title = String(payload.title ?? "").trim();
    const details = String(payload.details ?? "").trim();
    return title === "NO_NUMBERS" || details.includes("NO_NUMBERS");
  }

  if (isRecord(payload)) {
    return Object.values(payload).some((value) => (
      typeof value === "string" && value.trim().includes("NO_NUMBERS")
    ));
  }

  return false;
}

function isNoNumbersError(error: unknown): error is HeroSmsApiError {
  return error instanceof HeroSmsApiError
    && error.action === "getNumberV2"
    && isNoNumbersPayload(error.payload);
}

function isNoNumbersLikeError(error: unknown): boolean {
  return error instanceof HeroSmsApiError
    && (error.action === "getNumberV2" || error.action === "/activations/offers")
    && isNoNumbersPayload(error.payload);
}

function isEarlyCancelDeniedError(error: unknown): error is HeroSmsApiError {
  return error instanceof HeroSmsApiError
    && error.action === "setStatus"
    && formatPayload(error.payload).includes("EARLY_CANCEL_DENIED");
}

function isHeroSmsTransportError(error: unknown): boolean {
  return error instanceof HeroSmsApiError
    && isRecord(error.payload)
    && error.payload.reason === "transport_error";
}

function isRetryableHeroSmsApiError(error: unknown): error is HeroSmsApiError {
  if (!(error instanceof HeroSmsApiError)) {
    return false;
  }
  if (isHeroSmsTransportError(error)) {
    return true;
  }
  return error.httpStatus === 429
    || (typeof error.httpStatus === "number" && error.httpStatus >= 500);
}

function resolveHeroSmsRequestRetryDelayMs(attempt: number): number {
  const delayMs = HERO_SMS_REQUEST_RETRY_BASE_DELAY_MS * Math.max(1, attempt);
  return Math.min(delayMs, HERO_SMS_REQUEST_RETRY_MAX_DELAY_MS);
}

function isRetryableStatusPollError(error: unknown): error is HeroSmsApiError {
  return error instanceof HeroSmsApiError
    && isHeroSmsTransportError(error)
    && ["getActiveActivations", "getStatusV2", "getStatus"].includes(error.action);
}

function formatHeroSmsError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createNoNumbersTimeoutError(error?: HeroSmsApiError): HeroSmsApiError {
  const payload = error?.payload ?? "NO_NUMBERS";
  return new HeroSmsApiError(
    "getNumberV2",
    `HeroSMS getNumberV2 取号超时: ${HERO_SMS_NUMBER_RETRY_TIMEOUT_MS / 1000} 秒内仍无号码: ${formatPayload(payload)}`,
    { httpStatus: error?.httpStatus, payload },
  );
}

function createNoPriceCandidateError(options: HeroSmsNumberRequestOptions): HeroSmsApiError {
  return new HeroSmsApiError(
    "/activations/offers",
    `HeroSMS activations/offers 未找到价格区间内可用档位: service=${ensureServiceConfigured(options)} country=${ensureCountryConfigured(options)} operator=${normalizeListValue(options.operator) ?? ""} minPrice=${resolveMinPrice(options)} maxPrice=${resolveMaxPrice(options)}`,
    {
      payload: {
        reason: "NO_NUMBERS",
        service: ensureServiceConfigured(options),
        country: ensureCountryConfigured(options),
        operator: normalizeListValue(options.operator) ?? null,
        minPrice: resolveMinPrice(options),
        maxPrice: resolveMaxPrice(options),
      },
    },
  );
}

async function requestHeroSmsApi(
  config: HeroSmsProviderConfig,
  action: string,
  query: Record<string, unknown> = {},
): Promise<unknown> {
  const url = new URL(normalizeBaseUrl(config));
  url.searchParams.set("api_key", ensureApiKeyConfigured(config));
  url.searchParams.set("action", action);

  for (const [key, value] of Object.entries(query)) {
    setOptionalQuery(url.searchParams, key, value);
  }

  for (let attempt = 1; attempt <= HERO_SMS_REQUEST_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const response = await heroSmsFetch(config, action, url, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain;q=0.9, */*;q=0.8",
        },
      });
      const payload = await readResponseBody(response);

      if (!response.ok) {
        throw createApiError(action, payload, response.status);
      }
      if (isApiErrorPayload(payload) || isFailureString(payload)) {
        throw createApiError(action, payload, response.status);
      }
      return payload;
    } catch (error) {
      if (!isRetryableHeroSmsApiError(error) || attempt >= HERO_SMS_REQUEST_RETRY_ATTEMPTS) {
        throw error;
      }
      const delayMs = resolveHeroSmsRequestRetryDelayMs(attempt);
      config.logger?.warn("HeroSMS 请求失败，准备重试", {
        action,
        attempt,
        maxAttempts: HERO_SMS_REQUEST_RETRY_ATTEMPTS,
        delayMs,
        message: formatHeroSmsError(error),
      });
      await delay(delayMs);
    }
  }

  throw new Error(`HeroSMS ${action} 请求失败: retry exhausted`);
}

async function requestHeroSmsNativeApi(
  config: HeroSmsProviderConfig,
  path: string,
  query: Record<string, unknown> = {},
): Promise<unknown> {
  const url = new URL(`${normalizeNativeApiBaseUrl(config)}${path}`);
  for (const [key, value] of Object.entries(query)) {
    setOptionalQuery(url.searchParams, key, value);
  }

  for (let attempt = 1; attempt <= HERO_SMS_REQUEST_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const response = await heroSmsFetch(config, path, url, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain;q=0.9, */*;q=0.8",
          Authorization: `ApiKey ${ensureApiKeyConfigured(config)}`,
        },
      });
      const payload = await readResponseBody(response);

      if (!response.ok) {
        throw createApiError(path, payload, response.status);
      }
      if (isApiErrorPayload(payload) || isFailureString(payload)) {
        throw createApiError(path, payload, response.status);
      }
      return payload;
    } catch (error) {
      if (!isRetryableHeroSmsApiError(error) || attempt >= HERO_SMS_REQUEST_RETRY_ATTEMPTS) {
        throw error;
      }
      const delayMs = resolveHeroSmsRequestRetryDelayMs(attempt);
      config.logger?.warn("HeroSMS 原生接口请求失败，准备重试", {
        path,
        attempt,
        maxAttempts: HERO_SMS_REQUEST_RETRY_ATTEMPTS,
        delayMs,
        message: formatHeroSmsError(error),
      });
      await delay(delayMs);
    }
  }

  throw new Error(`HeroSMS ${path} 请求失败: retry exhausted`);
}

function ensureServiceConfigured(options: HeroSmsNumberRequestOptions): string {
  const service = String(options.service ?? "").trim();
  if (!service) {
    throw new Error("HeroSMS service 未配置");
  }
  return service;
}

function ensureCountryConfigured(options: HeroSmsNumberRequestOptions): number {
  const country = Number(options.country);
  if (!Number.isFinite(country)) {
    throw new Error("HeroSMS country 未配置或格式不正确");
  }
  return country;
}

function resolveMinPrice(options: HeroSmsNumberRequestOptions): number {
  const minPrice = Number(options.minPrice ?? 0);
  return Number.isFinite(minPrice) && minPrice > 0 ? minPrice : 0;
}

function resolveMaxPrice(options: HeroSmsNumberRequestOptions): number | undefined {
  const maxPrice = Number(options.maxPrice);
  return Number.isFinite(maxPrice) && maxPrice >= 0 ? maxPrice : undefined;
}

function normalizeActivationId(activationId: string | number): string {
  const normalized = String(activationId ?? "").trim();
  if (!normalized) {
    throw new Error("HeroSMS activationId 不能为空");
  }
  return normalized;
}

function parseHeroSmsDate(value: unknown): Date | undefined {
  if (value == null) {
    return undefined;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : undefined;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return undefined;
    }
    const timestamp = Math.abs(value) < 1e12 ? value * 1000 : value;
    const parsed = new Date(timestamp);
    return Number.isFinite(parsed.getTime()) ? parsed : undefined;
  }

  const normalized = String(value).trim();
  if (!normalized) {
    return undefined;
  }
  if (/^\d+$/.test(normalized)) {
    const numericValue = Number(normalized);
    const timestamp = normalized.length <= 10 ? numericValue * 1000 : numericValue;
    const parsed = new Date(timestamp);
    return Number.isFinite(parsed.getTime()) ? parsed : undefined;
  }

  const heroUtcMatch = normalized.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (heroUtcMatch) {
    const [, year, month, day, hour, minute, second] = heroUtcMatch;
    return new Date(Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    ));
  }

  const parsedTimestamp = Date.parse(normalized);
  return Number.isFinite(parsedTimestamp) ? new Date(parsedTimestamp) : undefined;
}

function normalizeActivation(payload: unknown, source = "getNumberV2"): HeroSmsActivation {
  if (!isRecord(payload)) {
    throw new Error(`HeroSMS ${source} 返回格式异常: ${formatPayload(payload)}`);
  }

  const activationId = String(payload.activationId ?? "").trim();
  const phoneNumber = String(payload.phoneNumber ?? "").replace(/^\+/, "").trim();
  if (!activationId || !phoneNumber) {
    throw new Error(`HeroSMS ${source} 返回缺少 activationId 或 phoneNumber: ${formatPayload(payload)}`);
  }

  return {
    activationId,
    phoneNumber,
    expiresAt: parseHeroSmsDate(payload.activationEndTime),
    activationCost: parseOptionalNumber(payload.activationCost),
    currency: parseOptionalInteger(payload.currency),
    countryCode: parseOptionalInteger(payload.countryCode),
    countryPhoneCode: parseOptionalInteger(payload.countryPhoneCode),
    canGetAnotherSms: parseOptionalBoolean(payload.canGetAnotherSms),
    canRequestAnotherSms: parseOptionalBoolean(payload.canGetAnotherSms),
    activationTime: parseHeroSmsDate(payload.activationTime),
    activationEndTime: parseHeroSmsDate(payload.activationEndTime),
    activationOperator: String(payload.activationOperator ?? "").trim() || undefined,
  };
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

function pickPriceCandidates(
  candidates: HeroSmsPriceCandidate[],
  options: HeroSmsNumberRequestOptions,
): HeroSmsPriceCandidate[] {
  const service = ensureServiceConfigured(options);
  const country = ensureCountryConfigured(options);
  const minPrice = resolveMinPrice(options);
  const maxPrice = resolveMaxPrice(options);

  return candidates
    .filter(candidate => candidate.service === service && candidate.country === country)
    .filter(candidate => candidate.cost >= minPrice)
    .filter(candidate => maxPrice == null || candidate.cost <= maxPrice)
    .sort((left, right) => left.cost - right.cost || right.count - left.count);
}

function normalizeActivationOfferCandidates(
  payload: unknown,
  options: HeroSmsNumberRequestOptions,
): HeroSmsPriceCandidate[] {
  if (!isRecord(payload)) {
    throw new Error(`HeroSMS activations/offers 返回格式异常: ${formatPayload(payload)}`);
  }
  const data = (payload as HeroSmsActivationOffersPayload).data;
  if (!isRecord(data)) {
    throw new Error(`HeroSMS activations/offers 返回缺少 data: ${formatPayload(payload)}`);
  }

  const service = ensureServiceConfigured(options);
  const country = ensureCountryConfigured(options);
  const offer = data[service]?.[String(country)];
  if (!isRecord(offer)) {
    return [];
  }

  const priceMap = (offer as HeroSmsActivationOffer).map;
  if (!isRecord(priceMap)) {
    return [];
  }

  const candidates: HeroSmsPriceCandidate[] = [];
  for (const [price, countValue] of Object.entries(priceMap)) {
    const cost = parseOptionalNumber(price);
    const count = parseOptionalInteger(countValue) ?? 0;
    if (cost == null || count <= 0) {
      continue;
    }
    candidates.push({
      service,
      country,
      cost,
      count,
    });
  }
  return candidates;
}

function normalizeOperatorName(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeCountriesPayload(payload: unknown): HeroSmsCountryOption[] {
  const rawItems = Array.isArray(payload)
    ? payload
    : isRecord(payload)
      ? Object.values(payload)
      : [];
  return rawItems
    .map((item): HeroSmsCountryOption | null => {
      if (!isRecord(item)) {
        return null;
      }
      const rawCountry = item as HeroSmsCountryPayload;
      const id = parseOptionalInteger(rawCountry.id);
      if (id == null) {
        return null;
      }
      const visible = parseOptionalInteger(rawCountry.visible) !== 0;
      const retry = parseOptionalInteger(rawCountry.retry) !== 0;
      return {
        id,
        rus: String(rawCountry.rus ?? "").trim(),
        eng: String(rawCountry.eng ?? "").trim(),
        chn: String(rawCountry.chn ?? "").trim(),
        visible,
        retry,
        disabled: !visible || !retry,
      };
    })
    .filter((item): item is HeroSmsCountryOption => item != null)
    .sort((left, right) => left.id - right.id);
}

function sumNumericLeafValues(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  if (Array.isArray(value)) {
    return value.reduce<number>((sum, item) => sum + sumNumericLeafValues(item), 0);
  }
  if (isRecord(value)) {
    return Object.values(value).reduce<number>((sum, item) => sum + sumNumericLeafValues(item), 0);
  }
  return 0;
}

function normalizePriceOfferCandidates(value: unknown): Array<{ cost: number; count: number }> {
  if (!isRecord(value)) {
    return [];
  }
  return Object.entries(value)
    .map(([price, countValue]) => {
      const cost = parseOptionalNumber(price);
      const count = parseOptionalInteger(countValue) ?? 0;
      return cost == null || count <= 0 ? null : { cost, count };
    })
    .filter((item): item is { cost: number; count: number } => item != null);
}

function resolveOperatorOfferCount(operator: HeroSmsLeftMenuOperator): number {
  return Math.max(
    parseOptionalInteger(operator.activationsCount) ?? 0,
    parseOptionalInteger(operator.countPhysical) ?? 0,
    sumNumericLeafValues(operator.freePriceOffers),
    sumNumericLeafValues(operator.verificationsOffers),
  );
}

function normalizeLeftMenuOperatorOffers(
  payload: unknown,
  service: string,
): HeroSmsOperatorOffer[] {
  if (!isRecord(payload)) {
    return [];
  }
  const root = isRecord(payload.data) ? payload.data : payload;
  const serviceOffers = root[service];
  const source = isRecord(serviceOffers)
    ? serviceOffers as HeroSmsLeftMenuServiceOffers
    : Object.values(root).find((item): item is HeroSmsLeftMenuServiceOffers => (
      isRecord(item) && Array.isArray((item as HeroSmsLeftMenuServiceOffers).operators)
    ));
  if (!source || !Array.isArray(source.operators)) {
    return [];
  }

  return source.operators
    .map((operator): HeroSmsOperatorOffer | null => {
      const name = String(operator.name ?? "").trim();
      if (!name) {
        return null;
      }
      const availableCount = resolveOperatorOfferCount(operator);
      return {
        name,
        localName: String(operator.localName ?? name).trim() || name,
        availableCount,
        disabled: availableCount <= 0,
        freePriceOffers: operator.freePriceOffers,
        verificationsOffers: operator.verificationsOffers,
      };
    })
    .filter((item): item is HeroSmsOperatorOffer => item != null);
}

function toOperatorOption(operator: HeroSmsOperatorOffer): HeroSmsOperatorOption {
  return {
    name: operator.name,
    localName: operator.localName,
    availableCount: operator.availableCount,
    disabled: operator.disabled,
  };
}

async function getHeroSmsOperatorOffers(
  config: Pick<HeroSmsProviderConfig, "apiKey" | "baseUrl" | "proxyUrl" | "logger">,
  options: Pick<HeroSmsNumberRequestOptions, "service" | "country">,
): Promise<HeroSmsOperatorOffer[]> {
  const service = ensureServiceConfigured(options);
  const country = ensureCountryConfigured(options);
  const payload = await requestHeroSmsNativeApi(
    config as HeroSmsProviderConfig,
    `/left-menu/service/${encodeURIComponent(service)}/country/${country}/offers`,
  );
  return normalizeLeftMenuOperatorOffers(payload, service);
}

export async function getHeroSmsCountries(
  config: Pick<HeroSmsProviderConfig, "apiKey" | "baseUrl" | "proxyUrl" | "logger">,
): Promise<HeroSmsCountryOption[]> {
  const payload = await requestHeroSmsApi(config as HeroSmsProviderConfig, "getCountries");
  return normalizeCountriesPayload(payload);
}

export async function getHeroSmsOperators(
  config: Pick<HeroSmsProviderConfig, "apiKey" | "baseUrl" | "proxyUrl" | "logger">,
  options: Pick<HeroSmsNumberRequestOptions, "service" | "country">,
): Promise<HeroSmsOperatorOption[]> {
  return (await getHeroSmsOperatorOffers(config, options)).map(toOperatorOption);
}

export async function getHeroSmsAvailability(
  config: Pick<HeroSmsProviderConfig, "apiKey" | "baseUrl" | "proxyUrl" | "logger">,
  options: HeroSmsNumberRequestOptions,
): Promise<HeroSmsAvailability> {
  const providerConfig = config as HeroSmsProviderConfig;
  const resolvedOptions = {
    ...options,
    operator: normalizeListValue(options.operator),
  };
  const activeActivation = await findReusableActiveActivation(providerConfig, resolvedOptions);
  if (activeActivation) {
    return {
      available: true,
      availableCount: 1,
      price: activeActivation.activationCost,
      source: "active",
    };
  }

  const requestedOperators = normalizeCommaSeparatedList(resolvedOptions.operator);
  const candidates = requestedOperators.length > 0
    ? await resolveOperatorPriceCandidates(providerConfig, resolvedOptions, requestedOperators)
    : await resolveCountryPriceCandidates(providerConfig, resolvedOptions);
  const selectableCandidates = pickPriceCandidates(candidates, resolvedOptions);
  const availableCount = selectableCandidates.reduce((sum, candidate) => sum + Math.max(0, candidate.count), 0);
  return {
    available: availableCount > 0,
    availableCount,
    price: selectableCandidates[0]?.cost,
    source: "offers",
  };
}

async function resolveNumberRequestOptionCandidates(
  config: HeroSmsProviderConfig,
  options: HeroSmsNumberRequestOptions,
): Promise<HeroSmsNumberRequestOptions[]> {
  const resolvedOptions = {
    ...options,
    operator: normalizeListValue(options.operator),
  };
  const minPrice = resolveMinPrice(resolvedOptions);
  const maxPrice = resolveMaxPrice(resolvedOptions);
  const requestedOperators = normalizeCommaSeparatedList(resolvedOptions.operator);
  if (minPrice <= 0 && maxPrice == null && requestedOperators.length <= 0) {
    return [resolvedOptions];
  }

  const candidates = requestedOperators.length > 0
    ? await resolveOperatorPriceCandidates(config, resolvedOptions, requestedOperators)
    : await resolveCountryPriceCandidates(config, resolvedOptions);
  if (!candidates.length) {
    throw createNoPriceCandidateError(resolvedOptions);
  }

  config.logger?.info("HeroSMS 已读取价格区间内可用档位", {
    service: ensureServiceConfigured(resolvedOptions),
    country: ensureCountryConfigured(resolvedOptions),
    operator: normalizeListValue(resolvedOptions.operator) ?? null,
    minPrice,
    maxPrice,
    candidatePrices: candidates.map(candidate => candidate.cost),
    candidateCount: candidates.length,
  });

  return candidates.map(candidate => ({
    ...resolvedOptions,
    maxPrice: candidate.cost,
    fixedPrice: true,
  }));
}

async function resolveCountryPriceCandidates(
  config: HeroSmsProviderConfig,
  options: HeroSmsNumberRequestOptions,
): Promise<HeroSmsPriceCandidate[]> {
  const payload = await requestHeroSmsNativeApi(config, "/activations/offers", {
    services: ensureServiceConfigured(options),
    countries: ensureCountryConfigured(options),
  });
  return pickPriceCandidates(
    normalizeActivationOfferCandidates(payload, options),
    options,
  );
}

async function resolveOperatorPriceCandidates(
  config: HeroSmsProviderConfig,
  options: HeroSmsNumberRequestOptions,
  requestedOperators: string[],
): Promise<HeroSmsPriceCandidate[]> {
  const service = ensureServiceConfigured(options);
  const country = ensureCountryConfigured(options);
  const requestedOperatorNames = new Set(requestedOperators.map(normalizeOperatorName));
  const operatorOffers = await getHeroSmsOperatorOffers(config, options);
  const matchedOperators = operatorOffers.filter(operator => requestedOperatorNames.has(normalizeOperatorName(operator.name)));

  const missingOperators = requestedOperators.filter(operator => (
    !matchedOperators.some(item => normalizeOperatorName(item.name) === normalizeOperatorName(operator))
  ));
  if (missingOperators.length) {
    throw new HeroSmsApiError(
      "/left-menu/offers",
      `HeroSMS left-menu 未找到指定运营商: country=${country} operator=${missingOperators.join(",")}`,
      {
        payload: {
          reason: "OPERATORS_NOT_FOUND",
          country,
          requestedOperators,
          availableOperators: operatorOffers.map(operator => operator.name),
        },
      },
    );
  }

  const candidates = matchedOperators.flatMap((operator) => [
    ...normalizePriceOfferCandidates(operator.freePriceOffers),
    ...normalizePriceOfferCandidates(operator.verificationsOffers),
  ]).map(candidate => ({
    service,
    country,
    cost: candidate.cost,
    count: candidate.count,
  }));

  return pickPriceCandidates(candidates, options);
}

function normalizeStatusPayload(payload: unknown): string | HeroSmsStatusPayload {
  if (typeof payload === "string") {
    return payload.trim();
  }
  if (!isRecord(payload)) {
    throw new Error(`HeroSMS getStatusV2 返回格式异常: ${formatPayload(payload)}`);
  }
  return payload as HeroSmsStatusPayload;
}

function extractCodeFromText(text?: string): string | undefined {
  const normalized = String(text ?? "").trim();
  if (!normalized) {
    return undefined;
  }
  return normalized.match(HERO_SMS_CODE_PATTERN)?.[1];
}

function extractCodeFromStatusPayload(payload: string | HeroSmsStatusPayload): HeroSmsVerificationCode | null {
  if (typeof payload === "string") {
    if (payload.startsWith("STATUS_OK:")) {
      const text = payload.slice("STATUS_OK:".length).trim();
      const code = extractCodeFromText(text) ?? text;
      if (!code) {
        return null;
      }
      return {
        code,
        source: "status",
        text,
        rawStatus: payload,
      };
    }
    return null;
  }

  const smsCode = String(payload.sms?.code ?? "").trim() || extractCodeFromText(payload.sms?.text);
  if (smsCode) {
    return {
      code: smsCode,
      source: "sms",
      text: payload.sms?.text,
      receivedAt: parseHeroSmsDate(payload.sms?.dateTime),
      verificationType: payload.verificationType,
      rawStatus: payload,
    };
  }

  const callCode = String(payload.call?.code ?? "").trim() || extractCodeFromText(payload.call?.text);
  if (callCode) {
    return {
      code: callCode,
      source: "call",
      text: payload.call?.text,
      receivedAt: parseHeroSmsDate(payload.call?.dateTime),
      verificationType: payload.verificationType,
      rawStatus: payload,
    };
  }

  return null;
}

function normalizeAllSmsPayload(payload: unknown): HeroSmsOtpItem[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord) as HeroSmsOtpItem[];
  }
  if (!isRecord(payload)) {
    throw new Error(`HeroSMS getAllSms 返回格式异常: ${formatPayload(payload)}`);
  }
  const data = (payload as HeroSmsAllSmsPayload).data;
  if (!Array.isArray(data)) {
    return [];
  }
  return data.filter(isRecord) as HeroSmsOtpItem[];
}

function buildVerificationFromOtpItem(item: HeroSmsOtpItem): HeroSmsVerificationCode | null {
  const code = String(item.code ?? "").trim() || extractCodeFromText(item.text);
  if (!code) {
    return null;
  }
  const source = String(item.type || "sms").toLowerCase() === "call" ? "call" : "sms";
  return {
    code,
    source,
    text: item.text,
    receivedAt: parseHeroSmsDate(item.date),
    rawStatus: item,
  };
}

function normalizeOtpSnapshot(item: HeroSmsOtpItem): DeliveredActivationSnapshot {
  return {
    activationStatus: "otp",
    smsId: String(item.id ?? "").trim() || undefined,
    smsCode: String(item.code ?? "").trim() || extractCodeFromText(item.text),
    smsText: String(item.text ?? "").trim() || undefined,
    smsDate: String(item.date ?? "").trim() || undefined,
  };
}

function isFreshOtpSnapshot(
  previous: DeliveredActivationSnapshot | undefined,
  current: DeliveredActivationSnapshot,
): boolean {
  if (!current.smsCode && !current.smsText) {
    return false;
  }
  if (!previous) {
    return true;
  }
  if (current.smsId && previous.smsId && current.smsId === previous.smsId) {
    return false;
  }
  if (current.smsCode && previous.smsCode && current.smsCode === previous.smsCode) {
    return false;
  }
  const order = compareOtpSnapshotOrder(current, previous);
  if (order != null) {
    return order > 0;
  }
  return false;
}

function pickFreshOtpVerification(
  items: HeroSmsOtpItem[],
  previous: DeliveredActivationSnapshot | undefined,
): { verification: HeroSmsVerificationCode; snapshot: DeliveredActivationSnapshot } | null {
  let candidates = [...items]
    .filter(item => String(item.type || "sms").toLowerCase() !== "call")
    .sort((left, right) => {
      const rightDate = Date.parse(String(right.date || ""));
      const leftDate = Date.parse(String(left.date || ""));
      if (Number.isFinite(rightDate) || Number.isFinite(leftDate)) {
        return (Number.isFinite(rightDate) ? rightDate : 0) - (Number.isFinite(leftDate) ? leftDate : 0);
      }
      return Number(String(right.id || 0)) - Number(String(left.id || 0));
    });

  if (previous) {
    const previousIndex = candidates.findIndex((item) => isSameOtpSnapshot(previous, normalizeOtpSnapshot(item)));
    if (previousIndex >= 0) {
      candidates = candidates.slice(0, previousIndex);
    }
  }

  for (const item of candidates) {
    const snapshot = normalizeOtpSnapshot(item);
    if (!isFreshOtpSnapshot(previous, snapshot)) {
      continue;
    }
    const verification = buildVerificationFromOtpItem(item);
    if (verification) {
      return { verification, snapshot };
    }
  }
  return null;
}

function normalizeActiveActivationSnapshot(payload: HeroSmsActiveActivation): DeliveredActivationSnapshot {
  return {
    activationStatus: String(payload.activationStatus ?? "").trim(),
    smsCode: String(payload.smsCode ?? "").trim() || undefined,
    smsText: String(payload.smsText ?? "").trim() || undefined,
    smsId: String(payload.lastSmsId ?? payload.last_sms_id ?? "").trim() || undefined,
    smsDate: String(payload.receiveSmsDate ?? "").trim() || undefined,
    repeated: parseOptionalInteger(payload.repeated),
  };
}

function isSameOtpSnapshot(
  left: DeliveredActivationSnapshot,
  right: DeliveredActivationSnapshot,
): boolean {
  if (left.smsId && right.smsId) {
    return left.smsId === right.smsId;
  }
  if (left.smsDate && right.smsDate && left.smsDate === right.smsDate) {
    return true;
  }
  return Boolean(
    left.smsCode
    && right.smsCode
    && left.smsCode === right.smsCode
    && String(left.smsText || "") === String(right.smsText || ""),
  );
}

function compareOtpSnapshotOrder(
  current: DeliveredActivationSnapshot,
  previous: DeliveredActivationSnapshot,
): number | null {
  const currentDate = Date.parse(String(current.smsDate || ""));
  const previousDate = Date.parse(String(previous.smsDate || ""));
  if (Number.isFinite(currentDate) && Number.isFinite(previousDate)) {
    return currentDate - previousDate;
  }

  const currentId = parseNumericId(current.smsId);
  const previousId = parseNumericId(previous.smsId);
  if (currentId != null && previousId != null) {
    return currentId - previousId;
  }

  return null;
}

function parseNumericId(value: string | undefined): number | null {
  const normalized = String(value || "").trim();
  if (!/^\d+$/.test(normalized)) {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function isTerminalActivationStatus(status: string): boolean {
  const normalized = status.trim().toLowerCase();
  return normalized ? HERO_SMS_TERMINAL_ACTIVATION_STATUSES.has(normalized) : false;
}

function isFreshActiveActivationSnapshot(
  previous: DeliveredActivationSnapshot | undefined,
  current: DeliveredActivationSnapshot,
): boolean {
  if (isTerminalActivationStatus(current.activationStatus)) {
    return false;
  }
  if (!current.smsCode && !current.smsText) {
    return false;
  }
  if (!previous) {
    return true;
  }
  if (
    current.smsCode
    && previous.smsCode
    && current.smsCode === previous.smsCode
    && String(current.smsText || "") === String(previous.smsText || "")
  ) {
    return false;
  }
  if (current.repeated != null && previous.repeated != null && current.repeated > previous.repeated) {
    return true;
  }
  if (current.smsCode && current.smsCode !== previous.smsCode) {
    return true;
  }
  if (current.smsText && current.smsText !== previous.smsText) {
    return true;
  }
  return current.activationStatus !== previous.activationStatus;
}

function buildVerificationFromActiveActivation(
  activation: HeroSmsActiveActivation,
): HeroSmsVerificationCode | null {
  const snapshot = normalizeActiveActivationSnapshot(activation);
  if (!snapshot.smsCode && !snapshot.smsText) {
    return null;
  }
  const code = snapshot.smsCode ?? extractCodeFromText(snapshot.smsText);
  if (!code) {
    return null;
  }
  return {
    code,
    source: "sms",
    text: snapshot.smsText,
    rawStatus: activation,
  };
}

interface HeroSmsActivationCandidate extends HeroSmsActivation {
  deliveredSnapshot?: DeliveredActivationSnapshot;
}

async function fetchActiveActivations(config: HeroSmsProviderConfig): Promise<HeroSmsActiveActivation[]> {
  try {
    const payload = await requestHeroSmsApi(config, "getActiveActivations", {
      start: 0,
      limit: 100,
    });
    if (!isRecord(payload)) {
      throw new Error(`HeroSMS getActiveActivations 返回格式异常: ${formatPayload(payload)}`);
    }

    const data = (payload as HeroSmsActiveActivationsPayload).data;
    if (!Array.isArray(data)) {
      throw new Error(`HeroSMS getActiveActivations 返回缺少 data 数组: ${formatPayload(payload)}`);
    }

    return data;
  } catch (error) {
    if (isNoActivationsError(error)) {
      return [];
    }
    throw error;
  }
}

async function fetchActiveActivation(
  config: HeroSmsProviderConfig,
  activationId: string,
): Promise<HeroSmsActiveActivation | null> {
  const data = await fetchActiveActivations(config);
  return data.find((item) => String(item?.activationId ?? "").trim() === activationId) ?? null;
}

async function findReusableActiveActivation(
  config: HeroSmsProviderConfig,
  options: HeroSmsNumberRequestOptions,
): Promise<HeroSmsActivationCandidate | null> {
  const data = await fetchActiveActivations(config);
  const ignoredActivationIds = config.ignoredActivationIds ?? new Set<string>();
  const reusable = data.find((item) => {
    const activationId = String(item?.activationId ?? "").trim();
    return Boolean(activationId) && !ignoredActivationIds.has(activationId) && isReusableActiveActivation(item, options);
  }) ?? null;

  config.logger?.info("HeroSMS 已购买 active 号码检查完成", {
    activeCount: data.length,
    ignoredActiveCount: data.filter(item => ignoredActivationIds.has(String(item?.activationId ?? "").trim())).length,
    reusable: Boolean(reusable),
    service: options.service,
    country: options.country,
  });

  if (!reusable) {
    return null;
  }

  const snapshot = normalizeActiveActivationSnapshot(reusable);
  const activation: HeroSmsActivationCandidate = {
    ...normalizeActivation(reusable, "getActiveActivations"),
    reusedExisting: true,
    deliveredSnapshot: snapshot.smsCode || snapshot.smsText ? snapshot : undefined,
  };
  config.logger?.info("HeroSMS 复用已购买 active 号码", {
    activationId: activation.activationId,
    service: options.service,
    country: options.country,
    requestedOperator: normalizeListValue(options.operator) ?? null,
    activationOperator: activation.activationOperator ?? null,
    activationStatus: reusable.activationStatus ?? "",
    repeated: reusable.repeated ?? "",
  });
  return activation;
}

function isNoActivationsError(error: unknown): error is HeroSmsApiError {
  return error instanceof HeroSmsApiError
    && error.action === "getActiveActivations"
    && isNoActivationsPayload(error.payload);
}

function isNoActivationsPayload(payload: unknown): boolean {
  if (typeof payload === "string") {
    const normalized = payload.trim();
    return normalized === "NO_ACTIVATIONS" || normalized.startsWith("NO_ACTIVATIONS");
  }
  if (isApiErrorPayload(payload)) {
    const title = String(payload.title ?? "").trim();
    const details = String(payload.details ?? "").trim();
    return title === "NO_ACTIVATIONS" || details.includes("NO_ACTIVATIONS");
  }
  return false;
}

function isReusableActiveActivation(
  activation: HeroSmsActiveActivation,
  options: HeroSmsNumberRequestOptions,
): boolean {
  const activationId = String(activation.activationId ?? "").trim();
  const phoneNumber = String(activation.phoneNumber ?? "").replace(/^\+/, "").trim();
  if (!activationId || !phoneNumber) {
    return false;
  }

  const serviceCode = String(activation.serviceCode ?? "").trim();
  if (serviceCode && serviceCode !== ensureServiceConfigured(options)) {
    return false;
  }

  const countryCode = parseOptionalInteger(activation.countryCode);
  if (countryCode != null && countryCode !== ensureCountryConfigured(options)) {
    return false;
  }

  const requestedOperators = normalizeCommaSeparatedList(options.operator).map(normalizeOperatorName);
  if (requestedOperators.length) {
    const activationOperator = normalizeOperatorName(activation.activationOperator);
    if (!activationOperator || !requestedOperators.includes(activationOperator)) {
      return false;
    }
  }

  const expiresAt = parseHeroSmsDate(activation.activationEndTime);
  if (expiresAt && Date.now() >= expiresAt.getTime()) {
    return false;
  }

  const status = String(activation.activationStatus ?? "").trim();
  return !isTerminalActivationStatus(status);
}

function resolvePollAttempts(
  config: HeroSmsProviderConfig,
  options?: HeroSmsWaitForCodeOptions,
): number {
  const attempts = options?.pollAttempts ?? config.pollAttempts ?? HERO_SMS_DEFAULT_POLL_ATTEMPTS;
  return attempts > 0 ? Math.floor(attempts) : HERO_SMS_DEFAULT_POLL_ATTEMPTS;
}

function resolvePollIntervalMs(
  config: HeroSmsProviderConfig,
  options?: HeroSmsWaitForCodeOptions,
): number {
  const intervalMs = options?.pollIntervalMs ?? config.pollIntervalMs ?? HERO_SMS_DEFAULT_POLL_INTERVAL_MS;
  return intervalMs > 0 ? Math.floor(intervalMs) : HERO_SMS_DEFAULT_POLL_INTERVAL_MS;
}

function resolveResendIntervalMs(options?: HeroSmsWaitForCodeOptions): number {
  const intervalMs = options?.resendIntervalMs ?? HERO_SMS_RESEND_INTERVAL_MS;
  return intervalMs > 0 ? Math.floor(intervalMs) : HERO_SMS_RESEND_INTERVAL_MS;
}

function resolveMaxResendAttempts(options?: HeroSmsWaitForCodeOptions): number {
  const attempts = options?.maxResendAttempts ?? HERO_SMS_MAX_RESEND_ATTEMPTS;
  return attempts > 0 ? Math.floor(attempts) : HERO_SMS_MAX_RESEND_ATTEMPTS;
}

function resolveWaitTimeoutMs(options?: HeroSmsWaitForCodeOptions): number | undefined {
  const timeoutMs = Number(options?.waitTimeoutMs);
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.floor(timeoutMs) : undefined;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function delayWithStopCheck(ms: number, assertNotStopped?: () => Promise<void>): Promise<void> {
  const totalMs = Math.max(0, Number(ms) || 0);
  const chunkMs = Math.min(250, Math.max(50, totalMs || 50));
  let remainingMs = totalMs;

  await assertNotStopped?.();
  while (remainingMs > 0) {
    const sleepMs = Math.min(chunkMs, remainingMs);
    await delay(sleepMs);
    remainingMs -= sleepMs;
    await assertNotStopped?.();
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

function logHeroSmsPolling(
  config: HeroSmsProviderConfig,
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
  config.logger?.wait?.("HeroSMS 短信验证码轮询中", {
    activationId: meta.activationId,
    attempt: meta.attempt,
    pollAttempts: meta.pollAttempts,
    waitTimeoutMs: meta.waitTimeoutMs ?? null,
    resendAttempts: meta.resendAttempts,
  });
}

function buildNumberRequestQuery(options: HeroSmsNumberRequestOptions): Record<string, unknown> {
  return {
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
    operator: normalizeListValue(options.operator),
    maxPrice: options.maxPrice,
    fixedPrice: options.fixedPrice,
    ref: options.ref,
    phoneException: normalizeListValue(options.phoneException),
  };
}

async function requestHeroSmsNumberWithRetry(
  config: HeroSmsProviderConfig,
  options: HeroSmsNumberRequestOptions,
): Promise<unknown> {
  const deadline = Date.now() + HERO_SMS_NUMBER_RETRY_TIMEOUT_MS;
  let lastNoNumbersError: HeroSmsApiError | undefined;

  while (true) {
    try {
      const resolvedOptionCandidates = await resolveNumberRequestOptionCandidates(config, options);
      let lastCandidateNoNumbersError: HeroSmsApiError | undefined;

      for (const resolvedOptions of resolvedOptionCandidates) {
        try {
          const requestQuery = buildNumberRequestQuery(resolvedOptions);
          config.logger?.info("HeroSMS 准备购买手机号", {
            service: requestQuery.service,
            country: requestQuery.country,
            operator: requestQuery.operator ?? null,
            maxPrice: requestQuery.maxPrice ?? null,
            fixedPrice: requestQuery.fixedPrice ?? false,
          });
          return await requestHeroSmsApi(config, "getNumberV2", requestQuery);
        } catch (error) {
          if (!isNoNumbersError(error)) {
            throw error;
          }
          lastCandidateNoNumbersError = error;
          lastNoNumbersError = error;
          config.logger?.warn("HeroSMS 当前价格档无号码，尝试下一个可用档位", {
            service: ensureServiceConfigured(resolvedOptions),
            country: ensureCountryConfigured(resolvedOptions),
            operator: normalizeListValue(resolvedOptions.operator) ?? null,
            fixedPrice: resolvedOptions.fixedPrice ?? false,
            maxPrice: resolvedOptions.maxPrice ?? null,
            message: formatHeroSmsError(error),
          });
        }
      }

      if (lastCandidateNoNumbersError) {
        throw lastCandidateNoNumbersError;
      }
    } catch (error) {
      if (!isNoNumbersLikeError(error)) {
        throw error;
      }
      lastNoNumbersError = error instanceof HeroSmsApiError ? error : undefined;
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw createNoNumbersTimeoutError(lastNoNumbersError);
    }
    await delay(Math.min(HERO_SMS_NUMBER_RETRY_INTERVAL_MS, remainingMs));
  }
}

export function createHeroSmsProvider(config: HeroSmsProviderConfig): HeroSmsProvider {
  ensureApiKeyConfigured(config);
  const deliveredActivationSnapshotById = new Map<string, DeliveredActivationSnapshot>();
  const ignoredActivationIds = config.ignoredActivationIds ?? new Set<string>();
  config.ignoredActivationIds = ignoredActivationIds;

  const provider: HeroSmsProvider = {
    cancelAndWithdrawMinAgeMs: HERO_SMS_CANCEL_AND_WITHDRAW_MIN_AGE_MS,

    setLogger(logger?: RunLogger): void {
      config.logger = logger;
    },

    async requestActivation(): Promise<HeroSmsActivation> {
      return provider.requestPhoneNumber(ensureDefaultRequestOptionsConfigured(config));
    },

    async requestPhoneNumber(options: HeroSmsNumberRequestOptions): Promise<HeroSmsActivation> {
      const reusableActivation = await findReusableActiveActivation(config, options);
      if (reusableActivation) {
        if (reusableActivation.deliveredSnapshot) {
          deliveredActivationSnapshotById.set(reusableActivation.activationId, reusableActivation.deliveredSnapshot);
        }
        return reusableActivation;
      }

      const payload = await requestHeroSmsNumberWithRetry(config, options);
      return normalizeActivation(payload);
    },

    async markActivationReady(activationId: string | number): Promise<string> {
      const payload = await requestHeroSmsApi(config, "setStatus", {
        id: normalizeActivationId(activationId),
        status: 1,
      });
      return String(payload);
    },

    async requestAnotherSms(activationId: string | number): Promise<string> {
      const payload = await requestHeroSmsApi(config, "setStatus", {
        id: normalizeActivationId(activationId),
        status: 3,
      });
      return String(payload);
    },

    async completeActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      const payload = await requestHeroSmsApi(config, "setStatus", {
        id: normalizedActivationId,
        status: 6,
      });
      deliveredActivationSnapshotById.delete(normalizedActivationId);
      return String(payload);
    },

    ignoreActivation(activationId: string | number): void {
      ignoredActivationIds.add(normalizeActivationId(activationId));
    },

    async cancelAndWithdraw(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      const payload = await requestHeroSmsApi(config, "setStatus", {
        id: normalizedActivationId,
        status: 8,
      });
      deliveredActivationSnapshotById.delete(normalizedActivationId);
      return String(payload);
    },

    async cancelActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      try {
        return await provider.cancelAndWithdraw(normalizedActivationId);
      } catch (error) {
        if (isEarlyCancelDeniedError(error)) {
          throw error;
        }
        ignoredActivationIds.delete(normalizedActivationId);
        throw error;
      }
    },

    handleBackgroundCancelResult(event): void {
      if (event.error) {
        config.logger?.warn("HeroSMS 后台取消 activation 失败，保留本地忽略避免继续复用", {
          activationId: event.activationId,
          reason: event.reason,
          message: formatHeroSmsError(event.error),
        });
        return;
      }
      config.logger?.info("HeroSMS 后台取消 activation 完成", {
        activationId: event.activationId,
        reason: event.reason,
        result: event.result ?? "",
      });
    },

    async getActivationStatus(activationId: string | number): Promise<string> {
      const payload = await requestHeroSmsApi(config, "getStatus", {
        id: normalizeActivationId(activationId),
      });
      return String(payload).trim();
    },

    async getActivationStatusV2(activationId: string | number): Promise<string | HeroSmsStatusPayload> {
      const payload = await requestHeroSmsApi(config, "getStatusV2", {
        id: normalizeActivationId(activationId),
      });
      return normalizeStatusPayload(payload);
    },

    async getAllSms(activationId: string | number, options: { size?: number; page?: number } = {}): Promise<HeroSmsOtpItem[]> {
      const payload = await requestHeroSmsApi(config, "getAllSms", {
        id: normalizeActivationId(activationId),
        size: options.size ?? 20,
        page: options.page ?? 1,
      });
      return normalizeAllSmsPayload(payload);
    },

    async waitForVerificationCode(
      activationId: string | number,
      options: HeroSmsWaitForCodeOptions = {},
    ): Promise<HeroSmsVerificationCode> {
      const normalizedActivationId = normalizeActivationId(activationId);
      const lastDeliveredActivationSnapshot = deliveredActivationSnapshotById.get(normalizedActivationId);
      const waitOptions = {
        ...config.defaultWaitForCodeOptions,
        ...options,
      };
      const shouldMarkReady = waitOptions.markReady ?? false;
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
      let immediateResendPending = Boolean(waitOptions.resendImmediately);

      config.logger?.wait?.("短信验证码等待已开始", {
        provider: "herosms",
        activationId: normalizedActivationId,
        waitTimeoutMs: waitTimeoutMs ?? null,
        resendIntervalMs,
        maxResendAttempts,
      });

      if (shouldMarkReady) {
        await waitOptions.assertNotStopped?.();
        await provider.markActivationReady(normalizedActivationId);
      }

      for (let attempt = 1; shouldContinueSmsPolling(attempt, effectivePollAttempts, deadline); attempt += 1) {
        await waitOptions.assertNotStopped?.();
        try {
          const current = Date.now();
          if (immediateResendPending || (current >= nextResendAt && resendAttempts < maxResendAttempts)) {
            const shouldRunResendAction = !immediateResendPending || !waitOptions.suppressImmediateResendAction;
            resendAttempts += 1;
            immediateResendPending = false;
            let providerReadyForAnotherSms = false;
            try {
              const result = await provider.requestAnotherSms(normalizedActivationId);
              providerReadyForAnotherSms = true;
              config.logger?.info("HeroSMS 已请求下一条短信，开始等待新验证码", {
                activationId: normalizedActivationId,
                attempt,
                resendAttempt: resendAttempts,
                maxResendAttempts,
                result,
              });
            } catch (resendError) {
              config.logger?.warn("HeroSMS 下一条短信请求失败，继续等待验证码", {
                activationId: normalizedActivationId,
                attempt,
                resendAttempt: resendAttempts,
                maxResendAttempts,
                message: formatHeroSmsError(resendError),
              });
            }
            if (providerReadyForAnotherSms && shouldRunResendAction) {
              try {
                config.logger?.action("短信验证码页面重发已触发", {
                  provider: "herosms",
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
                  message: formatHeroSmsError(resendActionError),
                });
              }
            }
            nextResendAt = current + resendIntervalMs;
          }

          logHeroSmsPolling(config, {
            activationId: normalizedActivationId,
            attempt,
            pollAttempts: effectivePollAttempts,
            waitTimeoutMs,
            resendAttempts,
          });
          try {
            const allSms = await provider.getAllSms(normalizedActivationId, { size: 20, page: 1 });
            lastStatus = allSms;
            const otpVerification = pickFreshOtpVerification(allSms, lastDeliveredActivationSnapshot);
            if (otpVerification) {
              deliveredActivationSnapshotById.set(normalizedActivationId, otpVerification.snapshot);
              if (shouldCompleteOnCode) {
                await provider.completeActivation(normalizedActivationId);
              }
              return otpVerification.verification;
            }
          } catch (allSmsError) {
            config.logger?.warn("HeroSMS getAllSms 轮询失败，回退状态接口", {
              activationId: normalizedActivationId,
              attempt,
              pollAttempts: effectivePollAttempts,
              message: formatHeroSmsError(allSmsError),
            });
          }

          const activeActivation = await fetchActiveActivation(config, normalizedActivationId);
          lastStatus = activeActivation;
          if (activeActivation) {
            const activeSnapshot = normalizeActiveActivationSnapshot(activeActivation);
            if (isFreshActiveActivationSnapshot(lastDeliveredActivationSnapshot, activeSnapshot)) {
              const verification = buildVerificationFromActiveActivation(activeActivation);
              if (verification) {
                deliveredActivationSnapshotById.set(normalizedActivationId, activeSnapshot);
                if (shouldCompleteOnCode) {
                  await provider.completeActivation(normalizedActivationId);
                }
                return verification;
              }
            }
          }

          const statusV2 = await provider.getActivationStatusV2(normalizedActivationId);
          const codeFromV2 = extractCodeFromStatusPayload(statusV2);
          if (codeFromV2 && !activeActivation && !lastDeliveredActivationSnapshot) {
            deliveredActivationSnapshotById.set(normalizedActivationId, {
              activationStatus: "2",
              smsCode: codeFromV2.code,
              smsText: codeFromV2.text,
            });
            if (shouldCompleteOnCode) {
              await provider.completeActivation(normalizedActivationId);
            }
            return codeFromV2;
          }

          const status = await provider.getActivationStatus(normalizedActivationId);
          lastStatus = status;
          const codeFromStatus = extractCodeFromStatusPayload(status);
          if (codeFromStatus && !lastDeliveredActivationSnapshot) {
            deliveredActivationSnapshotById.set(normalizedActivationId, {
              activationStatus: "status",
              smsCode: codeFromStatus.code,
              smsText: codeFromStatus.text,
            });
            if (shouldCompleteOnCode) {
              await provider.completeActivation(normalizedActivationId);
            }
            return codeFromStatus;
          }

          if (status === "STATUS_CANCEL") {
            throw new Error(`HeroSMS 激活已取消: activationId=${normalizedActivationId}`);
          }

        } catch (error) {
          if (!isRetryableStatusPollError(error)) {
            throw error;
          }
          lastStatus = error.message;
          config.logger?.warn("HeroSMS 状态轮询网络异常，继续等待短信验证码", {
            activationId: normalizedActivationId,
            action: error.action,
            attempt,
            pollAttempts: effectivePollAttempts,
            message: error.message,
          });
        }

        const sleepMs = resolveNextPollDelayMs(attempt + 1, effectivePollAttempts, deadline, pollIntervalMs);
        if (sleepMs > 0) {
          await delayWithStopCheck(sleepMs, waitOptions.assertNotStopped);
        }
      }

      throw new Error(
        `HeroSMS 长时间未收到验证码: activationId=${normalizedActivationId} lastStatus=${formatPayload(lastStatus)}`,
      );
    },
  };

  return provider;
}
