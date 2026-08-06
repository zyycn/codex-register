import request from "@/lib/request";

import type {
  IntegrationSettings,
  NodeProxyDelayResponse,
  NodeProxyNodesResponse,
  NodeProxySelectorsResponse,
  NodeProxySettings,
  ScheduleSettings,
  SmsCodeGgCountriesResponse,
  SmsCodeGgOperatorsResponse,
  SmsCodeGgProductsResponse,
  SmsCodeGgServicesResponse,
  Sub2ApiGroupsResponse,
  SmsCountriesResponse,
  SmsOperatorsResponse,
  SmsPoolPoolsResponse,
  SmsPoolServicesResponse,
} from "./type";

export async function getIntegrationSettings(providerId?: string): Promise<IntegrationSettings> {
  return request<IntegrationSettings>({
    method: "get",
    url: settingsPath(providerId, "integrations"),
  });
}

export async function updateIntegrationSettings(input: IntegrationSettings, providerId?: string): Promise<void> {
  await request<void>({
    method: "put",
    url: settingsPath(providerId, "integrations"),
    data: input,
  });
}

export async function getSub2ApiGroups(providerId?: string): Promise<Sub2ApiGroupsResponse> {
  return request<Sub2ApiGroupsResponse>({
    method: "get",
    url: settingsPath(providerId, "sub2api/groups"),
  });
}

export async function getHeroSmsCountries(providerId?: string): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: settingsPath(providerId, "hero-sms/countries"),
  });
}

export async function getHeroSmsOperators(input: {
  service: string;
  country: number;
}, providerId?: string): Promise<SmsOperatorsResponse> {
  return request<SmsOperatorsResponse>({
    method: "get",
    url: settingsPath(providerId, "hero-sms/operators"),
    params: input,
  });
}

export async function getSmsCodeGgCountries(providerId?: string): Promise<SmsCodeGgCountriesResponse> {
  return request<SmsCodeGgCountriesResponse>({
    method: "get",
    url: settingsPath(providerId, "smscode/countries"),
  });
}

export async function getSmsCodeGgServices(input: {
  country: number;
}, providerId?: string): Promise<SmsCodeGgServicesResponse> {
  return request<SmsCodeGgServicesResponse>({
    method: "get",
    url: settingsPath(providerId, "smscode/services"),
    params: input,
  });
}

export async function getSmsCodeGgProducts(input: {
  country: number;
  platform: number;
}, providerId?: string): Promise<SmsCodeGgProductsResponse> {
  return request<SmsCodeGgProductsResponse>({
    method: "get",
    url: settingsPath(providerId, "smscode/products"),
    params: input,
  });
}

export async function getSmsCodeGgOperators(input: {
  country: number;
  platform: number;
}, providerId?: string): Promise<SmsCodeGgOperatorsResponse> {
  return request<SmsCodeGgOperatorsResponse>({
    method: "get",
    url: settingsPath(providerId, "smscode/operators"),
    params: input,
  });
}

export async function getSmsPoolCountries(providerId?: string): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: settingsPath(providerId, "sms-pool/countries"),
  });
}

export async function getSmsPoolServices(input: {
  country: number;
}, providerId?: string): Promise<SmsPoolServicesResponse> {
  return request<SmsPoolServicesResponse>({
    method: "get",
    url: settingsPath(providerId, "sms-pool/services"),
    params: input,
  });
}

export async function getSmsPoolPools(providerId?: string): Promise<SmsPoolPoolsResponse> {
  return request<SmsPoolPoolsResponse>({
    method: "get",
    url: settingsPath(providerId, "sms-pool/pools"),
  });
}

export async function getSmsBowerCountries(providerId?: string): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: settingsPath(providerId, "smsbower/countries"),
  });
}

export async function getGrizzlySmsCountries(providerId?: string): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: settingsPath(providerId, "grizzlysms/countries"),
  });
}

export async function getScheduleSettings(providerId?: string): Promise<ScheduleSettings> {
  return request<ScheduleSettings>({
    method: "get",
    url: settingsPath(providerId, "schedule"),
  });
}

export async function updateScheduleSettings(input: ScheduleSettings, providerId?: string): Promise<ScheduleSettings> {
  return request<ScheduleSettings>({
    method: "put",
    url: settingsPath(providerId, "schedule"),
    data: input,
  });
}

export async function getNodeProxySettings(providerId?: string): Promise<NodeProxySettings> {
  return request<NodeProxySettings>({
    method: "get",
    url: settingsPath(providerId, "node-proxy"),
  });
}

export async function updateNodeProxySettings(input: NodeProxySettings, providerId?: string): Promise<NodeProxySettings> {
  return request<NodeProxySettings>({
    method: "put",
    url: settingsPath(providerId, "node-proxy"),
    data: input,
  });
}

export async function getNodeProxySelectors(input: Pick<NodeProxySettings, "controllerUrl" | "secret">, providerId?: string): Promise<NodeProxySelectorsResponse> {
  return request<NodeProxySelectorsResponse>({
    method: "get",
    url: settingsPath(providerId, "node-proxy/selectors"),
    params: input,
  });
}

export async function getNodeProxyNodes(input: Pick<NodeProxySettings, "controllerUrl" | "secret" | "selector">, providerId?: string): Promise<NodeProxyNodesResponse> {
  return request<NodeProxyNodesResponse>({
    method: "get",
    url: settingsPath(providerId, "node-proxy/nodes"),
    params: input,
  });
}

export async function getNodeProxyDelay(input: Pick<NodeProxySettings, "controllerUrl" | "secret"> & { name: string }, providerId?: string): Promise<NodeProxyDelayResponse> {
  return request<NodeProxyDelayResponse>({
    method: "get",
    url: settingsPath(providerId, "node-proxy/delay"),
    params: input,
  });
}

function settingsPath(providerId: string | undefined, suffix: string): string {
  const scope = String(providerId || "").trim().toLowerCase();
  return scope === "openai" || scope === "grok"
    ? `/providers/${scope}/settings/${suffix}`
    : `/settings/${suffix}`;
}
