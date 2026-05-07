<template>
  <div class="flex w-full flex-col text-(--ui-text) xl:h-full xl:overflow-hidden">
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
    <BaseTable class="xl:min-h-0 xl:flex-1" maxHeightClass="xl:flex-1" :loading="loading">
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
          <span :class="accountStatusPillClass()">
            {{ accountStatusText() }}
          </span>
        </td>
        <td class="py-3">
          <span :class="sub2apiStatusPillClass(account.sub2apiStatus || 'pending')">
            {{ sub2apiStatusText(account.sub2apiStatus || "pending") }}
          </span>
          <div v-if="!isSuccessfulSub2ApiStatus(account.sub2apiStatus) && account.sub2apiMessage" class="mt-1 text-xs text-(--ui-text-muted)">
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
              :disabled="Boolean(uploadingId)"
            >
              上传 Sub2API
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
      :description="selectedAccount ? `${accountStatusText()} · ${formatAccountTime(selectedAccount.updatedAt)}` : ''"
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
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">手机号</div>
            <span
              v-if="formatPhoneRegion(selectedAccount.phoneNumber)"
              class="rounded-full bg-[color-mix(in_srgb,var(--ui-accent)_12%,transparent)] px-2 py-0.5 text-xs text-(--ui-accent)"
            >
              {{ formatPhoneRegion(selectedAccount.phoneNumber) }}
            </span>
          </div>
          <div class="mt-2 break-all font-mono text-sm text-(--ui-text)">{{ formatPhoneNumber(selectedAccount.phoneNumber) }}</div>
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
  if (uploadingId.value) {
    return;
  }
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

const accountStatusPillClass = () =>
  "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-success)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-success) shadow-(--ui-shadow-soft)";

const accountStatusText = () => "已完成";

const sub2apiStatusPillClass = (status?: string) => {
  if (isSuccessfulSub2ApiStatus(status)) {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-success)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-success) shadow-(--ui-shadow-soft)";
  }
  if (status === "failed") {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-danger) shadow-(--ui-shadow-soft)";
  }
  return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-warning)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-warning) shadow-(--ui-shadow-soft)";
};

const sub2apiStatusText = (status?: string) => {
  if (status === "success" || status === "uploaded") {
    return "已上传";
  }
  if (status === "updated") {
    return "已更新";
  }
  if (status === "failed") {
    return "失败";
  }
  return "待上传";
};

const formatAccountTime = (value?: string) => value ? formatChinaTime(value) || "-" : "-";

const phoneRegions = [
  { code: "81", label: "日本" },
  { code: "86", label: "中国大陆" },
  { code: "852", label: "中国香港" },
  { code: "853", label: "中国澳门" },
  { code: "886", label: "中国台湾" },
  { code: "1", label: "美国/加拿大" },
  { code: "44", label: "英国" },
  { code: "49", label: "德国" },
  { code: "33", label: "法国" },
  { code: "39", label: "意大利" },
  { code: "34", label: "西班牙" },
  { code: "7", label: "俄罗斯/哈萨克斯坦" },
  { code: "82", label: "韩国" },
  { code: "65", label: "新加坡" },
  { code: "60", label: "马来西亚" },
  { code: "66", label: "泰国" },
  { code: "84", label: "越南" },
  { code: "62", label: "印度尼西亚" },
  { code: "63", label: "菲律宾" },
  { code: "91", label: "印度" },
  { code: "52", label: "墨西哥" },
  { code: "55", label: "巴西" },
].sort((left, right) => right.code.length - left.code.length);

const getPhoneRegion = (value?: string | null) => {
  const digits = String(value || "").replace(/[^\d]/g, "");
  if (!digits) {
    return null;
  }
  return phoneRegions.find(region => digits.startsWith(region.code)) ?? null;
};

const formatPhoneNumber = (value?: string | null) => {
  const digits = String(value || "").replace(/[^\d]/g, "");
  if (!digits) {
    return "-";
  }
  const region = getPhoneRegion(digits);
  if (!region) {
    return `+${digits}`;
  }
  const nationalNumber = digits.slice(region.code.length);
  return nationalNumber ? `+${region.code} ${nationalNumber}` : `+${region.code}`;
};

const formatPhoneRegion = (value?: string | null) => {
  const region = getPhoneRegion(value);
  return region ? `${region.label} (+${region.code})` : "";
};

const canUpload = (account: AccountRecord) =>
  !isSuccessfulSub2ApiStatus(account.sub2apiStatus);

const isSuccessfulSub2ApiStatus = (status?: string | null) =>
  status === "success" || status === "uploaded" || status === "updated";

onMounted(load);
</script>
