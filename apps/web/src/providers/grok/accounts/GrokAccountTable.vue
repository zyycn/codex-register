<script setup lang="ts">
import { computed } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { formatChinaTime } from "@/lib/datetime";

import type { GrokAccount } from "../shared/grok.types";
import { apiAccessDisplay, availabilityDisplay, credentialDisplay } from "./account-display";

const props = defineProps<{
  items: readonly GrokAccount[];
  loading: boolean;
  actionAccountId: string;
  selectedIds: readonly string[];
  testingAccountIds: readonly string[];
}>();

const emit = defineEmits<{
  setAvailability: [account: GrokAccount, availability: "available" | "disabled"];
  delete: [account: GrokAccount];
  toggleSelection: [accountId: string];
  togglePageSelection: [selected: boolean];
  testAccess: [accountIds: string[]];
}>();

const pageSelected = computed(() => props.items.length > 0 && props.items.every((account) => props.selectedIds.includes(account.id)));

function formatTime(value: string | null): string {
  return value ? formatChinaTime(value) || "-" : "-";
}

function apiAccessTitle(account: GrokAccount): string {
  return [
    account.apiAccessMessage,
    account.apiAccessTestedAt ? `检测时间：${formatTime(account.apiAccessTestedAt)}` : "",
  ].filter(Boolean).join("\n");
}
</script>

<template>
  <BaseTable
    :loading="props.loading"
    caption="Grok 账号池"
    fill
    sticky-last-column
  >
    <template #head>
      <th class="w-10 py-3">
        <BaseCheckbox
          bare
          aria-label="选择当前页账号"
          :model-value="pageSelected"
          :disabled="props.loading || Boolean(props.actionAccountId) || props.testingAccountIds.length > 0"
          @update:model-value="emit('togglePageSelection', Boolean($event))"
        />
      </th>
      <th class="w-72 min-w-72 py-3">账号</th>
      <th class="py-3">可用性</th>
      <th class="hidden py-3 md:table-cell">凭据状态</th>
      <th class="py-3">接口权限</th>
      <th class="hidden py-3 md:table-cell">凭据组成</th>
      <th class="hidden py-3 md:table-cell">OAuth 到期</th>
      <th class="hidden py-3 md:table-cell">最近使用</th>
      <th class="w-40 min-w-40 max-w-40 py-3">操作</th>
    </template>

    <tr v-for="account in props.items" :key="account.id">
      <td class="w-10 min-w-10 max-w-10 py-3">
        <BaseCheckbox
          bare
          :aria-label="`选择 ${account.email}`"
          :model-value="props.selectedIds.includes(account.id)"
          :disabled="props.loading || Boolean(props.actionAccountId) || props.testingAccountIds.length > 0"
          @update:model-value="emit('toggleSelection', account.id)"
        />
      </td>
      <td class="w-72 min-w-72 py-3">
        <div class="max-w-72 truncate text-[13px] font-semibold text-foreground" :title="account.email">{{ account.email }}</div>
        <div class="mt-0.5 max-w-72 truncate font-mono text-[10.5px] text-foreground-faint" :title="account.id">{{ account.id }}</div>
      </td>
      <td class="py-3">
        <AppStatusBadge :tone="availabilityDisplay(account.availability).tone">
          {{ availabilityDisplay(account.availability).label }}
        </AppStatusBadge>
      </td>
      <td class="hidden py-3 md:table-cell">
        <AppStatusBadge :tone="credentialDisplay(account.credentialState).tone">
          {{ credentialDisplay(account.credentialState).label }}
        </AppStatusBadge>
      </td>
      <td class="py-3" :title="apiAccessTitle(account)">
        <AppStatusBadge :tone="apiAccessDisplay(account.apiAccessStatus).tone">
          {{ apiAccessDisplay(account.apiAccessStatus).label }}
        </AppStatusBadge>
      </td>
      <td class="hidden py-3 md:table-cell">
        <div class="flex flex-wrap gap-1.5">
          <AppStatusBadge :tone="account.passwordPresent ? 'success' : 'neutral'">密码</AppStatusBadge>
          <AppStatusBadge :tone="account.ssoPresent ? 'info' : 'neutral'">SSO</AppStatusBadge>
          <AppStatusBadge :tone="account.oauthPresent ? 'success' : 'neutral'">OAuth</AppStatusBadge>
        </div>
      </td>
      <td class="hidden py-3 font-mono text-xs tabular-nums md:table-cell" :title="account.oauthExpiresAt || ''">{{ formatTime(account.oauthExpiresAt) }}</td>
      <td class="hidden py-3 font-mono text-xs tabular-nums md:table-cell" :title="account.lastUsedAt || ''">{{ formatTime(account.lastUsedAt) }}</td>
      <td class="w-40 min-w-40 max-w-40 py-3">
        <div class="flex items-center justify-start gap-1.5">
          <BaseButton
            v-if="account.availability === 'disabled'"
            size="sm"
            variant="outline"
            icon-only
            :loading="props.actionAccountId === account.id"
            :disabled="Boolean(props.actionAccountId) || props.testingAccountIds.length > 0"
            :aria-label="`启用 ${account.email}`"
            title="启用账号"
            @click="emit('setAvailability', account, 'available')"
          >
            <AppIcon name="icon-[mdi--account-check-outline]" :size="15" aria-hidden="true" />
          </BaseButton>
          <BaseButton
            v-else
            size="sm"
            variant="outline"
            icon-only
            :loading="props.actionAccountId === account.id"
            :disabled="account.availability === 'claimed' || Boolean(props.actionAccountId) || props.testingAccountIds.length > 0"
            :aria-label="`停用 ${account.email}`"
            title="停用账号"
            @click="emit('setAvailability', account, 'disabled')"
          >
            <AppIcon name="icon-[mdi--account-off-outline]" :size="15" aria-hidden="true" />
          </BaseButton>
          <BaseButton
            size="sm"
            variant="ghost"
            icon-only
            :loading="props.testingAccountIds.includes(account.id)"
            :disabled="Boolean(props.actionAccountId) || props.testingAccountIds.length > 0"
            :aria-label="`测试 ${account.email}`"
            title="测试接口权限"
            @click="emit('testAccess', [account.id])"
          >
            <AppIcon name="icon-[mdi--shield-check-outline]" :size="15" aria-hidden="true" />
          </BaseButton>
          <BaseButton
            size="sm"
            variant="ghost"
            icon-only
            :disabled="account.availability === 'claimed' || Boolean(props.actionAccountId) || props.testingAccountIds.length > 0"
            :aria-label="`删除 ${account.email}`"
            title="删除账号"
            class="text-danger"
            @click="emit('delete', account)"
          >
            <AppIcon name="icon-[mdi--trash-can-outline]" :size="15" aria-hidden="true" />
          </BaseButton>
        </div>
      </td>
    </tr>

    <template v-if="!props.loading && props.items.length === 0" #empty>
      <AppEmptyState icon="icon-[mdi--account-search-outline]" title="没有匹配的 Grok 账号" description="调整筛选条件，或导入 accounts_cli.txt。" />
    </template>
  </BaseTable>
</template>
