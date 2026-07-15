import request from "@/lib/request";

import type {
  GrokFlow,
  GrokReadinessSnapshot,
} from "../shared/grok.types";

export async function getGrokReadiness(flow: GrokFlow): Promise<GrokReadinessSnapshot> {
  return request<GrokReadinessSnapshot>({
    method: "get",
    url: "/providers/grok/readiness",
    params: { flow },
  });
}
