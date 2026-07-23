import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";

import {
  defaultRuntimeOverridesFromEnv,
  normalizeProviderFlow,
  normalizeProviderId,
  normalizeSignupScenario,
} from "../../platform/config/automation-config";
import type { RuntimeAutomationOverrides, RuntimeConfigOverrides, RuntimeMailOverrides, RuntimeSmsOverrides } from "../../platform/config/automation-config";
import { nowIso } from "../../platform/time/datetime";
import { DrizzleService } from "../../platform/persistence/sqlite/drizzle.service";
import { appSettings } from "../../platform/persistence/sqlite/schema";

export const RUNTIME_MAIL_SETTINGS_KEY = "runtime_mail_config";
export const RUNTIME_SMS_SETTINGS_KEY = "runtime_sms_config";
export const RUNTIME_SUB2API_SETTINGS_KEY = "runtime_sub2api_config";
export const RUNTIME_CPR_IMPORT_SETTINGS_KEY = "runtime_cpr_import_config";
export const RUNTIME_PROVIDER_SETTINGS_KEY = "runtime_provider_config";
export const RUNTIME_AUTOMATION_SETTINGS_KEY = "runtime_automation_config";
export const RUNTIME_SCHEDULE_SETTINGS_KEY = "runtime_schedule_config";
export const RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY = "runtime_schedule_cursor";
export const RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY = "runtime_sms_inventory_monitor_cursor";
export const RUNTIME_NODE_PROXY_SETTINGS_KEY = "runtime_node_proxy_config";
export const RUNTIME_NODE_PROXY_ROTATION_SETTINGS_KEY = "runtime_node_proxy_rotation";

export type RuntimeProviderScope = "grok" | "openai";

export function normalizeRuntimeProviderScope(value: unknown): RuntimeProviderScope {
  return value === "grok" ? "grok" : "openai";
}

export function providerScopedSettingKey(baseKey: string, providerId: unknown): string {
  return `${baseKey}:${normalizeRuntimeProviderScope(providerId)}`;
}

export type RuntimeScheduleConfig = {
  enabled: boolean;
  smsInventoryMonitorEnabled: boolean;
  smsInventoryMonitorIntervalSeconds: number;
  providerId: RuntimeScheduleProviderId;
  providerFlow: RuntimeScheduleProviderFlow;
  unit: "minutes" | "hours";
  every: number;
  count: number;
  sequentialTaskIntervalMinutes: number;
  mode: "random" | "sequential" | "continuous";
  windowStart: string;
  windowEnd: string;
};

export type RuntimeScheduleProviderId = "grok" | "openai";
export type RuntimeScheduleProviderFlow = "oauth-only" | "full" | "codex-oauth";

export type RuntimeScheduleCursor = {
  lastSlotKey: string;
  lastCheckedAt?: string;
  pendingSlotKey?: string;
  scheduledAt?: string;
  lastContinuousFinishedAt?: string;
  randomDispatchedCount?: number;
  nextAdvanceMs?: number;
  skippedReason?: string;
  updatedAt: string;
};

export type RuntimeNodeProxyItem = {
  name: string;
  enabled: boolean;
};

export type RuntimeNodeProxyConfig = {
  enabled: boolean;
  controllerUrl: string;
  secret: string;
  selector: string;
  selectors: string[];
  nodes: RuntimeNodeProxyItem[];
};

export function defaultRuntimeNodeProxyConfig(): RuntimeNodeProxyConfig {
  return {
    enabled: false,
    controllerUrl: "http://127.0.0.1:9090",
    secret: "",
    selector: "GLOBAL",
    selectors: ["GLOBAL"],
    nodes: [],
  };
}

