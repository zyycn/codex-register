import request from "@/lib/request";

import type {
  OpenAiExecutionCommand,
  OpenAiExecutionReceipt,
} from "./execution.types";

interface ExecutionResponse {
  id?: string;
  status?: string;
}

export async function createOpenAiExecution(
  command: OpenAiExecutionCommand,
): Promise<OpenAiExecutionReceipt> {
  const count = Math.max(1, Math.min(500, Math.round(Number(command.count || 1))));
  const payload = {
    providerId: "openai" as const,
    providerFlow: command.flow,
  };

  if (count === 1) {
    const job = await request<ExecutionResponse>({
      method: "post",
      url: "/jobs",
      data: payload,
    });
    return normalizeReceipt(job, "job");
  }

  const batch = await request<ExecutionResponse>({
    method: "post",
    url: "/batches",
    data: {
      name: `${executionLabel(command.flow)} ${new Date().toISOString()}`,
      mode: "sequential",
      count,
      payload,
    },
  });
  return normalizeReceipt(batch, "batch");
}

function normalizeReceipt(
  value: ExecutionResponse | null,
  kind: OpenAiExecutionReceipt["kind"],
): OpenAiExecutionReceipt {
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

function executionLabel(flow: OpenAiExecutionCommand["flow"]): string {
  return flow === "codex-oauth" ? "OpenAI Codex OAuth" : "OpenAI ChatGPT Session";
}
