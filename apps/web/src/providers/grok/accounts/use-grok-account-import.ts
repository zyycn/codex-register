import { readonly, shallowRef } from "vue";

import type { GrokImportResult } from "../shared/grok.types";
import { importGrokAccountsCli } from "./accounts.api";

export function useGrokAccountImport() {
  const file = shallowRef<File | null>(null);
  const loading = shallowRef(false);
  const error = shallowRef("");
  const result = shallowRef<GrokImportResult | null>(null);

  function selectFile(next: File | null): void {
    error.value = "";
    result.value = null;
    if (next && !/\.txt$/i.test(next.name)) {
      file.value = null;
      error.value = "仅支持 .txt 格式";
      return;
    }
    if (next && next.size > 2 * 1024 * 1024) {
      file.value = null;
      error.value = "accounts_cli.txt 不能超过 2 MiB";
      return;
    }
    file.value = next;
  }

  async function submit(): Promise<GrokImportResult | null> {
    if (!file.value || loading.value) {
      return null;
    }
    loading.value = true;
    error.value = "";
    result.value = null;
    try {
      result.value = await importGrokAccountsCli(file.value);
      return result.value;
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "accounts_cli.txt 导入失败";
      return null;
    }
    finally {
      loading.value = false;
    }
  }

  function reset(): void {
    file.value = null;
    loading.value = false;
    error.value = "";
    result.value = null;
  }

  return {
    file: readonly(file),
    loading: readonly(loading),
    error: readonly(error),
    result: readonly(result),
    selectFile,
    submit,
    reset,
  };
}
