import { onMounted, readonly, shallowRef } from "vue";

import { listGrokAccounts } from "../accounts/accounts.api";
import type { GrokAccount } from "../shared/grok.types";

export function useGrokAvailableAccounts() {
  const accounts = shallowRef<GrokAccount[]>([]);
  const search = shallowRef("");
  const page = shallowRef(1);
  const pageSize = shallowRef(8);
  const total = shallowRef(0);
  const totalPages = shallowRef(1);
  const loading = shallowRef(false);
  const error = shallowRef("");
  let requestVersion = 0;

  async function load(targetPage = page.value): Promise<void> {
    const version = ++requestVersion;
    loading.value = true;
    error.value = "";
    try {
      const result = await listGrokAccounts({
        page: targetPage,
        pageSize: pageSize.value,
        search: search.value || undefined,
        availability: "available",
      });
      if (version !== requestVersion) {
        return;
      }
      accounts.value = result.items;
      page.value = result.page;
      total.value = result.total;
      totalPages.value = result.totalPages;
    }
    catch (cause) {
      if (version === requestVersion) {
        error.value = cause instanceof Error ? cause.message : "无法读取可用 Grok 账号";
      }
    }
    finally {
      if (version === requestVersion) {
        loading.value = false;
      }
    }
  }

  async function refresh(): Promise<void> {
    await load(page.value);
  }

  async function searchAccounts(value: string): Promise<void> {
    search.value = value.trim();
    page.value = 1;
    await load(1);
  }

  async function changePage(nextPage: number): Promise<void> {
    const targetPage = Math.max(1, Math.min(Math.round(nextPage), totalPages.value));
    if (targetPage === page.value && accounts.value.length > 0) {
      return;
    }
    await load(targetPage);
  }

  onMounted(() => {
    void refresh();
  });

  return {
    accounts: readonly(accounts),
    search: readonly(search),
    page: readonly(page),
    pageSize: readonly(pageSize),
    total: readonly(total),
    totalPages: readonly(totalPages),
    loading: readonly(loading),
    error: readonly(error),
    load,
    refresh,
    searchAccounts,
    changePage,
  };
}
