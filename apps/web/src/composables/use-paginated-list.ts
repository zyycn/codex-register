import { ref } from "vue";

import type { PaginatedResult, PaginationParams } from "@/types/pagination";

type UsePaginatedListOptions = {
  initialPageSize?: string;
};

type LoadPage<T> = (params: PaginationParams) => Promise<PaginatedResult<T>>;

export function usePaginatedList<T>(
  loadPage: LoadPage<T>,
  options: UsePaginatedListOptions = {},
) {
  const items = ref<T[]>([]);
  const loading = ref(false);
  const searchDraft = ref("");
  const searchQuery = ref("");
  const page = ref(1);
  const pageSize = ref(options.initialPageSize || "20");
  const total = ref(0);

  const load = async (targetPage = page.value): Promise<void> => {
    if (loading.value) {
      return;
    }
    loading.value = true;
    try {
      const nextPage = Math.max(1, Math.round(Number(targetPage || 1)));
      const result = await loadPage({
        page: nextPage,
        pageSize: pageSize.value,
        search: searchQuery.value,
      });
      items.value = result.items;
      total.value = result.total;
      page.value = result.page;
      pageSize.value = String(result.pageSize);
    }
    finally {
      loading.value = false;
    }
  };

  const handlePaginationChange = async ({ page: nextPage }: { page: number; pageSize: string }): Promise<void> => {
    if (loading.value) {
      return;
    }
    await load(nextPage);
  };

  const applySearch = async (): Promise<void> => {
    if (loading.value) {
      return;
    }
    searchQuery.value = searchDraft.value.trim();
    await load(1);
  };

  const resetSearch = async (): Promise<void> => {
    if (loading.value) {
      return;
    }
    searchDraft.value = "";
    searchQuery.value = "";
    await load(1);
  };

  return {
    items,
    loading,
    searchDraft,
    searchQuery,
    page,
    pageSize,
    total,
    load,
    handlePaginationChange,
    applySearch,
    resetSearch,
  };
}