export function normalizeRuntimeNodeProxyConfig(value: Partial<RuntimeNodeProxyConfig> | null | undefined): RuntimeNodeProxyConfig {
  const fallback = defaultRuntimeNodeProxyConfig();
  return {
    enabled: Boolean(value?.enabled ?? fallback.enabled),
    controllerUrl: normalizeControllerUrl(value?.controllerUrl, fallback.controllerUrl),
    secret: String(value?.secret ?? fallback.secret).trim(),
    selector: String(value?.selector ?? fallback.selector).trim() || fallback.selector,
    selectors: normalizeRuntimeNodeProxySelectors(value?.selectors, value?.selector ?? fallback.selector),
    nodes: normalizeRuntimeNodeProxyItems(value?.nodes),
  };
}

export function defaultRuntimeScheduleConfig(): RuntimeScheduleConfig {
  return {
    enabled: false,
    smsInventoryMonitorEnabled: false,
    smsInventoryMonitorIntervalSeconds: 2,
    providerId: "grok",
    providerFlow: "oauth-only",
    unit: "minutes",
    every: 60,
    count: 1,
    sequentialTaskIntervalMinutes: 5,
    mode: "random",
    windowStart: "",
    windowEnd: "",
  };
}

export function normalizeRuntimeScheduleConfig(value: Partial<RuntimeScheduleConfig> | null | undefined): RuntimeScheduleConfig {
  const fallback = defaultRuntimeScheduleConfig();
  const target = normalizeRuntimeScheduleTarget(value?.providerId, value?.providerFlow);
  const mode = normalizeScheduleMode(value?.mode);
  const count = Math.max(1, Math.round(Number(value?.count ?? fallback.count) || fallback.count));
  const sequentialTaskIntervalMinutes = Math.max(
    1,
    Math.round(
      Number(value?.sequentialTaskIntervalMinutes ?? fallback.sequentialTaskIntervalMinutes)
      || fallback.sequentialTaskIntervalMinutes,
    ),
  );
  const unit = value?.unit === "hours" ? "hours" : "minutes";
  const requestedEvery = Math.max(1, Math.round(Number(value?.every ?? fallback.every) || fallback.every));
  return {
    enabled: Boolean(value?.enabled ?? fallback.enabled),
    smsInventoryMonitorEnabled: Boolean(value?.smsInventoryMonitorEnabled ?? fallback.smsInventoryMonitorEnabled),
    smsInventoryMonitorIntervalSeconds: normalizeSmsInventoryMonitorIntervalSeconds(value, fallback.smsInventoryMonitorIntervalSeconds),
    providerId: target.providerId,
    providerFlow: target.providerFlow,
    unit,
    every: normalizeScheduleIntervalForMode(requestedEvery, unit, count, mode, sequentialTaskIntervalMinutes),
    count,
    sequentialTaskIntervalMinutes,
    mode,
    windowStart: String(value?.windowStart ?? fallback.windowStart),
    windowEnd: String(value?.windowEnd ?? fallback.windowEnd),
  };
}

export function normalizeRuntimeScheduleTarget(
  providerId: unknown,
  providerFlow: unknown,
): Pick<RuntimeScheduleConfig, "providerId" | "providerFlow"> {
  if (providerId === "openai") {
    return {
      providerId: "openai",
      providerFlow: providerFlow === "oauth-only" ? "oauth-only" : "codex-oauth",
    };
  }

  return {
    providerId: "grok",
    providerFlow: providerFlow === "full" ? "full" : "oauth-only",
  };
}

export function normalizeScheduleIntervalForMode(
  every: number,
  unit: RuntimeScheduleConfig["unit"],
  count: number,
  mode: RuntimeScheduleConfig["mode"],
  sequentialTaskIntervalMinutes = 5,
): number {
  if (mode !== "sequential") {
    return every;
  }

  const perTaskMinutes = Math.max(1, Math.round(Number(sequentialTaskIntervalMinutes || 5)));
  const minimumMinutes = Math.max(1, count) * perTaskMinutes;
  if (unit === "hours") {
    return Math.max(every, Math.ceil(minimumMinutes / 60));
  }
  return Math.max(every, minimumMinutes);
}

