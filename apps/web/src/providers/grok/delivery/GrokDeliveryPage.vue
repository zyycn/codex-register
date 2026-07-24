<script setup lang="ts">
import { computed, shallowRef } from "vue";
import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import BasePagination from "@/components/ui/BasePagination.vue";

import { useGrokReadiness } from "../registration/use-grok-readiness";
import GrokDeliveryAccounts from "./GrokDeliveryAccounts.vue";
import GrokDeliveryControls from "./GrokDeliveryControls.vue";
import { useGrokDelivery } from "./use-grok-delivery";

const delivery = useGrokDelivery();
const readiness = useGrokReadiness("oauth-only");
const searchDraft = shallowRef("");
const confirmUploadOpen = shallowRef(false);

const pageModel = computed({
  get: () => delivery.page.value,
  set: () => undefined,
});
const pageSizeModel = computed({
  get: () => String(delivery.pageSize.value),
  set: () => undefined,
});

const sub2apiCheck = computed(() =>
  readiness.snapshot.value?.checks.find(check => check.id === "sub2api") ?? null);
const cprCheck = computed(() =>
  readiness.snapshot.value?.checks.find(check => check.id === "cpr") ?? null);
const targetLabel = computed(() => delivery.target.value === "cpr" ? "CPR" : "Sub2API");

async function applySearch(): Promise<void> {
  delivery.setSearch(searchDraft.value);
  await delivery.loadAccounts();
}

async function confirmUpload(): Promise<void> {
  confirmUploadOpen.value = false;
  await delivery.upload();
}
</script>

<template>
  <div class="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3.5">
    <GrokDeliveryControls
      :scope="delivery.scope.value"
      :target="delivery.target.value"
      :selected-count="delivery.selectedCount.value"
      :total="delivery.total.value"
      :exporting="delivery.exporting.value"
      :uploading="delivery.uploading.value"
      :sub2api-ready="sub2apiCheck?.ready ?? false"
      :sub2api-detail="sub2apiCheck?.detail ?? ''"
      :cpr-ready="cprCheck?.ready ?? false"
      :cpr-detail="cprCheck?.detail ?? ''"
      :search="searchDraft"
      :result-count="delivery.accounts.value.length"
      :loading="delivery.loadingAccounts.value"
      @set-scope="delivery.setScope"
      @set-target="delivery.setTarget"
      @export="delivery.exportPayload"
      @upload="confirmUploadOpen = true"
      @update:search="searchDraft = $event"
      @search="applySearch"
      @refresh="delivery.loadAccounts"
    />

    <AppInlineAlert v-if="delivery.error.value" tone="danger">{{ delivery.error.value }}</AppInlineAlert>
    <AppInlineAlert v-if="delivery.uploadResult.value?.ok" tone="success">
      已上传 <span class="font-mono tabular-nums">{{ delivery.uploadResult.value.count.toLocaleString() }}</span> 个 Grok 账号到 {{ targetLabel }}。{{ delivery.uploadResult.value.message }}
    </AppInlineAlert>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
      <GrokDeliveryAccounts
        :accounts="delivery.accounts.value"
        :loading="delivery.loadingAccounts.value"
        :selected-ids="delivery.selectedIds.value"
        @select="delivery.setSelected"
        @select-page="delivery.setPageSelected"
      />

      <BasePagination
        v-model:page="pageModel"
        v-model:page-size="pageSizeModel"
        :total="delivery.total.value"
        :disabled="delivery.loadingAccounts.value"
        :page-size-options="[
          { label: '20 / 页', value: '20' },
          { label: '50 / 页', value: '50' },
          { label: '100 / 页', value: '100' },
        ]"
        @change="delivery.changePage($event.page, $event.pageSize)"
      />
    </div>

    <BaseDialog
      :open="confirmUploadOpen"
      :title="`直接上传到 ${targetLabel}`"
      :description="delivery.scope.value === 'all' ? `将上传全部有效 Grok OAuth 凭据到 ${targetLabel}。` : `将上传已选的 ${delivery.selectedCount.value} 个账号到 ${targetLabel}。`"
      max-width-class="max-w-lg"
      @close="confirmUploadOpen = false"
    >
      <div class="grid gap-4">
        <AppInlineAlert tone="warning">上传由服务端执行，使用当前 Provider 已保存的 {{ targetLabel }} 连接。</AppInlineAlert>
        <div class="flex justify-end gap-2">
          <BaseButton variant="outline" @click="confirmUploadOpen = false">取消</BaseButton>
          <BaseButton variant="primary" @click="confirmUpload">确认上传</BaseButton>
        </div>
      </div>
    </BaseDialog>
  </div>
</template>
