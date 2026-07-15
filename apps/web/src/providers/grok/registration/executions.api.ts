import request from "@/lib/request";

import type {
  GrokExecutionCommand,
  GrokExecutionReceipt,
} from "./execution.types";

interface JobResponse {
  id?: string;
  status?: string;
}

interface BatchResponse {
  id?: string;
  status?: string;
}

export async function createGrokExecution(
  command: GrokExecutionCommand,
): Promise<GrokExecutionReceipt> {
  const count = Math.max(1, Math.min(500, Math.round(Number(command.count || 1))));
  const payload = {
    providerId: "grok" as const,
    providerFlow: command.flow,
    oauthOnly: command.flow === "oauth-only",
    sourceAccountId: command.sourceAccountId,
    deliveryPolicy: command.deliveryPolicy,
  };

  if (count === 1) {
    const job = await request<JobResponse>({
      method: "post",
      url: "/jobs",
      data: payload,
    });
    return normalizeReceipt(job, "job");
  }

  const batch = await request<BatchResponse>({
    method: "post",
    url: "/batches",
    data: {
      name: executionName(command.flow),
      mode: "sequential",
      count,
      payload,
    },
  });
  return normalizeReceipt(batch, "batch");
}

function normalizeReceipt(
  value: JobResponse | BatchResponse | null,
  kind: GrokExecutionReceipt["kind"],
): GrokExecutionReceipt {
  const id = String(value?.id || "").trim();
  if (!id) {
    throw new Error("服务端没有返回任务编号");
  }
  return {
    id,
    kind,
    status: String(value?.status || "pending"),
  };
}

function executionName(flow: GrokExecutionCommand["flow"]): string {
  const label = flow === "oauth-only" ? "Grok OAuth" : "Grok Full";
  return `${label} ${new Date().toISOString()}`;
}
