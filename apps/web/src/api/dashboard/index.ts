import request from "@/lib/request";
import { withAuthToken } from "@/lib/auth-url";

import type {
  DashboardSnapshot,
  RuntimeCommandResponse,
  RuntimeStartInput,
  TakeoverStartResponse,
} from "./type";

export function isActiveJobStatus(status: unknown): boolean {
  const normalized = String(status || "");
  return normalized === "starting" || normalized === "running";
}

export async function getDashboardSnapshot(signal?: AbortSignal): Promise<DashboardSnapshot> {
  return request<DashboardSnapshot>({
    method: "get",
    url: "/dashboard/snapshot",
    signal,
  });
}

export function createDashboardStream(): EventSource {
  return new EventSource(withAuthToken("/api/dashboard/stream"));
}

export async function startRuntime(input: RuntimeStartInput): Promise<RuntimeCommandResponse> {
  return request<RuntimeCommandResponse>({
    method: "post",
    url: "/runtime/start",
    data: input,
  });
}

export async function stopRuntime(): Promise<RuntimeCommandResponse> {
  return request<RuntimeCommandResponse>({
    method: "post",
    url: "/runtime/stop",
  });
}

export async function startTakeover(): Promise<TakeoverStartResponse> {
  return request<TakeoverStartResponse>({
    method: "post",
    url: "/dashboard/takeover/start",
  });
}
