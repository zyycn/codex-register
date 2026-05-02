import request from "@/lib/request";

import type {
  IntegrationSettings,
  ScheduleSettings,
  SmsCountriesResponse,
  SmsOperatorsResponse,
  SmsPoolPoolsResponse,
  SmsPoolServicesResponse,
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

export async function getHeroSmsCountries(): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: "/settings/hero-sms/countries",
  });
}

export async function getHeroSmsOperators(input: {
  service: string;
  country: number;
}): Promise<SmsOperatorsResponse> {
  return request<SmsOperatorsResponse>({
    method: "get",
    url: "/settings/hero-sms/operators",
    params: input,
  });
}

export async function getSmsPoolCountries(): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: "/settings/sms-pool/countries",
  });
}

export async function getSmsPoolServices(input: {
  country: number;
}): Promise<SmsPoolServicesResponse> {
  return request<SmsPoolServicesResponse>({
    method: "get",
    url: "/settings/sms-pool/services",
    params: input,
  });
}

export async function getSmsPoolPools(): Promise<SmsPoolPoolsResponse> {
  return request<SmsPoolPoolsResponse>({
    method: "get",
    url: "/settings/sms-pool/pools",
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
