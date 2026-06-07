import request from "@/lib/request";

import type {
  IntegrationSettings,
  NodeProxyDelayResponse,
  NodeProxyNodesResponse,
  NodeProxySelectorsResponse,
  NodeProxySettings,
  ScheduleSettings,
  Sub2ApiGroupsResponse,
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

export async function getSub2ApiGroups(): Promise<Sub2ApiGroupsResponse> {
  return request<Sub2ApiGroupsResponse>({
    method: "get",
    url: "/settings/sub2api/groups",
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

export async function getSmsBowerCountries(): Promise<SmsCountriesResponse> {
  return request<SmsCountriesResponse>({
    method: "get",
    url: "/settings/smsbower/countries",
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

export async function getNodeProxySettings(): Promise<NodeProxySettings> {
  return request<NodeProxySettings>({
    method: "get",
    url: "/settings/node-proxy",
  });
}

export async function updateNodeProxySettings(input: NodeProxySettings): Promise<NodeProxySettings> {
  return request<NodeProxySettings>({
    method: "put",
    url: "/settings/node-proxy",
    data: input,
  });
}

export async function getNodeProxySelectors(input: Pick<NodeProxySettings, "controllerUrl" | "secret">): Promise<NodeProxySelectorsResponse> {
  return request<NodeProxySelectorsResponse>({
    method: "get",
    url: "/settings/node-proxy/selectors",
    params: input,
  });
}

export async function getNodeProxyNodes(input: Pick<NodeProxySettings, "controllerUrl" | "secret" | "selector">): Promise<NodeProxyNodesResponse> {
  return request<NodeProxyNodesResponse>({
    method: "get",
    url: "/settings/node-proxy/nodes",
    params: input,
  });
}

export async function getNodeProxyDelay(input: Pick<NodeProxySettings, "controllerUrl" | "secret"> & { name: string }): Promise<NodeProxyDelayResponse> {
  return request<NodeProxyDelayResponse>({
    method: "get",
    url: "/settings/node-proxy/delay",
    params: input,
  });
}
