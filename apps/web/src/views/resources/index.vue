<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";

import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { formatChinaTime, isFutureTime } from "@/lib/datetime";
import {
  createSub2ApiRecoveryJob,
  createMailboxEntry,
  createOAuthMailboxEntry,
  deleteMailboxEntry,
  deleteOAuthMailboxEntry,
  disableSub2ApiErrorMailboxEntry,
  enableSub2ApiErrorMailboxEntry,
  importMailboxEntries,
  importOAuthMailboxEntries,
  listMailboxEntries,
  listOAuthMailboxEntries,
  listSub2ApiErrorMailboxEntries,
  updateMailboxEntryStatus,
  updateOAuthMailboxEntryStatus,
} from "@/api/resources";
import type { MailboxEntryRecord, Sub2ApiErrorMailboxRecord } from "@/api/resources/type";
import { usePaginatedList } from "@/composables/use-paginated-list";
import MailboxImportDialog from "./components/MailboxImportDialog.vue";
import TemporaryMailboxDialog from "./components/TemporaryMailboxDialog.vue";

const mailboxDraft = ref("");
const creatingMailbox = ref(false);
const importDialogOpen = ref(false);
const temporaryMailboxDialogOpen = ref(false);
const mailboxActionId = ref<string | null>(null);
const mailboxActionType = ref<"toggle" | "delete" | null>(null);
const activePool = ref<"mailbox" | "oauth" | "sub2api-error">("mailbox");
const recoveringAccountId = ref<number | null>(null);
const sub2ApiErrorActionId = ref<number | null>(null);
const pageSizeOptions = [
  { label: "20 / 页", value: "20" },
  { label: "50 / 页", value: "50" },
  { label: "100 / 页", value: "100" },
];
const {
  items: mailboxes,
  loading,
  searchDraft,
  page,
  pageSize,
  total,
  load,
  handlePaginationChange,
  applySearch,
  resetSearch,
} = usePaginatedList<MailboxEntryRecord>(listMailboxEntries);
const {
  items: oauthMailboxes,
  loading: oauthLoading,
  searchDraft: oauthSearchDraft,
  page: oauthPage,
  pageSize: oauthPageSize,
  total: oauthTotal,
  load: loadOAuthMailboxes,
  handlePaginationChange: handleOAuthPaginationChange,
  applySearch: applyOAuthSearch,
  resetSearch: resetOAuthSearch,
} = usePaginatedList<MailboxEntryRecord>(listOAuthMailboxEntries);
const {
  items: sub2ApiErrorMailboxes,
  loading: sub2ApiErrorLoading,
  page: sub2ApiErrorPage,
  pageSize: sub2ApiErrorPageSize,
  total: sub2ApiErrorTotal,
  load: loadSub2ApiErrorMailboxes,
  handlePaginationChange: handleSub2ApiErrorPaginationChange,
} = usePaginatedList<Sub2ApiErrorMailboxRecord>(listSub2ApiErrorMailboxEntries);

const activeItems = computed(() => activePool.value === "oauth" ? oauthMailboxes.value : mailboxes.value);
const activeLoading = computed(() => {
  if (activePool.value === "sub2api-error") {
    return sub2ApiErrorLoading.value;
  }
  return activePool.value === "oauth" ? oauthLoading.value : loading.value;
});
const activeSearchDraft = computed({
  get: () => activePool.value === "oauth" ? oauthSearchDraft.value : searchDraft.value,
  set: (value: string) => {
    if (activePool.value === "sub2api-error") {
      return;
    }
    if (activePool.value === "oauth") {
      oauthSearchDraft.value = value;
    } else {
      searchDraft.value = value;
    }
  },
});
const activePage = computed(() => activePool.value === "sub2api-error" ? sub2ApiErrorPage.value : activePool.value === "oauth" ? oauthPage.value : page.value);
const activePageSize = computed(() => activePool.value === "sub2api-error" ? sub2ApiErrorPageSize.value : activePool.value === "oauth" ? oauthPageSize.value : pageSize.value);
const activeTotal = computed(() => activePool.value === "sub2api-error" ? sub2ApiErrorTotal.value : activePool.value === "oauth" ? oauthTotal.value : total.value);
const pageTitle = computed(() => {
  if (activePool.value === "sub2api-error") {
    return "异常邮箱池";
  }
  return activePool.value === "oauth" ? "OAuth 邮箱池" : "邮箱池";
});
const pageDescription = computed(() => {
  if (activePool.value === "sub2api-error") {
    return "从 Sub2API 拉取错误状态账号，使用自建邮箱恢复 OAuth token。";
  }
  return activePool.value === "oauth"
    ? "维护已注册账号邮箱，运行时直接进入 OAuth 鉴权流程。"
    : "统一维护可用邮箱资源，支持分页查看和批量智能导入。";
});
const activeImporter = computed(() => activePool.value === "oauth" ? importOAuthMailboxEntries : importMailboxEntries);
const isSub2ApiErrorPool = computed(() => activePool.value === "sub2api-error");

