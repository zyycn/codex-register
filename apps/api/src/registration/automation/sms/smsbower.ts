import {
  Agent,
  ProxyAgent,
  fetch as undiciFetch,
  type Dispatcher,
  type RequestInit as UndiciRequestInit,
  type Response as UndiciResponse,
} from "undici";

import type { RunLogger } from "../automation.types";
import type { SmsActivation, SmsProvider, SmsVerificationCode, SmsWaitForCodeOptions } from "./provider";

const SMSBOWER_DEFAULT_BASE_URL = "https://smsbower.page/stubs/handler_api.php";
const SMSBOWER_DEFAULT_POLL_ATTEMPTS = 48;
const SMSBOWER_DEFAULT_POLL_INTERVAL_MS = 5000;
const SMSBOWER_REQUEST_TIMEOUT_MS = 15000;
const SMSBOWER_REQUEST_RETRY_ATTEMPTS = 3;
const SMSBOWER_REQUEST_RETRY_BASE_DELAY_MS = 1000;
const SMSBOWER_REQUEST_RETRY_MAX_DELAY_MS = 5000;
const SMSBOWER_GET_NUMBER_NO_NUMBERS_ATTEMPTS = 10;
const SMSBOWER_GET_NUMBER_NO_NUMBERS_RETRY_DELAY_MS = 1000;
const SMSBOWER_RESEND_INTERVAL_MS = 60 * 1000;
const SMSBOWER_MAX_RESEND_ATTEMPTS = 3;
const SMSBOWER_CANCEL_AND_WITHDRAW_MIN_AGE_MS = 125 * 1000;

export interface SmsBowerProviderConfig {
  apiKey: string;
  baseUrl?: string;
  proxyUrl?: string;
  pollAttempts?: number;
  pollIntervalMs?: number;
  defaultRequestOptions?: SmsBowerNumberRequestOptions;
  defaultWaitForCodeOptions?: SmsBowerWaitForCodeOptions;
  ignoredActivationIds?: Set<string>;
  logger?: RunLogger;
  label?: string;
}

export interface SmsBowerNumberRequestOptions {
  service: string | number;
  country: string | number;
  minPrice?: number;
  maxPrice?: number;
  providerIds?: string;
  exceptProviderIds?: string;
  phoneException?: string;
  ref?: string;
  userID?: string;
}

export interface SmsBowerCountryOption {
  id: number;
  rus: string;
  eng: string;
  chn: string;
  name: string;
  shortName: string;
  cc: string;
  visible: boolean;
  retry: boolean;
  disabled: boolean;
}

interface SmsBowerActivation extends SmsActivation {
  activationId: string;
  phoneNumber: string;
}

export interface SmsBowerAvailability {
  available: boolean;
  availableCount: number;
  price?: number;
  providerId?: string;
}

interface SmsBowerVerificationCode extends SmsVerificationCode {
  code: string;
  source: "status";
  rawStatus: string;
}

interface SmsBowerProviderPriceCandidate {
  providerId?: string;
  price: number;
  count?: number;
}

interface SmsBowerWaitForCodeOptions extends SmsWaitForCodeOptions {
  completeOnCode?: boolean;
  pollAttempts?: number;
  pollIntervalMs?: number;
  resendIntervalMs?: number;
  maxResendAttempts?: number;
}

export interface SmsBowerProvider extends SmsProvider<SmsBowerActivation, SmsBowerVerificationCode> {
  setLogger(logger?: RunLogger): void;
  requestActivation(): Promise<SmsBowerActivation>;
  requestPhoneNumber(options: SmsBowerNumberRequestOptions): Promise<SmsBowerActivation>;
  markActivationReady(activationId: string | number): Promise<string>;
  getActivationStatus(activationId: string | number): Promise<string>;
  getBalance(): Promise<number | null>;
}

class SmsBowerApiError extends Error {
  readonly action: string;
  readonly httpStatus?: number;
  readonly payload?: unknown;
  readonly originalCause?: unknown;

