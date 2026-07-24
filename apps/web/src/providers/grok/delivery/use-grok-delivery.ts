import { computed, onMounted, readonly, shallowRef } from "vue";

import {
  listGrokAccounts,
} from "../accounts/accounts.api";
import type {
  GrokAccount,
  GrokCprPayload,
  GrokDeliveryUploadResult,
  GrokSub2ApiPayload,
} from "../shared/grok.types";
import {
  exportGrokCpr,
  exportGrokSub2Api,
  uploadGrokCpr,
  uploadGrokSub2Api,
} from "./delivery.api";

export type GrokDeliveryScope = "all" | "selected";
export type GrokDeliveryTarget = "sub2api" | "cpr";

export function useGrokDelivery() {
  const accounts = shallowRef<GrokAccount[]>([]);
  const total = shallowRef(0);
  const page = shallowRef(1);
  const pageSize = shallowRef(20);
  const totalPages = shallowRef(1);
  const search = shallowRef("");
  const loadingAccounts = shallowRef(false);
  const scope = shallowRef<GrokDeliveryScope>("all");
  const target = shallowRef<GrokDeliveryTarget>("sub2api");
  const selectedIds = shallowRef<string[]>([]);
  const exporting = shallowRef(false);
  const uploading = shallowRef(false);
  const error = shallowRef("");
  const uploadResult = shallowRef<GrokDeliveryUploadResult | null>(null);
  let requestVersion = 0;

  const selectedCount = computed(() => selectedIds.value.length);

  async function loadAccounts(): Promise<void> {
    const version = ++requestVersion;
    loadingAccounts.value = true;
    error.value = "";
    try {
      const result = await listGrokAccounts({
        page: page.value,
        pageSize: pageSize.value,
        search: search.value || undefined,
      });
      if (version !== requestVersion) {
        return;
      }
      accounts.value = result.items;
      total.value = result.total;
      page.value = result.page;
      totalPages.value = result.totalPages;
    }
    catch (cause) {
      if (version === requestVersion) {
        error.value = cause instanceof Error ? cause.message : "无法读取 Grok 交付账号";
      }
    }
    finally {
      if (version === requestVersion) {
        loadingAccounts.value = false;
      }
    }
  }

  function setSearch(value: string): void {
    search.value = value;
    page.value = 1;
  }

  async function changePage(nextPage: number, nextPageSize?: string): Promise<void> {
    if (nextPageSize) {
      const parsedSize = Number(nextPageSize);
      if ([20, 50, 100].includes(parsedSize) && parsedSize !== pageSize.value) {
        pageSize.value = parsedSize;
        page.value = 1;
        await loadAccounts();
        return;
      }
    }
    const targetPage = Math.max(1, Math.min(Math.round(nextPage), totalPages.value));
    if (targetPage === page.value && accounts.value.length > 0) {
      return;
    }
    page.value = targetPage;
    await loadAccounts();
  }

  function setScope(value: GrokDeliveryScope): void {
    scope.value = value;
    error.value = "";
    uploadResult.value = null;
  }

  function setTarget(value: GrokDeliveryTarget): void {
    target.value = value;
    error.value = "";
    uploadResult.value = null;
  }

  function setSelected(accountId: string, selected: boolean): void {
    scope.value = "selected";
    if (selected && !selectedIds.value.includes(accountId)) {
      selectedIds.value = [...selectedIds.value, accountId];
      return;
    }
    if (!selected) {
      selectedIds.value = selectedIds.value.filter(id => id !== accountId);
    }
  }

  function setPageSelected(accountIds: string[], selected: boolean): void {
    scope.value = "selected";
    const candidates = new Set(accountIds);
    if (selected) {
      selectedIds.value = Array.from(new Set([...selectedIds.value, ...accountIds]));
      return;
    }
    selectedIds.value = selectedIds.value.filter(id => !candidates.has(id));
  }

  async function exportPayload(): Promise<void> {
    if (exporting.value || uploading.value || selectionMissing()) {
      return;
    }
    exporting.value = true;
    error.value = "";
    uploadResult.value = null;
    try {
      const payload = target.value === "cpr"
        ? await exportGrokCpr(selectionIds())
        : await exportGrokSub2Api(selectionIds());
      downloadPayload(payload, target.value);
    }
    catch (cause) {
      error.value = cause instanceof Error
        ? cause.message
        : `${target.value === "cpr" ? "CPR" : "Sub2API"} 文件导出失败`;
    }
    finally {
      exporting.value = false;
    }
  }

  async function upload(): Promise<void> {
    if (uploading.value || exporting.value || selectionMissing()) {
      return;
    }
    uploading.value = true;
    error.value = "";
    uploadResult.value = null;
    try {
      uploadResult.value = target.value === "cpr"
        ? await uploadGrokCpr(selectionIds())
        : await uploadGrokSub2Api(selectionIds());
      if (!uploadResult.value.ok) {
        error.value = uploadResult.value.message;
      }
    }
    catch (cause) {
      error.value = cause instanceof Error
        ? cause.message
        : `${target.value === "cpr" ? "CPR" : "Sub2API"} 上传失败`;
    }
    finally {
      uploading.value = false;
    }
  }

  function selectionIds(): string[] | undefined {
    return scope.value === "selected" ? selectedIds.value : undefined;
  }

  function selectionMissing(): boolean {
    if (scope.value === "selected" && selectedIds.value.length === 0) {
      error.value = "请先选择至少一个有效 OAuth 账号";
      return true;
    }
    return false;
  }

  onMounted(() => {
    void loadAccounts();
  });

  return {
    accounts: readonly(accounts),
    total: readonly(total),
    page: readonly(page),
    pageSize: readonly(pageSize),
    totalPages: readonly(totalPages),
    search: readonly(search),
    loadingAccounts: readonly(loadingAccounts),
    scope: readonly(scope),
    target: readonly(target),
    selectedIds: readonly(selectedIds),
    selectedCount,
    exporting: readonly(exporting),
    uploading: readonly(uploading),
    error: readonly(error),
    uploadResult: readonly(uploadResult),
    setSearch,
    changePage,
    setScope,
    setTarget,
    setSelected,
    setPageSelected,
    loadAccounts,
    exportPayload,
    upload,
  };
}

function downloadPayload(
  payload: GrokSub2ApiPayload | GrokCprPayload,
  target: GrokDeliveryTarget,
): void {
  const content = `${JSON.stringify(payload, null, 2)}\n`;
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `grok-${target}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