const createMailbox = async () => {
  const email = String(mailboxDraft.value || "").trim();
  if (!email || creatingMailbox.value) {
    return;
  }
  creatingMailbox.value = true;
  try {
    if (activePool.value === "oauth") {
      await createOAuthMailboxEntry(email);
      await loadOAuthMailboxes(1);
    } else {
      await createMailboxEntry(email);
      await load(1);
    }
    mailboxDraft.value = "";
  } finally {
    creatingMailbox.value = false;
  }
};

const toggleMailbox = async (item: MailboxEntryRecord) => {
  if (mailboxActionId.value) {
    return;
  }
  mailboxActionId.value = item.id;
  mailboxActionType.value = "toggle";
  try {
    if (activePool.value === "oauth") {
      await updateOAuthMailboxEntryStatus(item.id, item.status === "active" ? "disabled" : "active");
      await loadOAuthMailboxes(oauthPage.value);
    } else {
      await updateMailboxEntryStatus(item.id, item.status === "active" ? "disabled" : "active");
      await load(page.value);
    }
  }
  finally {
    mailboxActionId.value = null;
    mailboxActionType.value = null;
  }
};

const removeMailbox = async (item: MailboxEntryRecord) => {
  if (mailboxActionId.value) {
    return;
  }
  mailboxActionId.value = item.id;
  mailboxActionType.value = "delete";
  try {
    if (activePool.value === "oauth") {
      await deleteOAuthMailboxEntry(item.id);
      await loadOAuthMailboxes(oauthPage.value);
    } else {
      await deleteMailboxEntry(item.id);
      await load(page.value);
    }
  }
  finally {
    mailboxActionId.value = null;
    mailboxActionType.value = null;
  }
};

const handleImported = async () => {
  if (activePool.value === "oauth") {
    await loadOAuthMailboxes(1);
    return;
  }
  await load(1);
};

const applyActiveSearch = () => {
  if (activePool.value === "sub2api-error") {
    loadSub2ApiErrorMailboxes(1);
    return;
  }
  if (activePool.value === "oauth") {
    applyOAuthSearch();
    return;
  }
  applySearch();
};

const resetActiveSearch = () => {
  if (activePool.value === "sub2api-error") {
    loadSub2ApiErrorMailboxes(1);
    return;
  }
  if (activePool.value === "oauth") {
    resetOAuthSearch();
    return;
  }
  resetSearch();
};

const handleActivePaginationChange = (event: { page: number; pageSize: string }) => {
  if (activePool.value === "sub2api-error") {
    handleSub2ApiErrorPaginationChange(event);
    return;
  }
  if (activePool.value === "oauth") {
    handleOAuthPaginationChange(event);
    return;
  }
  handlePaginationChange(event);
};

const createRecoveryJob = async (item: Sub2ApiErrorMailboxRecord) => {
  if (recoveringAccountId.value || sub2ApiErrorActionId.value || item.disabled) {
    return;
  }
  recoveringAccountId.value = item.id;
  try {
    await createSub2ApiRecoveryJob(item.id);
    await loadSub2ApiErrorMailboxes(sub2ApiErrorPage.value);
  }
  finally {
    recoveringAccountId.value = null;
  }
};

const toggleSub2ApiErrorMailboxDisabled = async (item: Sub2ApiErrorMailboxRecord) => {
  if (recoveringAccountId.value || sub2ApiErrorActionId.value) {
    return;
  }
  sub2ApiErrorActionId.value = item.id;
  try {
    if (item.disabled) {
      await enableSub2ApiErrorMailboxEntry(item.id);
    } else {
      await disableSub2ApiErrorMailboxEntry(item);
    }
    await loadSub2ApiErrorMailboxes(sub2ApiErrorPage.value);
  }
  finally {
    sub2ApiErrorActionId.value = null;
  }
};

const isCoolingDown = (item: MailboxEntryRecord) => {
  return isFutureTime(item.cooldownUntil);
};

const mailboxStatusLabel = (item: MailboxEntryRecord) => {
  if (isCoolingDown(item)) {
    return "冷却中";
  }
  if (item.status === "active") {
    return "启用";
  }
  if (item.status === "used") {
    return "已成功使用";
  }
  return "停用";
};

const statusPillClass = (item: MailboxEntryRecord) => {
  if (isCoolingDown(item)) {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-info)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-info) shadow-(--ui-shadow-soft)";
  }
  if (item.status === "active") {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-success)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-success) shadow-(--ui-shadow-soft)";
  }
  if (item.status === "used") {
    return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-warning)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-warning) shadow-(--ui-shadow-soft)";
  }
  return "inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-danger) shadow-(--ui-shadow-soft)";
};

