<script setup lang="ts">
import { shallowRef } from "vue";

import { getOpenAiDelivery, listOpenAiDeliveries } from "./delivery.api";
import type { OpenAiDeliveryDetail, OpenAiDeliveryListItem } from "./delivery.types";
import AppIcon from "@/components/AppIcon.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppToolbar from "@/components/page/AppToolbar.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import { usePaginatedList } from "@/composables/use-paginated-list";

import OpenAiDeliveryDetailDialog from "./OpenAiDeliveryDetailDialog.vue";
import OpenAiDeliveryTable from "./OpenAiDeliveryTable.vue";

const selected = shallowRef<OpenAiDeliveryDetail | null>(null);
const detailOpen = shallowRef(false);
const detailLoading = shallowRef(false);
const {
  items,
  total,
  page,
  pageSize,
  searchDraft,
  loading,
  load,
  applySearch,
  resetSearch,
  handlePaginationChange,
} = usePaginatedList<OpenAiDeliveryListItem>(listOpenAiDeliveries);

async function inspect(item: OpenAiDeliveryListItem): Promise<void> {
  detailOpen.value = true;
  detailLoading.value = true;
  selected.value = null;
  try {
    selected.value = await getOpenAiDelivery(item.runId);
  }
  finally {
    detailLoading.value = false;
  }
}

function closeDetail(): void {
  detailOpen.value = false;
  selected.value = null;
}

void load();
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
    <AppToolbar aria-label="OpenAI 交付数据检索">
      <AppFormField label="搜索交付数据" for="openai-delivery-search" class="min-w-0 flex-1 sm:max-w-xl">
        <BaseInput
          id="openai-delivery-search"
          v-model="searchDraft"
          placeholder="邮箱、Run ID 或 Account ID"
          @keyup.enter="applySearch"
        />
      </AppFormField>
      <template #actions>
        <AppStatusBadge tone="info" mono>{{ total.toLocaleString() }} 条</AppStatusBadge>
        <BaseButton variant="primary" :disabled="loading" @click="applySearch">
          <AppIcon name="icon-[mdi--magnify]" :size="16" />
          搜索
        </BaseButton>
        <BaseButton variant="outline" :disabled="loading || !searchDraft" @click="resetSearch">重置</BaseButton>
      </template>
    </AppToolbar>

    <OpenAiDeliveryTable :items="items" :loading="loading" @inspect="inspect" />
    <BasePagination
      v-model:page="page"
      v-model:page-size="pageSize"
      :total="total"
      :disabled="loading"
      @change="handlePaginationChange"
    />

    <OpenAiDeliveryDetailDialog
      :open="detailOpen"
      :detail="selected"
      :loading="detailLoading"
      @close="closeDetail"
    />
  </div>
</template>
