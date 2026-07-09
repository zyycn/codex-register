<template>
  <div class="flex w-full flex-col text-(--ui-text) xl:h-full xl:overflow-hidden">
    <div class="mb-4 w-full">
      <AppPageHeader
        eyebrow="控制台"
        title="帐号管理"
        description="查看账号状态、同步结果和最近更新时间"
      >
        <div class="inline-flex h-9 items-center gap-2 rounded-(--ui-radius-sm) bg-(--ui-control) px-3 text-xs text-(--ui-text-muted)">
          <AppIcon name="icon-[mdi--checkbox-marked-outline]" :size="14" />
          <span class="whitespace-nowrap">已选 {{ selectedCount }} 个</span>
        </div>
        <BaseButton
          variant="outline"
          size="md"
          class="w-auto flex-none whitespace-nowrap"
          :disabled="selectedCount === 0 || exportLoading"
          @click="clearSelectedAccounts"
        >
          清空
        </BaseButton>
        <BaseButton
          variant="primary"
          size="md"
          class="w-auto flex-none whitespace-nowrap"
          :disabled="selectedCount === 0"
          :loading="exportLoading"
          @click="downloadSelectedAccounts"
        >
          <AppIcon name="icon-[mdi--download]" :size="14" />
          下载选中
        </BaseButton>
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
      <div v-if="exportError" class="mt-3 rounded-(--ui-radius-sm) border border-[color-mix(in_srgb,var(--ui-danger)_28%,transparent)] bg-[color-mix(in_srgb,var(--ui-danger)_10%,transparent)] px-3 py-2 text-sm text-(--ui-danger)">
        {{ exportError }}
      </div>
    </div>
    <BaseTable class="xl:min-h-0 xl:flex-1" maxHeightClass="xl:flex-1" :loading="loading">
      <template #head>
        <th class="w-12 py-3">
          <BaseCheckbox v-model="currentPageSelected" bare :disabled="loading || accounts.length === 0" />
        </th>
        <th class="py-3">邮箱</th>
        <th class="py-3">来源</th>
        <th class="py-3">凭据</th>
        <th class="py-3">同步</th>
        <th class="py-3">更新时间</th>
        <th class="py-3">操作</th>
      </template>
      <tr
        v-for="account in accounts"
        :key="account.id"
        :class="isAccountSelected(account.id) ? 'bg-[color-mix(in_srgb,var(--ui-accent)_8%,transparent)]' : ''"
      >
        <td class="py-3">
          <BaseCheckbox
            bare
            :model-value="isAccountSelected(account.id)"
            @update:model-value="checked => setAccountSelected(account.id, checked)"
          />
        </td>
        <td class="py-3">{{ account.email }}</td>
        <td class="py-3">
          <span :class="sourcePillClass(account.source)">
            {{ sourceText(account.source) }}
          </span>
        </td>
        <td class="py-3">
          <span :class="credentialPillClass(account)">
            {{ credentialText(account) }}
          </span>
        </td>
        <td class="py-3">
          <span :class="sub2apiStatusPillClass(account)">
            {{ sub2apiStatusText(account) }}
          </span>
          <div v-if="isSub2ApiCapableAccount(account) && !isSuccessfulSub2ApiStatus(account.sub2apiStatus) && account.sub2apiMessage" class="mt-1 text-xs text-(--ui-text-muted)">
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
              v-if="canImportCpr(account)"
              variant="ghost"
              size="sm"
              :loading="isAccountActionLoading(account.id, 'cpr')"
              :disabled="isAnyAccountActionLoading"
              @click="importCpr(account.id)"
            >
              导入 CPR
            </BaseButton>
            <BaseButton
              v-if="canUploadSub2Api(account)"
              variant="ghost"
              size="sm"
              :loading="isAccountActionLoading(account.id, 'sub2api')"
              :disabled="isAnyAccountActionLoading"
              @click="uploadSub2Api(account.id)"
            >
              同步 Sub2API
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
      :description="selectedAccount ? `${sourceText(selectedAccount.source)} · ${credentialText(selectedAccount)} · ${formatAccountTime(selectedAccount.updatedAt)}` : ''"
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
            <div class="text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">{{ credentialDialogLabel(selectedAccount) }}</div>
            <BaseButton
              variant="outline"
              size="sm"
              class="shrink-0 whitespace-nowrap"
              :disabled="!canRevealCredential(selectedAccount)"
              @click="toggleRefreshToken(selectedAccount.id)"
            >
              {{ isRefreshTokenVisible(selectedAccount.id) ? "隐藏" : "显示" }}
            </BaseButton>
          </div>
          <div class="mt-2 break-all font-mono text-sm text-(--ui-text)">{{ formatCredentialValue(selectedAccount) }}</div>
        </div>
      </div>
    </BaseDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import AppIcon from "@/components/AppIcon.vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { exportSub2ApiAccounts, importAccountCpr, listAccounts, uploadAccountSub2Api } from "@/api/accounts";
