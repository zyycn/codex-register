import { onMounted, readonly, shallowRef } from "vue";

import type {
  GrokFlow,
  GrokReadinessSnapshot,
} from "../shared/grok.types";
import { getGrokReadiness } from "./readiness.api";

export function useGrokReadiness(flow: GrokFlow) {
  const snapshot = shallowRef<GrokReadinessSnapshot | null>(null);
  const loading = shallowRef(false);
  const error = shallowRef("");

  async function refresh(): Promise<void> {
    if (loading.value) {
      return;
    }
    loading.value = true;
    error.value = "";
    try {
      snapshot.value = await getGrokReadiness(flow);
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "无法读取 Grok 就绪状态";
    }
    finally {
      loading.value = false;
    }
  }

  onMounted(() => {
    void refresh();
  });

  return {
    snapshot: readonly(snapshot),
    loading: readonly(loading),
    error: readonly(error),
    refresh,
  };
}
