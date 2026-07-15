<script setup lang="ts">
import { computed } from "vue";

import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppSection from "@/components/page/AppSection.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseScrollbar from "@/components/ui/BaseScrollbar.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { formatChinaTime } from "@/lib/datetime";

import { credentialDisplay } from "../accounts/account-display";
import type { GrokAccount } from "../shared/grok.types";

const props = defineProps<{
  accounts: readonly GrokAccount[];
  loading: boolean;
  selectedIds: readonly string[];
}>();

const emit = defineEmits<{
  select: [accountId: string, selected: boolean];
  selectPage: [accountIds: string[], selected: boolean];
}>();

const eligibleAccounts = computed(() => props.accounts.filter(isDeliverable));
const pageSelected = computed(() =>
  eligibleAccounts.value.length > 0
  && eligibleAccounts.value.every(account => props.selectedIds.includes(account.id)));

function isDeliverable(account: GrokAccount): boolean {
  return account.availability !== "disabled"
    && account.oauthPresent
    && (account.credentialState === "oauth-valid" || account.credentialState === "oauth-expiring");
}

function formatExpiry(value: string | null): string {
  return value ? formatChinaTime(value) || "-" : "-";
}
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col">
    <BaseTable
      class="hidden md:flex"
      :loading="props.loading"
      caption="Grok 可交付账号"
      fill
    >
    <template #head>
      <th class="w-12 py-3">
        <BaseCheckbox
          :model-value="pageSelected"
          bare
          :disabled="eligibleAccounts.length === 0"
          @update:model-value="emit('selectPage', eligibleAccounts.map(account => account.id), Boolean($event))"
        ><span class="sr-only">选择当前页可交付账号</span></BaseCheckbox>
      </th>
      <th class="py-3">账号</th>
      <th class="py-3">OAuth 状态</th>
      <th class="py-3">到期时间</th>
      <th class="py-3">来源</th>
      <th class="py-3">可交付</th>
    </template>

    <tr v-for="account in props.accounts" :key="account.id">
      <td class="py-3">
        <BaseCheckbox
          :model-value="props.selectedIds.includes(account.id)"
          bare
          :disabled="!isDeliverable(account)"
          @update:model-value="emit('select', account.id, Boolean($event))"
        ><span class="sr-only">选择 {{ account.email }}</span></BaseCheckbox>
      </td>
      <td class="py-3">
        <div class="max-w-80 truncate text-[13px] font-semibold text-foreground" :title="account.email">{{ account.email }}</div>
        <div class="mt-0.5 max-w-80 truncate font-mono text-[10.5px] text-foreground-faint" :title="account.id">{{ account.id }}</div>
      </td>
      <td class="py-3">
        <AppStatusBadge :tone="credentialDisplay(account.credentialState).tone">
          {{ credentialDisplay(account.credentialState).label }}
        </AppStatusBadge>
      </td>
      <td class="py-3 font-mono text-[11px] tabular-nums" :title="account.oauthExpiresAt || ''">{{ formatExpiry(account.oauthExpiresAt) }}</td>
      <td class="py-3 text-foreground-muted">{{ account.origin }}</td>
      <td class="py-3">
        <AppStatusBadge :tone="isDeliverable(account) ? 'success' : 'neutral'">
          {{ isDeliverable(account) ? "可以交付" : "不可交付" }}
        </AppStatusBadge>
      </td>
    </tr>

      <template v-if="!props.loading && props.accounts.length === 0" #empty>
        <AppEmptyState icon="icon-[mdi--account-search-outline]" title="没有可交付账号" description="调整搜索或交付范围后重试。" />
      </template>
    </BaseTable>

    <AppSection
      class="flex min-h-0 flex-1 flex-col md:hidden"
      title="账号列表"
      description="选择会跨分页保留。"
      icon="icon-[mdi--checkbox-multiple-outline]"
      padding="none"
      body-class="min-h-0 flex-1"
      :stack-actions-on-mobile="false"
      :busy="props.loading"
    >
      <template #actions>
        <BaseCheckbox
          :model-value="pageSelected"
          bare
          :disabled="eligibleAccounts.length === 0"
          @update:model-value="emit('selectPage', eligibleAccounts.map(account => account.id), Boolean($event))"
        >
          <span class="font-medium text-foreground-muted">全选可交付</span>
        </BaseCheckbox>
      </template>

      <BaseScrollbar track-inset="default" view-class="p-3">
        <div v-if="props.loading" class="grid gap-2" aria-label="正在读取账号">
          <div v-for="index in 4" :key="index" class="h-28 animate-pulse rounded-(--ui-radius-md) bg-control-active shadow-ui-inset" />
        </div>

        <div v-else-if="props.accounts.length" class="grid gap-2">
          <article
            v-for="account in props.accounts"
            :key="account.id"
            class="rounded-(--ui-radius-md) bg-surface p-3 shadow-ui-soft"
            :class="props.selectedIds.includes(account.id)
              ? 'text-foreground shadow-ui-inset'
              : ''"
          >
            <div class="flex min-w-0 items-start gap-3">
              <BaseCheckbox
                class="mt-0.5"
                :model-value="props.selectedIds.includes(account.id)"
                bare
                :disabled="!isDeliverable(account)"
                @update:model-value="emit('select', account.id, Boolean($event))"
              ><span class="sr-only">选择 {{ account.email }}</span></BaseCheckbox>
              <div class="min-w-0 flex-1">
                <div class="truncate font-semibold text-foreground" :title="account.email">{{ account.email }}</div>
                <div class="mt-1 truncate font-mono text-xs text-foreground-faint" :title="account.id">{{ account.id }}</div>
              </div>
              <AppStatusBadge :tone="isDeliverable(account) ? 'success' : 'neutral'">
                {{ isDeliverable(account) ? "可交付" : "不可交付" }}
              </AppStatusBadge>
            </div>
            <div class="mt-3 grid grid-cols-3 gap-2 pt-2.5 shadow-[inset_0_1px_0_var(--ui-divider)]">
              <div class="min-w-0">
                <span class="mb-1 block text-xs font-semibold text-foreground-faint">OAuth</span>
                <strong class="block truncate font-medium text-foreground-muted">{{ credentialDisplay(account.credentialState).label }}</strong>
              </div>
              <div class="min-w-0">
                <span class="mb-1 block text-xs font-semibold text-foreground-faint">到期</span>
                <strong class="block truncate font-mono font-medium tabular-nums text-foreground-muted">{{ formatExpiry(account.oauthExpiresAt) }}</strong>
              </div>
              <div class="min-w-0">
                <span class="mb-1 block text-xs font-semibold text-foreground-faint">来源</span>
                <strong class="block truncate font-medium text-foreground-muted">{{ account.origin }}</strong>
              </div>
            </div>
          </article>
        </div>

        <AppEmptyState
          v-else
          compact
          icon="icon-[mdi--account-search-outline]"
          title="没有找到 Grok 账号"
          description="调整搜索条件后重试。"
        />
      </BaseScrollbar>
    </AppSection>
  </div>
</template>
