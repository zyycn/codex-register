import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);
dayjs.extend(timezone);

export const APP_TIME_ZONE = "Asia/Shanghai";

dayjs.tz.setDefault(APP_TIME_ZONE);

export function nowIso(): string {
  return dayjs().toISOString();
}

export function toIso(value?: string | number | Date | null): string {
  if (!value) {
    return "";
  }

  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.toISOString() : String(value);
}

export function addMsToIso(milliseconds: number, base?: string | number | Date | null): string {
  const parsed = base ? dayjs(base) : dayjs();
  return parsed.add(milliseconds, "millisecond").toISOString();
}

export function formatAppTime(value: string | number | Date | null | undefined, format = "YYYY-MM-DD HH:mm:ss"): string {
  if (!value) {
    return "";
  }

  const parsed = dayjs(value);
  if (!parsed.isValid()) {
    return String(value);
  }

  // dayjs.tz.setDefault() does not affect dayjs(value), so conversion stays here.
  return parsed.tz(APP_TIME_ZONE).format(format);
}

export function createRuntimeTimestamp(format = "YYYY-MM-DD_HH-mm-ss"): string {
  return dayjs().tz(APP_TIME_ZONE).format(format);
}
