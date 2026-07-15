<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from "vue";

import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import BasePagination from "@/components/ui/BasePagination.vue";

import type {
  GrokAccount,
  GrokAccountAvailability,
} from "../shared/grok.types";
import GrokAccountDeleteDialog from "./GrokAccountDeleteDialog.vue";
import GrokAccountImportDialog from "./GrokAccountImportDialog.vue";
import GrokAccountTable from "./GrokAccountTable.vue";
import GrokAccountToolbar from "./GrokAccountToolbar.vue";
import { useGrokAccountImport } from "./use-grok-account-import";
import { useGrokAccounts } from "./use-grok-accounts";

const accounts = useGrokAccounts();
const importer = useGrokAccountImport();
const searchDraft = shallowRef("");
const availabilityDraft = shallowRef<GrokAccountAvailability | "all">("all");
const importOpen = shallowRef(false);
const pendingDelete = shallowRef<GrokAccount | null>(null);
const selectedAccountIds = shallowRef<string[]>([]);
let searchTimer: ReturnType<typeof setTimeout> | undefined;

const pageModel = computed({
  get: () => accounts.page.value,
  set: () => undefined,
});
const pageSizeModel = computed({
  get: () => accounts.pageSize.value,
  set: () => undefined,
});

async function applyFilters(): Promise<void> {
  await accounts.applyFilters({
    search: searchDraft.value,
    availability: availabilityDraft.value,
  });
}

function cancelScheduledSearch(): void {
  if (searchTimer !== undefined) {
    clearTimeout(searchTimer);
    searchTimer = undefined;
  }
}

function resetFilters(): void {
  searchDraft.value = "";
  availabilityDraft.value = "all";
}

async function refreshAccounts(): Promise<void> {
  cancelScheduledSearch();
  await applyFilters();
}

function openImport(): void {
  importer.reset();
  importOpen.value = true;
}

function closeImport(): void {
  importOpen.value = false;
  importer.reset();
}

async function submitImport(): Promise<void> {
  const result = await importer.submit();
  if (result) {
    await accounts.load(1);
  }
}

async function confirmDelete(): Promise<void> {
  if (!pendingDelete.value) {
    return;
  }
  if (await accounts.remove(pendingDelete.value)) {
    pendingDelete.value = null;
  }
}

function toggleSelection(accountId: string): void {
  selectedAccountIds.value = selectedAccountIds.value.includes(accountId)
    ? selectedAccountIds.value.filter((id) => id !== accountId)
    : [...selectedAccountIds.value, accountId];
}

function togglePageSelection(selected: boolean): void {
  const pageIds = accounts.items.value.map((account) => account.id);
  selectedAccountIds.value = selected
    ? [...new Set([...selectedAccountIds.value, ...pageIds])]
    : selectedAccountIds.value.filter((id) => !pageIds.includes(id));
}

async function testSelected(): Promise<void> {
  if (await accounts.testApiAccess(selectedAccountIds.value)) {
    selectedAccountIds.value = [];
  }
}

watch(searchDraft, () => {
  cancelScheduledSearch();
  searchTimer = setTimeout(() => {
    searchTimer = undefined;
    void applyFilters();
  }, 280);
});

watch(availabilityDraft, () => {
  cancelScheduledSearch();
  void applyFilters();
});

onBeforeUnmount(cancelScheduledSearch);
</script>

<template>
  <div class="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3.5">
    <GrokAccountToolbar
      v-model:search="searchDraft"
      v-model:availability="availabilityDraft"
      :total="accounts.total.value"
      :loading="accounts.loading.value"
      :selected-count="selectedAccountIds.length"
      :testing="accounts.testingAccountIds.value.length > 0"
      @reset="resetFilters"
      @refresh="refreshAccounts"
      @import="openImport"
      @test-selected="testSelected"
    />

    <AppInlineAlert v-if="accounts.error.value" tone="danger">
      {{ accounts.error.value }}
    </AppInlineAlert>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">
      <GrokAccountTable
        :items="accounts.items.value"
        :loading="accounts.loading.value"
        :action-account-id="accounts.actionAccountId.value"
        :selected-ids="selectedAccountIds"
        :testing-account-ids="accounts.testingAccountIds.value"
        @set-availability="accounts.setAvailability"
        @delete="pendingDelete = $event"
        @toggle-selection="toggleSelection"
        @toggle-page-selection="togglePageSelection"
        @test-access="accounts.testApiAccess"
      />

      <BasePagination
        v-model:page="pageModel"
        v-model:page-size="pageSizeModel"
        :total="accounts.total.value"
        :disabled="accounts.loading.value"
        @change="accounts.changePage"
      />
    </div>

    <GrokAccountImportDialog
      :open="importOpen"
      :file="importer.file.value"
      :loading="importer.loading.value"
      :error="importer.error.value"
      :result="importer.result.value"
      @close="closeImport"
      @select-file="importer.selectFile"
      @submit="submitImport"
    />

    <GrokAccountDeleteDialog
      :account="pendingDelete"
      :loading="Boolean(accounts.actionAccountId.value)"
      @close="pendingDelete = null"
      @confirm="confirmDelete"
    />
  </div>
</template>
