<template>
  <div class="flex h-full flex-col overflow-hidden text-(--ui-text)">
    <div class="mb-4 w-full">
      <AppPageHeader
        eyebrow="控制台"
        title="帐号管理"
        description="查看账号状态、Sub2API 同步结果和最近更新时间"
      >
        <div class="w-64 flex-none">
          <BaseInput
            v-model="searchDraft"
            placeholder="搜索邮箱"
            size="sm"
            @keyup.enter="applySearch"
          />
        </div>
        <BaseButton variant="primary" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="loading" @click="applySearch">
          搜索
        </BaseButton>
        <BaseButton variant="ghost" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="loading || !searchDraft" @click="resetSearch">
          重置
        </BaseButton>
      </AppPageHeader>
    </div>
    <BaseTable class="flex-1 min-h-0" maxHeightClass="flex-1">
      <template #head>
        <th class="py-3">邮箱</th>
        <th class="py-3">状态</th>
        <th class="py-3">Sub2API</th>
        <th class="py-3">更新时间</th>
        <th class="py-3">操作</th>
      </template>
      <tr v-for="account in accounts" :key="account.id">
        <td class="py-3">{{ account.email }}</td>
        <td class="py-3">
          <span :class="statusPillClass(account.status)">
            {{ accountStatusText(account.status) }}
          </span>
        </td>
        <td class="py-3">
          <span :class="statusPillClass(account.sub2apiStatus || 'pending')">
            {{ sub2apiStatusText(account.sub2apiStatus || "pending") }}
          </span>
          <div v-if="account.sub2apiStatus !== 'success' && account.sub2apiMessage" class="mt-1 text-xs text-(--ui-text-muted)">
            {{ account.sub2apiMessage }}
          </div>
        </td>
        <td class="py-3">{{ formatAccountTime(account.updatedAt) }}</td>
        <td class="py-3">
          <div class="flex flex-wrap gap-2">
            <BaseButton variant="ghost" size="sm" @click="openAccountDialog(account)">
              账号信息
            </BaseButton>
            <BaseButton
              v-if="canUpload(account)"
              variant="ghost"
              size="sm"
              @click="upload(account.id)"
              :disabled="uploadingId === account.id"
            >
              {{ uploadingId === account.id ? "上传中..." : "上传 Sub2API" }}
            </BaseButton>
          </div>
        </td>
      </tr>
    </BaseTable>

    <BasePagination
      class="mt-4"
      v-model:page="page"
      v-model:pageSize="pageSize"
      :total="total"
      :disabled="loading"
      :page-size-options="pageSizeOptions"
      @change="handlePaginationChange"
    />

    <BaseDialog
      :open="accountDialogOpen"
      :title="selectedAccount?.email || '账号信息'"
      :description="selectedAccount ? `${accountStatusText(selectedAccount.status)} · ${formatAccountTime(selectedAccount.updatedAt)}` : ''"
      max-width-class="max-w-4xl"
      @close="closeAccountDialog"
    >
      <div v-if="selectedAccount" class="grid gap-3">
        <div class="rounded-(--ui-radius-md) bg-(--ui-control) p-3">
          <div class="text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">邮箱</div>
          <div class="mt-2 break-all font-mono text-sm text-(--ui-text)">{{ selectedAccount.email }}</div>
        </div>
        <div class="rounded-(--ui-radius-md) bg-(--ui-control) p-3">
          <div class="text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">密码</div>
          <div class="mt-2 break-all font-mono text-sm text-(--ui-text)">{{ selectedAccount.password || '-' }}</div>
        </div>
        <div class="rounded-(--ui-radius-md) bg-(--ui-control) p-3">
          <div class="flex items-center justify-between gap-3">
            <div class="text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">RT</div>
            <BaseButton
              variant="outline"
              size="sm"
              class="shrink-0 whitespace-nowrap"
              :disabled="!selectedAccount.refreshToken"
              @click="toggleRefreshToken(selectedAccount.id)"
            >
              {{ isRefreshTokenVisible(selectedAccount.id) ? "隐藏" : "显示" }}
            </BaseButton>
          </div>
          <div class="mt-2 break-all font-mono text-sm text-(--ui-text)">{{ formatRefreshToken(selectedAccount) }}</div>
        </div>
      </div>
    </BaseDialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { listAccounts, uploadAccountSub2Api } from "@/api/accounts";
