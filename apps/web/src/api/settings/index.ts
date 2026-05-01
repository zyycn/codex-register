import request from "@/lib/request";

import type {
  IntegrationSettings,
  ScheduleSettings,
  SmsCountriesResponse,
  SmsOperatorsResponse,
} from "./type";

export async function getIntegrationSettings(): Promise<IntegrationSettings> {
  return request<IntegrationSettings>({
    method: "get",
    url: "/settings/integrations",
  });
}

export async function updateIntegrationSettings(input: IntegrationSettings): Promise<void> {
  await request<void>({
    method: "put",
    url: "/settings/integrations",
    data: input,
  });
}

export async function getSmsCountries(): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: "/settings/sms/countries",
  });
}

export async function getSmsOperators(input: {
  service: string;
  country: number;
}): Promise<SmsOperatorsResponse> {
  return request<SmsOperatorsResponse>({
    method: "get",
    url: "/settings/sms/operators",
    params: input,
  });
}

export async function getScheduleSettings(): Promise<ScheduleSettings> {
  return request<ScheduleSettings>({
    method: "get",
    url: "/settings/schedule",
  });
}

export async function updateScheduleSettings(input: ScheduleSettings): Promise<ScheduleSettings> {
  return request<ScheduleSettings>({
    method: "put",
    url: "/settings/schedule",
    data: input,
  });
}