const sub2ApiErrorStatusPillClass = (item: Sub2ApiErrorMailboxRecord) => {
  if (item.disabled) {
    return "inline-flex w-fit items-center whitespace-nowrap rounded-full bg-[color-mix(in_srgb,var(--ui-warning)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-warning) shadow-(--ui-shadow-soft)";
  }
  return "inline-flex w-fit items-center whitespace-nowrap rounded-full bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-danger) shadow-(--ui-shadow-soft)";
};

onMounted(() => {
  load();
  loadOAuthMailboxes();
});

watch(activePool, value => {
  if (value === "sub2api-error") {
    loadSub2ApiErrorMailboxes(sub2ApiErrorPage.value);
  }
});
</script>

<template>
  <div class="flex w-full flex-col gap-4 text-(--ui-text) xl:h-full">
    <AppPageHeader
      eyebrow="资源库存"
      :title="pageTitle"
      :description="pageDescription"
    >
      <div v-if="!isSub2ApiErrorPool" class="flex w-full flex-col gap-2 md:w-auto md:flex-row md:flex-wrap md:items-center">
        <div class="w-full md:w-72 md:flex-none">
          <BaseInput
            v-model="mailboxDraft"
            placeholder="pool@example.com"
            size="sm"
            @keyup.enter="createMailbox"
          />
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <BaseButton variant="primary" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="creatingMailbox" @click="createMailbox">
            添加邮箱
          </BaseButton>
          <BaseButton v-if="activePool === 'mailbox'" variant="outline" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="activeLoading" @click="temporaryMailboxDialogOpen = true">
            临时邮箱
          </BaseButton>
          <BaseButton variant="ghost" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="activeLoading" @click="importDialogOpen = true">
            智能识别
          </BaseButton>
        </div>
      </div>
    </AppPageHeader>

    <div class="flex flex-col gap-4 xl:min-h-0 xl:flex-1">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex rounded-(--ui-radius-md) bg-(--ui-control) p-1">
          <button
            type="button"
            class="cursor-pointer rounded-(--ui-radius-sm) px-3 py-1.5 text-sm transition"
            :class="activePool === 'mailbox' ? 'bg-(--ui-control-hover) text-(--ui-text)' : 'text-(--ui-text-muted)'"
            @click="activePool = 'mailbox'"
          >
            邮箱池
          </button>
          <button
            type="button"
            class="cursor-pointer rounded-(--ui-radius-sm) px-3 py-1.5 text-sm transition"
            :class="activePool === 'oauth' ? 'bg-(--ui-control-hover) text-(--ui-text)' : 'text-(--ui-text-muted)'"
            @click="activePool = 'oauth'"
          >
            OAuth 邮箱池
          </button>
          <button
            type="button"
            class="cursor-pointer rounded-(--ui-radius-sm) px-3 py-1.5 text-sm transition"
            :class="activePool === 'sub2api-error' ? 'bg-(--ui-control-hover) text-(--ui-text)' : 'text-(--ui-text-muted)'"
            @click="activePool = 'sub2api-error'"
          >
            异常邮箱池
          </button>
        </div>
        <div v-if="!isSub2ApiErrorPool" class="flex flex-wrap items-center justify-end gap-2">
        <div class="w-72 flex-none">
          <BaseInput
            v-model="activeSearchDraft"
            placeholder="搜索邮箱或备注"
            size="sm"
            @keyup.enter="applyActiveSearch"
          />
        </div>
        <BaseButton variant="primary" size="sm" class="w-auto flex-none whitespace-nowrap" :disabled="activeLoading" @click="applyActiveSearch">
          搜索
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="w-auto flex-none whitespace-nowrap" :disabled="activeLoading || !activeSearchDraft" @click="resetActiveSearch">
          重置
        </BaseButton>
        </div>
        <BaseButton v-else variant="primary" size="sm" class="w-auto flex-none whitespace-nowrap" :disabled="activeLoading" @click="loadSub2ApiErrorMailboxes(activePage)">
          刷新
        </BaseButton>
      </div>

      <BaseTable v-if="isSub2ApiErrorPool" class="xl:min-h-0 xl:flex-1" maxHeightClass="xl:flex-1" :loading="activeLoading">
        <template #head>
          <th class="py-3">邮箱</th>
          <th class="py-3">远端 ID</th>
          <th class="py-3">状态</th>
          <th class="py-3 w-32">禁用名单</th>
          <th class="py-3">错误</th>
          <th class="py-3">更新时间</th>
          <th class="py-3">操作</th>
        </template>
        <tr v-for="item in sub2ApiErrorMailboxes" :key="item.id">
          <td class="py-3 break-all">{{ item.email }}</td>
          <td class="py-3 whitespace-nowrap font-mono text-xs text-(--ui-text-muted)">#{{ item.id }}</td>
          <td class="py-3">
            <span class="inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)] px-2.5 py-1 text-xs text-(--ui-danger) shadow-(--ui-shadow-soft)">
              {{ item.status || "error" }}
            </span>
          </td>
          <td class="py-3 w-32">
            <div class="flex flex-col items-start gap-1">
              <span :class="sub2ApiErrorStatusPillClass(item)">
                {{ item.disabled ? "已禁用" : "可恢复" }}
              </span>
              <span v-if="item.disabledAt" class="text-xs text-(--ui-text-muted)">
                {{ formatChinaTime(item.disabledAt) }}
              </span>
            </div>
          </td>
          <td class="py-3 max-w-[320px] truncate text-xs text-(--ui-text-muted)" :title="item.errorMessage">
            {{ item.errorMessage || "-" }}
          </td>
          <td class="py-3 whitespace-nowrap text-xs text-(--ui-text-muted)">
            {{ item.updatedAt ? formatChinaTime(item.updatedAt) : "-" }}
          </td>
          <td class="py-3">
            <div class="flex flex-wrap gap-2">
              <BaseButton
                variant="primary"
                size="sm"
                :disabled="Boolean(recoveringAccountId || sub2ApiErrorActionId) || item.disabled"
                @click="createRecoveryJob(item)"
              >
                {{ recoveringAccountId === item.id ? "提交中" : "恢复" }}
              </BaseButton>
              <BaseButton
                variant="ghost"
                size="sm"
                :disabled="Boolean(recoveringAccountId || sub2ApiErrorActionId)"
                @click="toggleSub2ApiErrorMailboxDisabled(item)"
              >
                {{ sub2ApiErrorActionId === item.id ? "处理中" : item.disabled ? "恢复名单" : "加入禁用" }}
              </BaseButton>
            </div>
          </td>
        </tr>
      </BaseTable>

      <BaseTable v-else class="xl:min-h-0 xl:flex-1" maxHeightClass="xl:flex-1" :loading="activeLoading">
        <template #head>
          <th class="py-3">邮箱</th>
          <th class="py-3">状态</th>
          <th class="py-3">创建时间</th>
          <th class="py-3">冷却至</th>
          <th class="py-3">最近使用</th>
          <th class="py-3">操作</th>
        </template>
        <tr v-for="item in activeItems" :key="item.id">
          <td class="py-3 break-all">{{ item.email }}</td>
          <td class="py-3">
            <span :class="statusPillClass(item)">{{ mailboxStatusLabel(item) }}</span>
          </td>
          <td class="py-3 whitespace-nowrap text-xs text-(--ui-text-muted)">
            {{ formatChinaTime(item.createdAt) }}
          </td>
          <td class="py-3 text-xs text-(--ui-text-muted)">
            {{ item.cooldownUntil ? formatChinaTime(item.cooldownUntil) : "-" }}
          </td>
          <td class="py-3 text-xs text-(--ui-text-muted)">
            {{ item.lastUsedAt ? formatChinaTime(item.lastUsedAt) : "-" }}
          </td>
          <td class="py-3">
            <div class="flex flex-wrap gap-2">
              <BaseButton
                variant="ghost"
                size="sm"
                :disabled="Boolean(mailboxActionId)"
                @click="toggleMailbox(item)"
              >
                {{ item.status === "active" ? "停用" : "启用" }}
              </BaseButton>
              <BaseButton
                variant="ghost"
                size="sm"
                :disabled="Boolean(mailboxActionId)"
                @click="removeMailbox(item)"
              >
                删除
              </BaseButton>
            </div>
          </td>
        </tr>
      </BaseTable>

      <BasePagination
        :page="activePage"
        :pageSize="activePageSize"
        :total="activeTotal"
        :disabled="activeLoading"
        :page-size-options="pageSizeOptions"
        @update:page="activePool === 'sub2api-error' ? (sub2ApiErrorPage = $event) : activePool === 'oauth' ? (oauthPage = $event) : (page = $event)"
        @update:pageSize="activePool === 'sub2api-error' ? (sub2ApiErrorPageSize = $event) : activePool === 'oauth' ? (oauthPageSize = $event) : (pageSize = $event)"
        @change="handleActivePaginationChange"
      />
    </div>

    <MailboxImportDialog
      :open="importDialogOpen"
      :importer="activeImporter"
      @close="importDialogOpen = false"
      @imported="handleImported"
    />
    <TemporaryMailboxDialog
      :open="temporaryMailboxDialogOpen"
      @close="temporaryMailboxDialogOpen = false"
      @imported="handleImported"
    />
  </div>
</template>
