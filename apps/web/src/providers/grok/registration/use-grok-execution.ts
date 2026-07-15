import { readonly, shallowRef } from "vue";

import { createGrokExecution } from "./executions.api";
import type {
  GrokExecutionCommand,
  GrokExecutionReceipt,
} from "./execution.types";

export function useGrokExecution() {
  const submitting = shallowRef(false);
  const error = shallowRef("");
  const receipt = shallowRef<GrokExecutionReceipt | null>(null);

  async function submit(command: GrokExecutionCommand): Promise<void> {
    if (submitting.value) {
      return;
    }
    submitting.value = true;
    error.value = "";
    receipt.value = null;
    try {
      receipt.value = await createGrokExecution(command);
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "Grok 任务提交失败";
    }
    finally {
      submitting.value = false;
    }
  }

  return {
    submitting: readonly(submitting),
    error: readonly(error),
    receipt: readonly(receipt),
    submit,
  };
}
