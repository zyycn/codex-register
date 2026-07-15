import { readonly, shallowRef } from "vue";

import { createOpenAiExecution } from "./executions.api";
import type {
  OpenAiExecutionCommand,
  OpenAiExecutionReceipt,
} from "./execution.types";

export function useOpenAiExecution() {
  const submitting = shallowRef(false);
  const error = shallowRef("");
  const receipt = shallowRef<OpenAiExecutionReceipt | null>(null);

  async function submit(command: OpenAiExecutionCommand): Promise<void> {
    if (submitting.value) {
      return;
    }
    submitting.value = true;
    error.value = "";
    receipt.value = null;
    try {
      receipt.value = await createOpenAiExecution(command);
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "OpenAI 任务提交失败";
    }
    finally {
      submitting.value = false;
    }
  }

  function reset(): void {
    error.value = "";
    receipt.value = null;
  }

  return {
    submitting: readonly(submitting),
    error: readonly(error),
    receipt: readonly(receipt),
    reset,
    submit,
  };
}
