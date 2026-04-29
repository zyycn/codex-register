import request from "@/lib/request";

import type { IntegrationSettings, ScheduleSettings } from "./type";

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