import type { AccountExportPayload, AccountRecord } from "@/api/accounts/type";
import { getIntegrationSettings } from "@/api/settings";
import type { IntegrationSettings } from "@/api/settings/type";
import { usePaginatedList } from "@/composables/use-paginated-list";
import { formatChinaTime } from "@/lib/datetime";

type AccountActionTarget = "cpr" | "sub2api";

const runningAccountAction = ref<{ accountId: string; target: AccountActionTarget } | null>(null);
const exportLoading = ref(false);
const exportError = ref("");
const integrationSettings = ref<IntegrationSettings | null>(null);
const selectedAccountIds = ref<string[]>([]);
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

const selectedCount = computed(() => selectedAccountIds.value.length);
const cprImportConfigured = computed(() =>
  Boolean(
    integrationSettings.value?.cprImportEnabled
    && integrationSettings.value.cprImportApiUrl.trim()
    && integrationSettings.value.cprImportAdminKey.trim(),
  ),
);
const sub2ApiConfigured = computed(() =>
  Boolean(
    integrationSettings.value?.sub2apiEnabled
    && integrationSettings.value.sub2apiApiUrl.trim()
    && integrationSettings.value.sub2apiApiKey.trim(),
  ),
);
const isAnyAccountActionLoading = computed(() => Boolean(runningAccountAction.value));
const currentPageAccountIds = computed(() => accounts.value.map(account => account.id));
const currentPageSelected = computed({
  get: () =>
    currentPageAccountIds.value.length > 0
    && currentPageAccountIds.value.every(id => selectedAccountIds.value.includes(id)),
  set: (selected: boolean) => {
    if (selected) {
      selectedAccountIds.value = [
        ...selectedAccountIds.value,
        ...currentPageAccountIds.value.filter(id => !selectedAccountIds.value.includes(id)),
      ];
      return;
    }
    const currentPageIds = new Set(currentPageAccountIds.value);
    selectedAccountIds.value = selectedAccountIds.value.filter(id => !currentPageIds.has(id));
  },
});

const loadAccountSettings = async () => {
  integrationSettings.value = await getIntegrationSettings();
};

const runAccountAction = async (
  id: string,
  target: AccountActionTarget,
  action: (id: string) => Promise<void>,
) => {
  if (runningAccountAction.value) {
    return;
  }
  runningAccountAction.value = { accountId: id, target };
  try {
    await action(id);
    await load();
  }
  finally {
    runningAccountAction.value = null;
  }
};

const uploadSub2Api = async (id: string) => runAccountAction(id, "sub2api", uploadAccountSub2Api);

const importCpr = async (id: string) => runAccountAction(id, "cpr", importAccountCpr);

const isAccountActionLoading = (accountId: string, target: AccountActionTarget) =>
  runningAccountAction.value?.accountId === accountId && runningAccountAction.value.target === target;

const isAccountSelected = (accountId: string) => selectedAccountIds.value.includes(accountId);

const setAccountSelected = (accountId: string, selected: boolean) => {
  exportError.value = "";
  if (selected) {
    if (!selectedAccountIds.value.includes(accountId)) {
      selectedAccountIds.value = [...selectedAccountIds.value, accountId];
    }
    return;
  }
  selectedAccountIds.value = selectedAccountIds.value.filter(id => id !== accountId);
};

const clearSelectedAccounts = () => {
  selectedAccountIds.value = [];
  exportError.value = "";
};

