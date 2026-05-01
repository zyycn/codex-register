import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";

import { defaultRuntimeOverridesFromEnv } from "../common/automation-config";
import type { RuntimeConfigOverrides, RuntimeMailOverrides, RuntimeSmsOverrides } from "../common/automation-config";
import { nowIso } from "../common/datetime";
import { DrizzleService } from "../database/drizzle.service";
import { appSettings } from "../database/schema";

export const RUNTIME_MAIL_SETTINGS_KEY = "runtime_mail_config";
export const RUNTIME_SMS_SETTINGS_KEY = "runtime_sms_config";
export const RUNTIME_SUB2API_SETTINGS_KEY = "runtime_sub2api_config";
export const RUNTIME_SCHEDULE_SETTINGS_KEY = "runtime_schedule_config";
export const RUNTIME_SCHEDULE_CURSOR_SETTINGS_KEY = "runtime_schedule_cursor";

export type RuntimeScheduleConfig = {
  enabled: boolean;
  unit: "minutes" | "hours";
  every: number;
  count: number;
  mode: "random" | "sequential" | "continuous";
  windowStart: string;
  windowEnd: string;
};

export type RuntimeScheduleCursor = {
  lastSlotKey: string;
  pendingSlotKey?: string;
  scheduledAt?: string;
  lastContinuousFinishedAt?: string;
  nextAdvanceMs?: number;
  skippedReason?: string;
  updatedAt: string;
};

export function defaultRuntimeScheduleConfig(): RuntimeScheduleConfig {
  return {
    enabled: false,
    unit: "minutes",
    every: 60,
    count: 1,
    mode: "random",
    windowStart: "",
    windowEnd: "",
  };
}

export function normalizeRuntimeScheduleConfig(value: Partial<RuntimeScheduleConfig> | null | undefined): RuntimeScheduleConfig {
  const fallback = defaultRuntimeScheduleConfig();
  const mode = normalizeScheduleMode(value?.mode);
  const count = Math.max(1, Math.round(Number(value?.count ?? fallback.count) || fallback.count));
  const unit = value?.unit === "hours" ? "hours" : "minutes";
  const requestedEvery = Math.max(1, Math.round(Number(value?.every ?? fallback.every) || fallback.every));
  return {
    enabled: Boolean(value?.enabled ?? fallback.enabled),
    unit,
    every: normalizeScheduleIntervalForMode(requestedEvery, unit, count, mode),
    count,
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
): number {
  if (mode !== "sequential") {
    return every;
  }

  const minimumMinutes = Math.max(1, count) * 5;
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
    const sub2api = await this.ensureJson<Pick<RuntimeConfigOverrides, "sub2apiEnabled" | "sub2apiApiUrl" | "sub2apiApiKey" | "sub2apiGroupIds">>(
      RUNTIME_SUB2API_SETTINGS_KEY,
      {
        sub2apiEnabled: fallback.sub2apiEnabled ?? false,
        sub2apiApiUrl: fallback.sub2apiApiUrl ?? "",
        sub2apiApiKey: fallback.sub2apiApiKey ?? "",
        sub2apiGroupIds: fallback.sub2apiGroupIds ?? "",
      },
    );

    return {
      mail,
      sms,
      sub2apiEnabled: sub2api.sub2apiEnabled,
      sub2apiApiUrl: sub2api.sub2apiApiUrl,
      sub2apiApiKey: sub2api.sub2apiApiKey,
      sub2apiGroupIds: sub2api.sub2apiGroupIds,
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
