import { onMounted, onUnmounted, readonly, shallowRef } from "vue";

import {
  deleteGrokAccount,
  listGrokAccounts,
  testGrokAccountAccess,
  testGrokAccountAccessBatch,
  updateGrokAccountAvailability,
} from "./accounts.api";
import type {
  GrokAccount,
  GrokAccountAvailability,
} from "../shared/grok.types";

const AUTO_REFRESH_INTERVAL_MS = 5_000;

export function useGrokAccounts() {
  const items = shallowRef<GrokAccount[]>([]);
  const total = shallowRef(0);
  const page = shallowRef(1);
  const pageSize = shallowRef("20");
  const search = shallowRef("");
  const availability = shallowRef<GrokAccountAvailability | "all">("all");
  const loading = shallowRef(false);
  const actionAccountId = shallowRef("");
  const testingAccountIds = shallowRef<string[]>([]);
  const error = shallowRef("");
  let requestVersion = 0;
  let autoRefreshTimer: number | undefined;

  async function load(targetPage = page.value, silent = false): Promise<void> {
    const version = ++requestVersion;
    if (!silent) {
      loading.value = true;
      error.value = "";
    }
    try {
      const result = await listGrokAccounts({
        page: Math.max(1, targetPage),
        pageSize: Math.max(1, Number(pageSize.value) || 20),
        search: search.value,
        availability: availability.value,
      });
      if (version !== requestVersion) {
        return;
      }
      items.value = result.items;
      total.value = result.total;
      page.value = result.page;
      pageSize.value = String(result.pageSize);
    }
    catch (cause) {
      if (version === requestVersion && !silent) {
        error.value = cause instanceof Error ? cause.message : "无法读取 Grok 账号池";
      }
    }
    finally {
      if (version === requestVersion && !silent) {
        loading.value = false;
      }
    }
  }

  function refreshIfVisible(): void {
    if (
      document.visibilityState !== "visible"
      || loading.value
      || Boolean(actionAccountId.value)
    ) {
      return;
    }
    void load(page.value, true);
  }

  async function applyFilters(input: {
    search: string;
    availability: GrokAccountAvailability | "all";
  }): Promise<void> {
    search.value = input.search.trim();
    availability.value = input.availability;
    await load(1);
  }

  async function changePage(input: { page: number; pageSize: string }): Promise<void> {
    pageSize.value = input.pageSize;
    await load(input.page);
  }

  async function setAvailability(
    account: GrokAccount,
    next: "available" | "disabled",
  ): Promise<void> {
    if (actionAccountId.value) {
      return;
    }
    actionAccountId.value = account.id;
    error.value = "";
    try {
      await updateGrokAccountAvailability(account.id, next);
      await load();
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "账号状态更新失败";
    }
    finally {
      actionAccountId.value = "";
    }
  }

  async function remove(account: GrokAccount): Promise<boolean> {
    if (actionAccountId.value) {
      return false;
    }
    actionAccountId.value = account.id;
    error.value = "";
    try {
      await deleteGrokAccount(account.id);
      await load(items.value.length === 1 && page.value > 1 ? page.value - 1 : page.value);
      return true;
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "账号删除失败";
      return false;
    }
    finally {
      actionAccountId.value = "";
    }
  }

  async function testApiAccess(accountIds: string[]): Promise<boolean> {
    const ids = [...new Set(accountIds.map((value) => String(value || "").trim()).filter(Boolean))];
    if (ids.length === 0 || actionAccountId.value || testingAccountIds.value.length > 0) {
      return false;
    }
    testingAccountIds.value = ids;
    error.value = "";
    try {
      if (ids.length === 1) {
        await testGrokAccountAccess(ids[0]!);
      } else {
        await testGrokAccountAccessBatch(ids);
      }
      await load();
      return true;
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "Grok 接口权限检测失败";
      return false;
    }
    finally {
      testingAccountIds.value = [];
    }
  }

  onMounted(() => {
    void load();
    autoRefreshTimer = window.setInterval(refreshIfVisible, AUTO_REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("focus", refreshIfVisible);
  });

  onUnmounted(() => {
    if (autoRefreshTimer !== undefined) {
      window.clearInterval(autoRefreshTimer);
    }
    document.removeEventListener("visibilitychange", refreshIfVisible);
    window.removeEventListener("focus", refreshIfVisible);
  });

  return {
    items: readonly(items),
    total: readonly(total),
    page: readonly(page),
    pageSize: readonly(pageSize),
    loading: readonly(loading),
    actionAccountId: readonly(actionAccountId),
    testingAccountIds: readonly(testingAccountIds),
    error: readonly(error),
    load,
    applyFilters,
    changePage,
    setAvailability,
    remove,
    testApiAccess,
  };
}