const downloadSelectedAccounts = async () => {
  if (exportLoading.value || selectedAccountIds.value.length === 0) {
    return;
  }
  exportLoading.value = true;
  exportError.value = "";
  try {
    const payload = await exportSub2ApiAccounts(selectedAccountIds.value);
    if (payload.accounts.length === 0) {
      exportError.value = "选中的账号没有可导出的 token";
      return;
    }
    downloadJson(payload, `sub2api-accounts-${formatDownloadTimestamp()}.json`);
  }
  catch (error) {
    exportError.value = error instanceof Error ? error.message : "导出失败";
  }
  finally {
    exportLoading.value = false;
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

const formatCredentialValue = (account: AccountRecord) => {
  const token = String(resolveCredentialValue(account) || "").trim();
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

const sourcePillClass = (source?: string) => {
  if (source === "grok") {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-info)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-info) shadow-(--ui-shadow-soft)";
  }
  if (source === "openai-chatgpt") {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-accent)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-accent) shadow-(--ui-shadow-soft)";
  }
  return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-success)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-success) shadow-(--ui-shadow-soft)";
};

const sourceText = (source?: string) => {
  if (source === "grok") {
    return "Grok";
  }
  if (source === "openai-chatgpt") {
    return "OpenAI Session";
  }
  return "OpenAI";
};

const credentialPillClass = (account: AccountRecord) => {
  if (!account.credentialPresent) {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-danger) shadow-(--ui-shadow-soft)";
  }
  return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-success)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-success) shadow-(--ui-shadow-soft)";
};

const credentialText = (account: AccountRecord) => {
  if (account.credentialType === "grok_sso_cookie") {
    return account.credentialPresent ? "SSO Cookie" : "无 SSO";
  }
  if (account.credentialType === "session_access_token") {
    return account.credentialPresent ? "Session AT" : "无 AT";
  }
  return account.credentialPresent ? "Refresh Token" : "无 RT";
};

const sub2apiStatusPillClass = (account: AccountRecord) => {
  if (!isSub2ApiCapableAccount(account)) {
    return "inline-flex items-center rounded-full bg-(--ui-control) px-2.5 py-1 text-xs text-(--ui-text-muted) shadow-(--ui-shadow-soft)";
  }
  if (isSuccessfulSub2ApiStatus(account.sub2apiStatus)) {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-success)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-success) shadow-(--ui-shadow-soft)";
  }
  if (account.sub2apiStatus === "failed") {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-danger) shadow-(--ui-shadow-soft)";
  }
  return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-warning)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-warning) shadow-(--ui-shadow-soft)";
};

const sub2apiStatusText = (account: AccountRecord) => {
  if (!isSub2ApiCapableAccount(account)) {
    return "不适用";
  }
  const status = account.sub2apiStatus || "pending";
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

const canImportCpr = (account: AccountRecord) =>
  cprImportConfigured.value && isSub2ApiCapableAccount(account);

const canUploadSub2Api = (account: AccountRecord) =>
  sub2ApiConfigured.value && isSub2ApiCapableAccount(account);

const isOpenAiCodexAccount = (account: AccountRecord) =>
  account.source === "openai-codex" && account.credentialType === "oauth_refresh_token";

const isOpenAiSessionAccount = (account: AccountRecord) =>
  account.source === "openai-chatgpt" && account.credentialType === "session_access_token";

const isSub2ApiCapableAccount = (account: AccountRecord) =>
  isOpenAiCodexAccount(account) || isOpenAiSessionAccount(account);

const canRevealCredential = (account: AccountRecord) =>
  isSub2ApiCapableAccount(account) && Boolean(resolveCredentialValue(account));

const credentialDialogLabel = (account: AccountRecord) =>
  account.credentialType === "grok_sso_cookie"
    ? "SSO COOKIE"
    : account.credentialType === "session_access_token"
      ? "AT"
      : "RT";

const resolveCredentialValue = (account: AccountRecord) =>
  isOpenAiSessionAccount(account)
    ? account.accessToken
    : account.refreshToken;

const isSuccessfulSub2ApiStatus = (status?: string | null) =>
  status === "success" || status === "uploaded" || status === "updated";

const downloadJson = (payload: AccountExportPayload, filename: string) => {
  const blob = new Blob([JSON.stringify(payload, null, 2), "\n"], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

const formatDownloadTimestamp = () => new Date().toISOString().replace(/[:.]/g, "-");

onMounted(async () => {
  await Promise.all([
    load(),
    loadAccountSettings(),
  ]);
});
</script>