  constructor(
    action: string,
    message: string,
    options: { httpStatus?: number; payload?: unknown; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "SmsBowerApiError";
    this.action = action;
    this.httpStatus = options.httpStatus;
    this.payload = options.payload;
    this.originalCause = options.cause;
  }
}

function providerLabel(config: Pick<SmsBowerProviderConfig, "label">): string {
  return String(config.label || "SMSBower").trim() || "SMSBower";
}

function providerLogKey(config: Pick<SmsBowerProviderConfig, "label">): string {
  return providerLabel(config).toLowerCase().replace(/[^a-z0-9-]/g, "");
}

function ensureApiKeyConfigured(config: Pick<SmsBowerProviderConfig, "apiKey" | "label">): string {
  const apiKey = String(config.apiKey ?? "").trim();
  if (!apiKey) {
    throw new Error(`${providerLabel(config)} apiKey 未配置`);
  }
  return apiKey;
}

function ensureDefaultRequestOptionsConfigured(config: SmsBowerProviderConfig): SmsBowerNumberRequestOptions {
  if (!config.defaultRequestOptions) {
    throw new Error(`${providerLabel(config)} defaultRequestOptions 未配置，无法申请手机号`);
  }
  return config.defaultRequestOptions;
}

function normalizeBaseUrl(config: Pick<SmsBowerProviderConfig, "baseUrl" | "label">): string {
  const baseUrl = String(config.baseUrl ?? SMSBOWER_DEFAULT_BASE_URL).trim();
  if (!baseUrl) {
    throw new Error(`${providerLabel(config)} baseUrl 未配置`);
  }
  return baseUrl;
}

function buildDispatcher(config: SmsBowerProviderConfig): Dispatcher {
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

async function smsBowerFetch(
  config: SmsBowerProviderConfig,
  action: string,
  input: string | URL,
  init: UndiciRequestInit = {},
) {
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => {
    timeoutController.abort();
  }, SMSBOWER_REQUEST_TIMEOUT_MS);
  timeout.unref?.();

  try {
    return await undiciFetch(input, {
      ...init,
      dispatcher: buildDispatcher(config),
      signal: init.signal ?? timeoutController.signal,
    } satisfies UndiciRequestInit);
  } catch (error) {
    throw createTransportError(
      action,
      input,
      timeoutController.signal.aborted
        ? new Error(`request timeout after ${SMSBOWER_REQUEST_TIMEOUT_MS}ms`)
        : error,
      providerLabel(config),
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function formatPayload(payload: unknown): string {
  if (typeof payload === "string") {
    return payload;
  }
  try {
    return JSON.stringify(payload);
  } catch {
    return String(payload);
  }
}

function createApiError(action: string, payload: unknown, httpStatus?: number, label = "SMSBower"): SmsBowerApiError {
  return new SmsBowerApiError(
    action,
    `${label} ${action} 请求失败: ${formatPayload(payload)}`,
    { httpStatus, payload },
  );
}

function createTransportError(action: string, input: string | URL, error: unknown, label = "SMSBower"): SmsBowerApiError {
  const url = new URL(String(input));
  url.searchParams.delete("api_key");
  const causeMessage = error instanceof Error && error.message
    ? error.message
    : String(error || "unknown transport error");
  return new SmsBowerApiError(
    action,
    `${label} ${action} 网络请求失败: ${causeMessage}; url=${url.toString()}`,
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

function isFailureString(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }
  const normalized = value.trim();
  if (!normalized) {
    return false;
  }
  if (
    normalized.startsWith("ACCESS_")
    || normalized.startsWith("STATUS_")
    || normalized.startsWith("NO_ACTIVATION")
  ) {
    return normalized.startsWith("NO_ACTIVATION");
  }
  return normalized.startsWith("BAD_")
    || normalized.startsWith("NO_")
    || normalized.startsWith("WRONG_")
    || normalized.startsWith("ERROR_")
    || normalized === "EARLY_CANCEL_DENIED";
}

function isRetryableSmsBowerApiError(error: unknown): error is SmsBowerApiError {
  if (!(error instanceof SmsBowerApiError)) {
    return false;
  }
  if (isRecord(error.payload) && error.payload.reason === "transport_error") {
    return true;
  }
  const status = error.httpStatus ?? 0;
  return status === 429 || status >= 500;
}

function isNoNumbersSmsBowerApiError(error: unknown): error is SmsBowerApiError {
  return error instanceof SmsBowerApiError
    && error.action === "getNumber"
    && String(error.payload ?? "").trim() === "NO_NUMBERS";
}

function resolveSmsBowerRequestRetryDelayMs(attempt: number): number {
  const delayMs = SMSBOWER_REQUEST_RETRY_BASE_DELAY_MS * Math.max(1, attempt);
  return Math.min(delayMs, SMSBOWER_REQUEST_RETRY_MAX_DELAY_MS);
}

function formatSmsBowerError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function isInactiveSmsBowerActivationStatus(value: unknown): boolean {
  const normalized = String(value ?? "").trim();
  return normalized === "STATUS_CANCEL" || normalized.startsWith("NO_ACTIVATION");
}

function isInactiveSmsBowerActivationError(error: unknown): boolean {
  return error instanceof SmsBowerApiError && isInactiveSmsBowerActivationStatus(error.payload);
}

async function requestSmsBowerApi(
  config: SmsBowerProviderConfig,
  action: string,
  query: Record<string, unknown> = {},
): Promise<unknown> {
  const url = new URL(normalizeBaseUrl(config));
  url.searchParams.set("api_key", ensureApiKeyConfigured(config));
  url.searchParams.set("action", action);
  for (const [key, value] of Object.entries(query)) {
    appendSearchParamValue(url.searchParams, key, value);
  }

  for (let attempt = 1; attempt <= SMSBOWER_REQUEST_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const response = await smsBowerFetch(config, action, url, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain;q=0.9, */*;q=0.8",
        },
      });
      const payload = await readResponseBody(response);
      if (!response.ok) {
        throw createApiError(action, payload, response.status, providerLabel(config));
      }
      if (isFailureString(payload)) {
        throw createApiError(action, payload, response.status, providerLabel(config));
      }
      return payload;
    } catch (error) {
      if (!isRetryableSmsBowerApiError(error) || attempt >= SMSBOWER_REQUEST_RETRY_ATTEMPTS) {
        throw error;
      }
      const delayMs = resolveSmsBowerRequestRetryDelayMs(attempt);
      config.logger?.warn(`${providerLabel(config)} 请求失败，准备重试`, {
        action,
        attempt,
        maxAttempts: SMSBOWER_REQUEST_RETRY_ATTEMPTS,
        delayMs,
        message: formatSmsBowerError(error),
      });
      await delay(delayMs);
    }
  }

  throw new Error(`${providerLabel(config)} ${action} 请求失败: retry exhausted`);
}

function ensureServiceConfigured(options: Pick<SmsBowerNumberRequestOptions, "service">): string {
  const service = String(options.service ?? "").trim();
  if (!service) {
    throw new Error("SMSBower service 未配置");
  }
  return service;
}

function ensureCountryConfigured(options: Pick<SmsBowerNumberRequestOptions, "country">): string {
  const country = String(options.country ?? "").trim();
  if (!country) {
    throw new Error("SMSBower country 未配置");
  }
  return country;
}

function normalizeActivationId(activationId: string | number): string {
  const normalized = String(activationId ?? "").trim();
  if (!normalized) {
    throw new Error("SMSBower activationId 不能为空");
  }
  return normalized;
}

function parseOptionalNumber(value: unknown): number | undefined {
  if (value == null || value === "") {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseOptionalInteger(value: unknown): number | undefined {
  const parsed = parseOptionalNumber(value);
  return parsed == null ? undefined : Math.trunc(parsed);
}

function parseBooleanFlag(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (value == null || value === "") {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  return fallback;
}

function resolveMinPrice(options: SmsBowerNumberRequestOptions): number | undefined {
  const minPrice = Number(options.minPrice);
  return Number.isFinite(minPrice) && minPrice > 0 ? minPrice : undefined;
}

function resolveMaxPrice(options: SmsBowerNumberRequestOptions): number | undefined {
  const maxPrice = Number(options.maxPrice);
  return Number.isFinite(maxPrice) && maxPrice >= 0 ? maxPrice : undefined;
}

function normalizeProviderIdSet(value: string | undefined): Set<string> | null {
  const ids = String(value ?? "")
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);
  return ids.length > 0 ? new Set(ids) : null;
}

function extractSmsBowerProviderPriceCandidates(
  payload: unknown,
  options: SmsBowerNumberRequestOptions,
): SmsBowerProviderPriceCandidate[] {
  const country = ensureCountryConfigured(options);
  const service = ensureServiceConfigured(options);
  if (!isRecord(payload)) {
    return [];
  }

  const countryPayload = payload[country] ?? payload[Number(country)];
  if (!isRecord(countryPayload)) {
    return [];
  }
  const servicePayload = countryPayload[service];
  if (!isRecord(servicePayload)) {
    return [];
  }

  const directPrice = parseOptionalNumber(servicePayload.price ?? servicePayload.cost);
  if (directPrice != null) {
    const providerId = String(servicePayload.provider_id ?? servicePayload.providerId ?? "").trim();
    return [{
      providerId: providerId || undefined,
      price: directPrice,
      count: parseOptionalNumber(servicePayload.count),
    }];
  }

  return Object.entries(servicePayload)
    .map(([key, value]): SmsBowerProviderPriceCandidate | null => {
      if (!isRecord(value)) {
        return null;
      }
      const providerId = String(value.provider_id ?? value.providerId ?? key).trim();
      const price = parseOptionalNumber(value.price ?? value.cost);
      if (price == null) {
        return null;
      }
      return {
        providerId: providerId || undefined,
        price,
        count: parseOptionalNumber(value.count),
      };
    })
    .filter((candidate): candidate is SmsBowerProviderPriceCandidate => candidate != null);
}

function filterSmsBowerProviderPriceCandidates(
  candidates: SmsBowerProviderPriceCandidate[],
  options: SmsBowerNumberRequestOptions,
): SmsBowerProviderPriceCandidate[] {
  const providerIds = normalizeProviderIdSet(options.providerIds);
  const exceptProviderIds = normalizeProviderIdSet(options.exceptProviderIds);
  const minPrice = resolveMinPrice(options);
  const maxPrice = resolveMaxPrice(options);

  return candidates
    .filter(candidate => candidate.count == null || candidate.count > 0)
    .filter(candidate => !providerIds || Boolean(candidate.providerId && providerIds.has(candidate.providerId)))
    .filter(candidate => !exceptProviderIds || !candidate.providerId || !exceptProviderIds.has(candidate.providerId))
    .filter(candidate => minPrice == null || candidate.price >= minPrice)
    .filter(candidate => maxPrice == null || candidate.price <= maxPrice)
    .sort((left, right) => {
      if (left.price !== right.price) {
        return left.price - right.price;
      }
      return (right.count ?? 0) - (left.count ?? 0);
    });
}

async function resolveNumberRequestOptionsWithinPriceLimit(
  config: SmsBowerProviderConfig,
  options: SmsBowerNumberRequestOptions,
): Promise<SmsBowerNumberRequestOptions> {
  const maxPrice = resolveMaxPrice(options);
  const minPrice = resolveMinPrice(options);
  if (maxPrice == null && minPrice == null) {
    return options;
  }

  const payload = await requestSmsBowerApi(config, "getPricesV3", {
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
  });
  const candidates = extractSmsBowerProviderPriceCandidates(payload, options);
  if (candidates.length <= 0) {
    throw createApiError("getPricesV3", payload, undefined, providerLabel(config));
  }

  const selectableCandidates = filterSmsBowerProviderPriceCandidates(candidates, options);
  const selected = selectableCandidates[0];
  if (!selected) {
    const availableCandidates = candidates
      .filter(candidate => candidate.count == null || candidate.count > 0)
      .sort((left, right) => left.price - right.price);
    const cheapestAvailable = availableCandidates[0];
    throw new SmsBowerApiError(
      "getPricesV3",
      `${providerLabel(config)} 未找到价格区间内可用供应商: service=${ensureServiceConfigured(options)} country=${ensureCountryConfigured(options)} minPrice=${minPrice ?? ""} maxPrice=${maxPrice ?? ""} cheapestAvailablePrice=${cheapestAvailable?.price ?? ""}`,
      {
        payload: {
          minPrice: minPrice ?? null,
          maxPrice: maxPrice ?? null,
          cheapestAvailablePrice: cheapestAvailable?.price ?? null,
          cheapestAvailableProviderId: cheapestAvailable?.providerId ?? null,
          providerCount: candidates.length,
        },
      },
    );
  }

  config.logger?.info(`${providerLabel(config)} provider 价格已确认`, {
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
    providerId: selected.providerId ?? null,
    price: selected.price,
    count: selected.count ?? null,
    minPrice: minPrice ?? null,
    maxPrice: maxPrice ?? null,
  });

  return {
    ...options,
    providerIds: selected.providerId,
  };
}

function normalizeActivation(payload: unknown, label = "SMSBower"): SmsBowerActivation {
  const normalized = String(payload ?? "").trim();
  const match = /^ACCESS_NUMBER:([^:]+):(.+)$/.exec(normalized);
  if (!match) {
    throw new Error(`${label} getNumber 返回格式异常: ${formatPayload(payload)}`);
  }
  const [, activationId, phoneNumber] = match;
  const normalizedActivationId = activationId.trim();
  const normalizedPhoneNumber = phoneNumber.replace(/^\+/, "").trim();
  if (!normalizedActivationId || !normalizedPhoneNumber) {
    throw new Error(`${label} getNumber 返回缺少 activationId 或 phoneNumber: ${formatPayload(payload)}`);
  }
  return {
    activationId: normalizedActivationId,
    phoneNumber: normalizedPhoneNumber,
    activationTime: new Date(),
    canRequestAnotherSms: true,
  };
}

function extractCodeFromStatus(status: string): SmsBowerVerificationCode | null {
  const match = /^STATUS_OK:(.+)$/.exec(status.trim());
  if (!match) {
    return null;
  }
  const code = match[1].trim();
  if (!code) {
    return null;
  }
  return {
    code,
    source: "status",
    rawStatus: status,
  };
}

function resolvePollAttempts(config: SmsBowerProviderConfig, options?: SmsBowerWaitForCodeOptions): number {
  const attempts = options?.pollAttempts ?? config.pollAttempts ?? SMSBOWER_DEFAULT_POLL_ATTEMPTS;
  return attempts > 0 ? Math.floor(attempts) : SMSBOWER_DEFAULT_POLL_ATTEMPTS;
}

function resolvePollIntervalMs(config: SmsBowerProviderConfig, options?: SmsBowerWaitForCodeOptions): number {
  const intervalMs = options?.pollIntervalMs ?? config.pollIntervalMs ?? SMSBOWER_DEFAULT_POLL_INTERVAL_MS;
  return intervalMs > 0 ? Math.floor(intervalMs) : SMSBOWER_DEFAULT_POLL_INTERVAL_MS;
}

function resolveResendIntervalMs(options?: SmsBowerWaitForCodeOptions): number {
  const intervalMs = options?.resendIntervalMs ?? SMSBOWER_RESEND_INTERVAL_MS;
  return intervalMs > 0 ? Math.floor(intervalMs) : SMSBOWER_RESEND_INTERVAL_MS;
}

function resolveMaxResendAttempts(options?: SmsBowerWaitForCodeOptions): number {
  const attempts = options?.maxResendAttempts ?? SMSBOWER_MAX_RESEND_ATTEMPTS;
  return attempts > 0 ? Math.floor(attempts) : SMSBOWER_MAX_RESEND_ATTEMPTS;
}

function resolveWaitTimeoutMs(options?: SmsBowerWaitForCodeOptions): number | undefined {
  const timeoutMs = Number(options?.waitTimeoutMs);
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.floor(timeoutMs) : undefined;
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

function buildNumberRequestQuery(options: SmsBowerNumberRequestOptions): Record<string, unknown> {
  return {
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
    minPrice: resolveMinPrice(options),
    maxPrice: resolveMaxPrice(options),
    providerIds: options.providerIds,
    exceptProviderIds: options.exceptProviderIds,
    phoneException: options.phoneException,
    ref: options.ref,
    userID: options.userID,
  };
}

async function requestNumberWithNoNumbersRetry(
  config: SmsBowerProviderConfig,
  options: SmsBowerNumberRequestOptions,
  maxNoNumbersAttempts = SMSBOWER_GET_NUMBER_NO_NUMBERS_ATTEMPTS,
): Promise<unknown> {
  const maxAttempts = Math.max(1, Math.floor(maxNoNumbersAttempts));
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await requestSmsBowerApi(config, "getNumber", buildNumberRequestQuery(options));
    } catch (error) {
      if (!isNoNumbersSmsBowerApiError(error)) {
        throw error;
      }
      lastError = error;
      if (attempt >= maxAttempts) {
        break;
      }
      config.logger?.warn(`${providerLabel(config)} getNumber 暂无号码，准备重试`, {
        attempt,
        maxAttempts,
        delayMs: SMSBOWER_GET_NUMBER_NO_NUMBERS_RETRY_DELAY_MS,
        service: ensureServiceConfigured(options),
        country: ensureCountryConfigured(options),
        minPrice: resolveMinPrice(options) ?? null,
        maxPrice: resolveMaxPrice(options) ?? null,
        providerIds: options.providerIds ?? "",
        message: formatSmsBowerError(error),
      });
      await delay(SMSBOWER_GET_NUMBER_NO_NUMBERS_RETRY_DELAY_MS);
    }
  }

  throw lastError;
}

function extractCountriesArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (!isRecord(payload)) {
    return [];
  }
  if (Array.isArray(payload.countries)) {
    return payload.countries;
  }
  if (Array.isArray(payload.data)) {
    return payload.data;
  }
  return Object.values(payload);
}

function normalizeCountriesPayload(payload: unknown): SmsBowerCountryOption[] {
  return extractCountriesArray(payload)
    .map((item): SmsBowerCountryOption | null => {
      if (!isRecord(item)) {
        return null;
      }
      const alternativeParams = isRecord(item.alternative_params) ? item.alternative_params : {};
      const id = parseOptionalInteger(item.id ?? item.ID ?? item.country_id ?? alternativeParams.country_id);
      if (id == null) {
        return null;
      }
      const name = String(item.title ?? item.name ?? item.eng ?? item.slug ?? "").trim();
      const shortName = String(item.iso ?? item.shortName ?? item.short_name ?? "").trim();
      const cc = String(item.prefix ?? item.cc ?? "").trim();
      const visible = parseBooleanFlag(item.visible, true);
      const retry = parseBooleanFlag(item.retry, true);
      const explicitlyDisabled = !parseBooleanFlag(item.disabled, false);
      const disabled = !visible || !retry || !explicitlyDisabled;
      return {
        id,
        rus: String(item.rus ?? "").trim(),
        eng: name,
        chn: String(item.chn ?? "").trim(),
        name,
        shortName,
        cc,
        visible,
        retry,
        disabled,
      };
    })
    .filter((item): item is SmsBowerCountryOption => item != null)
    .sort((left, right) => left.id - right.id);
}

export async function getSmsBowerCountries(
  config: Pick<SmsBowerProviderConfig, "apiKey" | "baseUrl" | "proxyUrl" | "logger" | "label">,
): Promise<SmsBowerCountryOption[]> {
  const payload = await requestSmsBowerApi(config as SmsBowerProviderConfig, "getCountries");
  return normalizeCountriesPayload(payload);
}

export async function getSmsBowerAvailability(
  config: Pick<SmsBowerProviderConfig, "apiKey" | "baseUrl" | "proxyUrl" | "logger" | "label">,
  options: SmsBowerNumberRequestOptions,
): Promise<SmsBowerAvailability> {
  const payload = await requestSmsBowerApi(config as SmsBowerProviderConfig, "getPricesV3", {
    service: ensureServiceConfigured(options),
    country: ensureCountryConfigured(options),
  });
  const candidates = filterSmsBowerProviderPriceCandidates(
    extractSmsBowerProviderPriceCandidates(payload, options),
    options,
  );
  const selected = candidates[0];
  const availableCount = candidates.reduce((sum, candidate) => sum + Math.max(0, candidate.count ?? 1), 0);
  return {
    available: availableCount > 0,
    availableCount,
    price: selected?.price,
    providerId: selected?.providerId,
  };
}

export function createSmsBowerProvider(config: SmsBowerProviderConfig): SmsBowerProvider {
  ensureApiKeyConfigured(config);
  const label = providerLabel(config);
  const logKey = providerLogKey(config);
  const ignoredActivationIds = config.ignoredActivationIds ?? new Set<string>();
  config.ignoredActivationIds = ignoredActivationIds;

  const provider: SmsBowerProvider = {
    cancelAndWithdrawMinAgeMs: SMSBOWER_CANCEL_AND_WITHDRAW_MIN_AGE_MS,

    setLogger(logger?: RunLogger): void {
      config.logger = logger;
    },

    async requestActivation(): Promise<SmsBowerActivation> {
      return provider.requestPhoneNumber(ensureDefaultRequestOptionsConfigured(config));
    },

    async requestPhoneNumber(options: SmsBowerNumberRequestOptions): Promise<SmsBowerActivation> {
      const requestOptions = await resolveNumberRequestOptionsWithinPriceLimit(config, options);
      config.logger?.info(`${label} 准备购买手机号`, {
        service: ensureServiceConfigured(requestOptions),
        country: ensureCountryConfigured(requestOptions),
        minPrice: resolveMinPrice(requestOptions) ?? null,
        maxPrice: resolveMaxPrice(requestOptions) ?? null,
        providerIds: requestOptions.providerIds ?? "",
      });
      let payload: unknown;
      try {
        const maxNoNumbersAttempts = !options.providerIds && requestOptions.providerIds
          ? 1
          : SMSBOWER_GET_NUMBER_NO_NUMBERS_ATTEMPTS;
        payload = await requestNumberWithNoNumbersRetry(config, requestOptions, maxNoNumbersAttempts);
      } catch (error) {
        const shouldRetryWithoutProviderIds = !options.providerIds
          && requestOptions.providerIds
          && isNoNumbersSmsBowerApiError(error);
        if (!shouldRetryWithoutProviderIds) {
          throw error;
        }

        const fallbackOptions = {
          ...requestOptions,
          providerIds: undefined,
        };
        config.logger?.warn(`${label} 指定 provider 暂无号码，改用价格区间自动取号`, {
          service: ensureServiceConfigured(fallbackOptions),
          country: ensureCountryConfigured(fallbackOptions),
          minPrice: resolveMinPrice(fallbackOptions) ?? null,
          maxPrice: resolveMaxPrice(fallbackOptions) ?? null,
          providerIds: requestOptions.providerIds,
          message: formatSmsBowerError(error),
        });
        payload = await requestNumberWithNoNumbersRetry(config, fallbackOptions);
      }
      return normalizeActivation(payload, label);
    },

    async restoreActivation(activation: Pick<SmsActivation, "activationId" | "phoneNumber">): Promise<SmsBowerActivation | null> {
      const activationId = normalizeActivationId(activation.activationId);
      if (ignoredActivationIds.has(activationId)) {
        return null;
      }
      try {
        const status = await provider.getActivationStatus(activationId);
        if (isInactiveSmsBowerActivationStatus(status)) {
          return null;
        }
      } catch (error) {
        if (isInactiveSmsBowerActivationError(error)) {
          return null;
        }
        throw error;
      }
      return {
        activationId,
        phoneNumber: String(activation.phoneNumber || "").replace(/^\+/, "").trim(),
        activationTime: new Date(),
        canRequestAnotherSms: true,
        reusedExisting: true,
        requiresAnotherSms: true,
      };
    },

    async markActivationReady(activationId: string | number): Promise<string> {
      const payload = await requestSmsBowerApi(config, "setStatus", {
        id: normalizeActivationId(activationId),
        status: 1,
      });
      return String(payload);
    },

    async requestAnotherSms(activationId: string | number): Promise<string> {
      const payload = await requestSmsBowerApi(config, "setStatus", {
        id: normalizeActivationId(activationId),
        status: 3,
      });
      return String(payload);
    },

    async completeActivation(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      const payload = await requestSmsBowerApi(config, "setStatus", {
        id: normalizedActivationId,
        status: 6,
      });
      return String(payload);
    },

    ignoreActivation(activationId: string | number): void {
      ignoredActivationIds.add(normalizeActivationId(activationId));
    },

    async cancelAndWithdraw(activationId: string | number): Promise<string> {
      const normalizedActivationId = normalizeActivationId(activationId);
      ignoredActivationIds.add(normalizedActivationId);
      const payload = await requestSmsBowerApi(config, "setStatus", {
        id: normalizedActivationId,
        status: 8,
      });
      return String(payload);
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
        config.logger?.warn(`${label} 后台取消 activation 失败，保留本地忽略避免继续复用`, {
          activationId: event.activationId,
          reason: event.reason,
          message: formatSmsBowerError(event.error),
        });
        return;
      }
      config.logger?.info(`${label} 后台取消 activation 完成`, {
        activationId: event.activationId,
        reason: event.reason,
        result: event.result ?? "",
      });
    },

    async getActivationStatus(activationId: string | number): Promise<string> {
      const payload = await requestSmsBowerApi(config, "getStatus", {
        id: normalizeActivationId(activationId),
      });
      return String(payload).trim();
    },

    async getBalance(): Promise<number | null> {
      const payload = await requestSmsBowerApi(config, "getBalance");
      const balance = String(payload ?? "").trim();
      const normalized = balance.startsWith("ACCESS_BALANCE:")
        ? balance.slice("ACCESS_BALANCE:".length)
        : balance;
      return parseOptionalNumber(normalized) ?? null;
    },

    async waitForVerificationCode(
      activationId: string | number,
      options: SmsBowerWaitForCodeOptions = {},
    ): Promise<SmsBowerVerificationCode> {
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
      let immediateResendPending = Boolean(waitOptions.resendImmediately);
      let lastStatus: unknown;

      config.logger?.wait?.("短信验证码等待已开始", {
        provider: logKey,
        activationId: normalizedActivationId,
        waitTimeoutMs: waitTimeoutMs ?? null,
        resendIntervalMs,
        maxResendAttempts,
      });

      for (let attempt = 1; shouldContinueSmsPolling(attempt, effectivePollAttempts, deadline); attempt += 1) {
        await waitOptions.assertNotStopped?.();
        const current = Date.now();
        if (immediateResendPending || (current >= nextResendAt && resendAttempts < maxResendAttempts)) {
          const shouldRunResendAction = !immediateResendPending || !waitOptions.suppressImmediateResendAction;
          resendAttempts += 1;
          immediateResendPending = false;
          try {
            const result = await provider.requestAnotherSms(normalizedActivationId);
            config.logger?.info(`${label} 已请求下一条短信，开始等待新验证码`, {
              activationId: normalizedActivationId,
              attempt,
              resendAttempt: resendAttempts,
              maxResendAttempts,
              result,
            });
            if (shouldRunResendAction) {
              await waitOptions.resendAction?.();
            }
          } catch (resendError) {
            config.logger?.warn(`${label} 下一条短信请求失败，继续等待验证码`, {
              activationId: normalizedActivationId,
              attempt,
              resendAttempt: resendAttempts,
              maxResendAttempts,
              message: formatSmsBowerError(resendError),
            });
          }
          nextResendAt = current + resendIntervalMs;
        }

        try {
          const status = await provider.getActivationStatus(normalizedActivationId);
          lastStatus = status;
          const verification = extractCodeFromStatus(status);
          if (verification) {
            if (shouldCompleteOnCode) {
              await provider.completeActivation(normalizedActivationId);
            }
            return verification;
          }
          if (status === "STATUS_CANCEL") {
            throw new Error(`${label} 激活已取消: activationId=${normalizedActivationId}`);
          }
        } catch (error) {
          if (!isRetryableSmsBowerApiError(error)) {
            throw error;
          }
          lastStatus = error.message;
          config.logger?.warn(`${label} 状态轮询网络异常，继续等待短信验证码`, {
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

      throw new Error(`${label} 长时间未收到验证码: activationId=${normalizedActivationId} lastStatus=${formatPayload(lastStatus)}`);
    },
  };

  return provider;
}
