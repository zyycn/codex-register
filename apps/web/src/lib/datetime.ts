import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);
dayjs.extend(timezone);

export const APP_TIME_ZONE = "Asia/Shanghai";

dayjs.tz.setDefault(APP_TIME_ZONE);

export const toAppTime = (value?: string | number | Date | null) => {
  if (!value) {
    return null;
  }

  const parsed = dayjs(value);
  if (!parsed.isValid()) {
    return null;
  }

  // dayjs.tz.setDefault() does not affect dayjs(value), so conversion stays here.
  return parsed.tz(APP_TIME_ZONE);
};

export const formatChinaTime = (value: string | number | Date | null | undefined): string => {
  const parsed = toAppTime(value);
  if (!parsed) {
    if (!value) {
      return "";
    }
    return String(value);
  }

  return parsed.format("YYYY-MM-DD HH:mm:ss");
};

export const isFutureTime = (value: string | number | Date | null | undefined): boolean => {
  const parsed = toAppTime(value);
  if (!parsed) {
    return false;
  }
  return parsed.isAfter(dayjs().tz(APP_TIME_ZONE));
};