export function normalizeScheduleMode(value: unknown): RuntimeScheduleConfig["mode"] {
  if (value === "sequential" || value === "continuous") {
    return value;
  }
  return "random";
}

function normalizeSmsInventoryMonitorIntervalSeconds(
  value: Partial<RuntimeScheduleConfig> | null | undefined,
  fallback: number,
): number {
  const rawSeconds = Number(value?.smsInventoryMonitorIntervalSeconds);
  if (Number.isFinite(rawSeconds) && rawSeconds > 0) {
    return Math.max(2, Math.round(rawSeconds));
  }

  return Math.max(2, Math.round(Number(fallback) || 2));
}

function normalizeControllerUrl(value: unknown, fallback: string): string {
  const text = String(value ?? "").trim().replace(/\/+$/, "");
  if (!text) {
    return fallback;
  }
  try {
    const parsed = new URL(text);
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return fallback;
  }
}

function normalizeRuntimeNodeProxyItems(value: unknown): RuntimeNodeProxyItem[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const nodes: RuntimeNodeProxyItem[] = [];
  for (const item of value) {
    const source = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const name = String(source.name ?? "").trim();
    if (!name || seen.has(name)) {
      continue;
    }
    seen.add(name);
    nodes.push({
      name,
      enabled: Boolean(source.enabled ?? true),
    });
  }
  return nodes;
}

function normalizeRuntimeNodeProxySelectors(value: unknown, fallbackSelector: unknown): string[] {
  const fallback = String(fallbackSelector || "GLOBAL").trim() || "GLOBAL";
  const source = Array.isArray(value) ? value : [fallback];
  const seen = new Set<string>();
  const selectors: string[] = [];
  for (const item of source) {
    const selector = String(item || "").trim();
    if (!selector || seen.has(selector)) {
      continue;
    }
    seen.add(selector);
    selectors.push(selector);
  }
  return selectors.length > 0 ? selectors : [fallback];
}

@Injectable()
export class RuntimeSettingsService {
  constructor(private readonly drizzle: DrizzleService) {}

  async getJson<T>(key: string, fallback: T): Promise<T> {
    const [setting] = await this.drizzle.db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
    if (!setting) {
      return fallback;
    }
    const value = parseJson(setting.valueJson);
    return value === null ? fallback : value as T;
  }

