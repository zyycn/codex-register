import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";

import {
  defaultRuntimeOverridesFromEnv,
  normalizeAutomationSource,
  normalizeOpenAiWorkspaceAction,
  normalizeSignupScenario,
} from "../common/automation-config";
import type { RuntimeAutomationOverrides, RuntimeConfigOverrides, RuntimeMailOverrides, RuntimeSmsOverrides } from "../common/automation-config";
import { nowIso } from "../common/datetime";
import { DrizzleService } from "../database/drizzle.service";
import { appSettings } from "../database/schema";

export const RUNTIME_MAIL_SETTINGS_KEY = "runtime_mail_config";
export const RUNTIME_SMS_SETTINGS_KEY = "runtime_sms_config";
export const RUNTIME_SUB2API_SETTINGS_KEY = "runtime_sub2api_config";
export const RUNTIME_CPR_IMPORT_SETTINGS_KEY = "runtime_cpr_import_config";
export const RUNTIME_SOURCE_SETTINGS_KEY = "runtime_source_config";
export const RUNTIME_AUTOMATION_SETTINGS_KEY = "runtime_automation_config";
export const RUNTIME_SCHEDULE_SETTINGS_KEY = "runtime_schedule_config";
export const RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY = "runtime_schedule_cursor";
export const RUNTIME_SUB2API_ERROR_SCHEDULE_CURSOR_SETTINGS_KEY = "runtime_sub2api_error_schedule_cursor";
export const RUNTIME_SMS_INVENTORY_MONITOR_CURSOR_SETTINGS_KEY = "runtime_sms_inventory_monitor_cursor";
export const RUNTIME_NODE_PROXY_SETTINGS_KEY = "runtime_node_proxy_config";
export const RUNTIME_NODE_PROXY_ROTATION_SETTINGS_KEY = "runtime_node_proxy_rotation";

export type RuntimeScheduleConfig = {
  enabled: boolean;
  sub2apiErrorMonitorEnabled: boolean;
  sub2apiErrorMonitorEveryMinutes: number;
  smsInventoryMonitorEnabled: boolean;
  smsInventoryMonitorIntervalSeconds: number;
  unit: "minutes" | "hours";
  every: number;
  count: number;
  sequentialTaskIntervalMinutes: number;
  mode: "random" | "sequential" | "continuous";
  windowStart: string;
  windowEnd: string;
};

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

type RuntimeScheduleConfigInput = Partial<RuntimeScheduleConfig> & {
  smsInventoryMonitorEveryMinutes?: unknown;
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
    sub2apiErrorMonitorEnabled: false,
    sub2apiErrorMonitorEveryMinutes: 10,
    smsInventoryMonitorEnabled: false,
    smsInventoryMonitorIntervalSeconds: 2,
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
    sub2apiErrorMonitorEnabled: Boolean(value?.sub2apiErrorMonitorEnabled ?? fallback.sub2apiErrorMonitorEnabled),
    sub2apiErrorMonitorEveryMinutes: Math.max(
      1,
      Math.round(Number(value?.sub2apiErrorMonitorEveryMinutes ?? fallback.sub2apiErrorMonitorEveryMinutes) || fallback.sub2apiErrorMonitorEveryMinutes),
    ),
    smsInventoryMonitorEnabled: Boolean(value?.smsInventoryMonitorEnabled ?? fallback.smsInventoryMonitorEnabled),
    smsInventoryMonitorIntervalSeconds: normalizeSmsInventoryMonitorIntervalSeconds(value, fallback.smsInventoryMonitorIntervalSeconds),
    unit,
    every: normalizeScheduleIntervalForMode(requestedEvery, unit, count, mode, sequentialTaskIntervalMinutes),
    count,
    sequentialTaskIntervalMinutes,
    mode,
    windowStart: String(value?.windowStart ?? fallback.windowStart),
    windowEnd: String(value?.windowEnd ?? fallback.windowEnd),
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
  value: RuntimeScheduleConfigInput | null | undefined,
  fallback: number,
): number {
  const rawSeconds = Number(value?.smsInventoryMonitorIntervalSeconds);
  if (Number.isFinite(rawSeconds) && rawSeconds > 0) {
    return Math.max(2, Math.round(rawSeconds));
  }

  const legacyMinutes = Number(value?.smsInventoryMonitorEveryMinutes);
  if (Number.isFinite(legacyMinutes) && legacyMinutes > 0) {
    return Math.max(2, Math.round(legacyMinutes * 60));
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
export class SettingsService {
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
    const source = await this.ensureJson<Pick<RuntimeConfigOverrides, "automationSource" | "openaiChatgptWorkspaceIds" | "openaiChatgptWorkspaceAction" | "grokWebchat2ApiUrl" | "grokWebchat2ApiAdminKey">>(
      RUNTIME_SOURCE_SETTINGS_KEY,
      {
        automationSource: fallback.automationSource ?? "openai-codex",
        openaiChatgptWorkspaceIds: fallback.openaiChatgptWorkspaceIds ?? "",
        openaiChatgptWorkspaceAction: fallback.openaiChatgptWorkspaceAction ?? "request",
        grokWebchat2ApiUrl: fallback.grokWebchat2ApiUrl ?? "",
        grokWebchat2ApiAdminKey: fallback.grokWebchat2ApiAdminKey ?? "",
      },
    );
    const automation = await this.ensureJson<RuntimeAutomationOverrides>(
      RUNTIME_AUTOMATION_SETTINGS_KEY,
      {
        signupScenario: fallback.signupScenario ?? "chatgpt",
      },
    );

    return {
      mail,
      sms,
      automationSource: normalizeAutomationSource(source.automationSource),
      signupScenario: normalizeSignupScenario(automation.signupScenario),
      sub2apiEnabled: sub2api.sub2apiEnabled,
      sub2apiApiUrl: sub2api.sub2apiApiUrl,
      sub2apiApiKey: sub2api.sub2apiApiKey,
      sub2apiGroupIds: sub2api.sub2apiGroupIds,
      sub2apiAccountPriority: sub2api.sub2apiAccountPriority,
      cprImportEnabled: cprImport.cprImportEnabled,
      cprImportApiUrl: cprImport.cprImportApiUrl,
      cprImportAdminKey: cprImport.cprImportAdminKey,
      openaiChatgptWorkspaceIds: String(source.openaiChatgptWorkspaceIds ?? "").trim(),
      openaiChatgptWorkspaceAction: normalizeOpenAiWorkspaceAction(source.openaiChatgptWorkspaceAction),
      grokWebchat2ApiUrl: String(source.grokWebchat2ApiUrl ?? "").trim(),
      grokWebchat2ApiAdminKey: String(source.grokWebchat2ApiAdminKey ?? "").trim(),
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
