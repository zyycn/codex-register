<script setup lang="ts">
import { computed } from "vue";

import AppExecutionReceipt from "@/components/feedback/AppExecutionReceipt.vue";
import GrokFlowTrack from "../shared/GrokFlowTrack.vue";
import GrokReadinessPanel from "../shared/GrokReadinessPanel.vue";
import GrokOAuthRunForm from "./GrokOAuthRunForm.vue";
import { useGrokAvailableAccounts } from "./use-grok-available-accounts";
import { useGrokExecution } from "./use-grok-execution";
import { useGrokReadiness } from "./use-grok-readiness";

const readiness = useGrokReadiness("oauth-only");
const execution = useGrokExecution();
const availableAccounts = useGrokAvailableAccounts();

const sub2apiReady = computed(() =>
  readiness.snapshot.value?.checks.find(check => check.id === "sub2api")?.ready ?? false);
const cprReady = computed(() =>
  readiness.snapshot.value?.checks.find(check => check.id === "cpr")?.ready ?? false);

async function searchAccounts(value: string): Promise<void> {
  await availableAccounts.searchAccounts(value);
}

async function changeAccountPage(page: number): Promise<void> {
  await availableAccounts.changePage(page);
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3.5">
    <div class="grid min-w-0 gap-3.5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
      <GrokOAuthRunForm
        :ready="readiness.snapshot.value?.ready ?? false"
        :sub2api-ready="sub2apiReady"
        :cpr-ready="cprReady"
        :accounts="availableAccounts.accounts.value"
        :account-page="availableAccounts.page.value"
        :account-page-size="availableAccounts.pageSize.value"
        :account-total="availableAccounts.total.value"
        :accounts-loading="availableAccounts.loading.value"
        :accounts-error="availableAccounts.error.value"
        :submitting="execution.submitting.value"
        @search-accounts="searchAccounts"
        @change-account-page="changeAccountPage"
        @submit="execution.submit"
      />
      <aside class="grid gap-3.5">
        <GrokReadinessPanel
          :snapshot="readiness.snapshot.value"
          :loading="readiness.loading.value"
          :error="readiness.error.value"
          @refresh="readiness.refresh"
        />
        <GrokFlowTrack flow="oauth-only" />
      </aside>
    </div>
    <AppExecutionReceipt
      :id="execution.receipt.value?.id"
      :kind="execution.receipt.value?.kind"
      :error="execution.error.value"
    />
  </div>
</template>