import type { AccountRecord } from "@/api/accounts/type";
import { usePaginatedList } from "@/composables/use-paginated-list";
import { formatChinaTime } from "@/lib/datetime";

const uploadingId = ref<string | null>(null);
const revealedAccountIds = ref<string[]>([]);
const accountDialogOpen = ref(false);
const selectedAccount = ref<AccountRecord | null>(null);
const pageSizeOptions = [
  { label: "20 / 页", value: "20" },
  { label: "50 / 页", value: "50" },
  { label: "100 / 页", value: "100" },
];
const {
  items: accounts,
  loading,
  searchDraft,
  page,
  pageSize,
  total,
  load,
  handlePaginationChange,
  applySearch,
  resetSearch,
} = usePaginatedList<AccountRecord>(listAccounts);

const upload = async (id: string) => {
  uploadingId.value = id;
  try {
    await uploadAccountSub2Api(id);
    await load();
  } finally {
    uploadingId.value = null;
  }
};

const toggleRefreshToken = (accountId: string) => {
  if (revealedAccountIds.value.includes(accountId)) {
    revealedAccountIds.value = revealedAccountIds.value.filter(id => id !== accountId);
    return;
  }
  revealedAccountIds.value = [...revealedAccountIds.value, accountId];
};

const isRefreshTokenVisible = (accountId: string) => revealedAccountIds.value.includes(accountId);

const formatRefreshToken = (account: AccountRecord) => {
  const token = String(account.refreshToken || "").trim();
  if (!token) {
    return "-";
  }
  return isRefreshTokenVisible(account.id) ? token : "*******";
};

const openAccountDialog = (account: AccountRecord) => {
  selectedAccount.value = account;
  accountDialogOpen.value = true;
};

const closeAccountDialog = () => {
  accountDialogOpen.value = false;
  selectedAccount.value = null;
};

const statusPillClass = (status?: string) => {
  if (status === "completed") {
    return "inline-flex items-center rounded-full bg-[color:color-mix(in srgb, var(--ui-success) 12%, transparent)] px-2.5 py-1 text-xs text-(--ui-success) shadow-(--ui-shadow-soft)";
  }
  if (status === "disabled") {
    return "inline-flex items-center rounded-full bg-[color:color-mix(in srgb, var(--ui-text-faint) 18%, transparent)] px-2.5 py-1 text-xs text-(--ui-text-muted) shadow-(--ui-shadow-soft)";
  }
  if (status === "failed") {
    return "inline-flex items-center rounded-full bg-[color:color-mix(in srgb, var(--ui-danger) 12%, transparent)] px-2.5 py-1 text-xs text-(--ui-danger) shadow-(--ui-shadow-soft)";
  }
  return "inline-flex items-center rounded-full bg-[color:color-mix(in srgb, var(--ui-warning) 12%, transparent)] px-2.5 py-1 text-xs text-(--ui-warning) shadow-(--ui-shadow-soft)";
};

const accountStatusText = (status?: string) => {
  if (status === "completed") {
    return "已完成";
  }
  if (status === "disabled") {
    return "停用";
  }
  if (status === "failed") {
    return "失败";
  }
  return "待处理";
};

const sub2apiStatusText = (status?: string) => {
  if (status === "success") {
    return "已上传";
  }
  if (status === "failed") {
    return "失败";
  }
  return "待上传";
};

const formatAccountTime = (value?: string) => value ? formatChinaTime(value) || "-" : "-";

const canUpload = (account: AccountRecord) =>
  account?.status === "completed"
  && account?.sub2apiStatus !== "success";

onMounted(load);
</script>
