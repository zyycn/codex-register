<script setup lang="ts">
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { formatChinaTime } from "@/lib/datetime";

import type { OpenAiDeliveryListItem } from "./delivery.types";

const props = defineProps<{
  items: readonly OpenAiDeliveryListItem[];
  loading: boolean;
}>();

const emit = defineEmits<{
  inspect: [OpenAiDeliveryListItem];
}>();

function credentialLabel(item: OpenAiDeliveryListItem): string {
  return item.credentialType === "agent_identity" ? "Agent Identity" : "Codex OAuth";
}

function credentialTone(item: OpenAiDeliveryListItem): "success" | "info" | "neutral" {
  if (!item.credentialPresent) {
    return "neutral";
  }
  return item.credentialType === "agent_identity" ? "info" : "success";
}
</script>

<template>
  <BaseTable :loading="props.loading" caption="OpenAI 交付数据" fill sticky-last-column>
    <template #head>
      <th class="w-72 min-w-72 py-3">账号</th>
      <th class="py-3">凭据方式</th>
      <th class="hidden py-3 md:table-cell">Account ID</th>
      <th class="hidden py-3 lg:table-cell">会话到期</th>
      <th class="hidden py-3 md:table-cell">落库时间</th>
      <th class="w-40 min-w-40 max-w-40 py-3">详情</th>
    </template>

    <tr v-for="item in props.items" :key="item.runId">
      <td class="w-72 min-w-72 py-3">
        <div class="max-w-80 truncate text-[13px] font-semibold text-foreground" :title="item.email">{{ item.email }}</div>
        <div class="mt-0.5 max-w-80 truncate font-mono text-[10.5px] text-foreground-faint" :title="item.runId">{{ item.runId }}</div>
      </td>
      <td class="py-3">
        <AppStatusBadge :tone="credentialTone(item)">{{ credentialLabel(item) }}</AppStatusBadge>
      </td>
      <td class="hidden py-3 md:table-cell">
        <span class="block max-w-64 truncate font-mono text-xs text-foreground-muted" :title="item.accountId">{{ item.accountId || "-" }}</span>
      </td>
      <td class="hidden py-3 font-mono text-xs text-foreground-muted lg:table-cell">
        {{ item.sessionExpiresAt ? formatChinaTime(item.sessionExpiresAt) : "-" }}
      </td>
      <td class="hidden py-3 font-mono text-xs text-foreground-muted md:table-cell">{{ formatChinaTime(item.createdAt) }}</td>
      <td class="w-40 min-w-40 max-w-40 py-3">
        <BaseButton variant="outline" size="sm" @click="emit('inspect', item)">查看</BaseButton>
      </td>
    </tr>

    <template v-if="!props.loading && props.items.length === 0" #empty>
      <AppEmptyState
        icon="icon-[mdi--database-search-outline]"
        title="没有交付数据"
        description="OpenAI 任务完成并落库后会显示在这里。"
      />
    </template>
  </BaseTable>
</template>