  async setJson(key: string, value: unknown): Promise<void> {
    const now = nowIso();
    await this.drizzle.db
      .insert(appSettings)
      .values({
        id: randomUUID(),
        key,
        valueJson: JSON.stringify(value),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueJson: JSON.stringify(value), updatedAt: now },
      });
  }

  async ensureJson<T>(key: string, fallback: T): Promise<T> {
    const [setting] = await this.drizzle.db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
    if (setting) {
      const value = parseJson(setting.valueJson);
      return value === null ? fallback : value as T;
    }
    await this.setJson(key, fallback);
    return fallback;
  }

  async ensureRuntimeOverrides(fallback: RuntimeConfigOverrides = defaultRuntimeOverridesFromEnv()): Promise<RuntimeConfigOverrides> {
    const mail = await this.ensureJson<RuntimeMailOverrides>(RUNTIME_MAIL_SETTINGS_KEY, fallback.mail ?? {});
    const sms = await this.ensureJson<RuntimeSmsOverrides>(RUNTIME_SMS_SETTINGS_KEY, fallback.sms ?? {});
    const sub2api = await this.ensureJson<Pick<RuntimeConfigOverrides, "sub2apiEnabled" | "sub2apiApiUrl" | "sub2apiApiKey" | "sub2apiGroupIds" | "sub2apiAccountPriority">>(
      RUNTIME_SUB2API_SETTINGS_KEY,
      {
        sub2apiEnabled: fallback.sub2apiEnabled ?? false,
        sub2apiApiUrl: fallback.sub2apiApiUrl ?? "",
        sub2apiApiKey: fallback.sub2apiApiKey ?? "",
        sub2apiGroupIds: fallback.sub2apiGroupIds ?? "",
        sub2apiAccountPriority: fallback.sub2apiAccountPriority ?? 1,
      },
    );
    const cprImport = await this.ensureJson<Pick<RuntimeConfigOverrides, "cprImportEnabled" | "cprImportApiUrl" | "cprImportAdminKey">>(
      RUNTIME_CPR_IMPORT_SETTINGS_KEY,
      {
        cprImportEnabled: fallback.cprImportEnabled ?? false,
        cprImportApiUrl: fallback.cprImportApiUrl ?? "",
        cprImportAdminKey: fallback.cprImportAdminKey ?? "",
      },
    );
    const provider = await this.ensureJson<Pick<RuntimeConfigOverrides, "providerId" | "providerFlow" | "grokWebchat2ApiUrl" | "grokWebchat2ApiAdminKey">>(
      RUNTIME_PROVIDER_SETTINGS_KEY,
      {
        providerId: fallback.providerId ?? "grok",
        providerFlow: fallback.providerFlow ?? "oauth-only",
        grokWebchat2ApiUrl: fallback.grokWebchat2ApiUrl ?? "",
        grokWebchat2ApiAdminKey: fallback.grokWebchat2ApiAdminKey ?? "",
      },
    );
    const automation = await this.ensureJson<RuntimeAutomationOverrides>(
      RUNTIME_AUTOMATION_SETTINGS_KEY,
      {
        signupScenario: fallback.signupScenario ?? "chatgpt",
        agentIdentityEnabled: fallback.agentIdentityEnabled ?? false,
      },
    );

    return {
      mail,
      sms,
      providerId: normalizeProviderId(provider.providerId),
      providerFlow: normalizeProviderFlow(provider.providerFlow),
      signupScenario: normalizeSignupScenario(automation.signupScenario),
      agentIdentityEnabled: Boolean(automation.agentIdentityEnabled),
      sub2apiEnabled: sub2api.sub2apiEnabled,
      sub2apiApiUrl: sub2api.sub2apiApiUrl,
      sub2apiApiKey: sub2api.sub2apiApiKey,
      sub2apiGroupIds: sub2api.sub2apiGroupIds,
      sub2apiAccountPriority: sub2api.sub2apiAccountPriority,
      cprImportEnabled: cprImport.cprImportEnabled,
      cprImportApiUrl: cprImport.cprImportApiUrl,
      cprImportAdminKey: cprImport.cprImportAdminKey,
      grokWebchat2ApiUrl: String(provider.grokWebchat2ApiUrl ?? "").trim(),
      grokWebchat2ApiAdminKey: String(provider.grokWebchat2ApiAdminKey ?? "").trim(),
    };
  }

  async ensureProviderRuntimeOverrides(
    providerId: RuntimeProviderScope,
    fallback: RuntimeConfigOverrides = defaultRuntimeOverridesFromEnv(),
  ): Promise<RuntimeConfigOverrides> {
    const scope = normalizeRuntimeProviderScope(providerId);
    const legacy = await this.ensureRuntimeOverrides(fallback);
    const mail = await this.ensureJson<RuntimeMailOverrides>(
      providerScopedSettingKey(RUNTIME_MAIL_SETTINGS_KEY, scope),
      legacy.mail ?? fallback.mail ?? {},
    );
    const sms = await this.ensureJson<RuntimeSmsOverrides>(
      providerScopedSettingKey(RUNTIME_SMS_SETTINGS_KEY, scope),
      legacy.sms ?? fallback.sms ?? {},
    );
    const sub2api = await this.ensureJson<Pick<RuntimeConfigOverrides, "sub2apiEnabled" | "sub2apiApiUrl" | "sub2apiApiKey" | "sub2apiGroupIds" | "sub2apiAccountPriority">>(
      providerScopedSettingKey(RUNTIME_SUB2API_SETTINGS_KEY, scope),
      {
        sub2apiEnabled: legacy.sub2apiEnabled ?? fallback.sub2apiEnabled ?? false,
        sub2apiApiUrl: legacy.sub2apiApiUrl ?? fallback.sub2apiApiUrl ?? "",
        sub2apiApiKey: legacy.sub2apiApiKey ?? fallback.sub2apiApiKey ?? "",
        sub2apiGroupIds: legacy.sub2apiGroupIds ?? fallback.sub2apiGroupIds ?? "",
        sub2apiAccountPriority: legacy.sub2apiAccountPriority ?? fallback.sub2apiAccountPriority ?? 1,
      },
    );
    const cprImport = await this.ensureJson<Pick<RuntimeConfigOverrides, "cprImportEnabled" | "cprImportApiUrl" | "cprImportAdminKey">>(
      providerScopedSettingKey(RUNTIME_CPR_IMPORT_SETTINGS_KEY, scope),
      {
        cprImportEnabled: legacy.cprImportEnabled ?? fallback.cprImportEnabled ?? false,
        cprImportApiUrl: legacy.cprImportApiUrl ?? fallback.cprImportApiUrl ?? "",
        cprImportAdminKey: legacy.cprImportAdminKey ?? fallback.cprImportAdminKey ?? "",
      },
    );
    const provider = await this.ensureJson<Pick<RuntimeConfigOverrides, "providerFlow" | "grokWebchat2ApiUrl" | "grokWebchat2ApiAdminKey">>(
      providerScopedSettingKey(RUNTIME_PROVIDER_SETTINGS_KEY, scope),
      {
        providerFlow: scope === "grok"
          ? (legacy.providerId === "grok" ? legacy.providerFlow : "oauth-only")
          : (legacy.providerId === "openai" ? legacy.providerFlow : "codex-oauth"),
        grokWebchat2ApiUrl: legacy.grokWebchat2ApiUrl ?? fallback.grokWebchat2ApiUrl ?? "",
        grokWebchat2ApiAdminKey: legacy.grokWebchat2ApiAdminKey ?? fallback.grokWebchat2ApiAdminKey ?? "",
      },
    );
    const automation = await this.ensureJson<RuntimeAutomationOverrides>(
      providerScopedSettingKey(RUNTIME_AUTOMATION_SETTINGS_KEY, scope),
      {
        signupScenario: legacy.signupScenario ?? fallback.signupScenario ?? "chatgpt",
        agentIdentityEnabled: legacy.agentIdentityEnabled ?? fallback.agentIdentityEnabled ?? false,
      },
    );

    return {
      mail,
      sms,
      providerId: scope,
      providerFlow: scope === "grok"
        ? (provider.providerFlow === "full" ? "full" : "oauth-only")
        : "codex-oauth",
      signupScenario: normalizeSignupScenario(automation.signupScenario),
      agentIdentityEnabled: Boolean(automation.agentIdentityEnabled),
      sub2apiEnabled: sub2api.sub2apiEnabled,
      sub2apiApiUrl: sub2api.sub2apiApiUrl,
      sub2apiApiKey: sub2api.sub2apiApiKey,
      sub2apiGroupIds: sub2api.sub2apiGroupIds,
      sub2apiAccountPriority: sub2api.sub2apiAccountPriority,
      cprImportEnabled: cprImport.cprImportEnabled,
      cprImportApiUrl: cprImport.cprImportApiUrl,
      cprImportAdminKey: cprImport.cprImportAdminKey,
      grokWebchat2ApiUrl: String(provider.grokWebchat2ApiUrl ?? "").trim(),
      grokWebchat2ApiAdminKey: String(provider.grokWebchat2ApiAdminKey ?? "").trim(),
    };
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    return null;
  }
}
