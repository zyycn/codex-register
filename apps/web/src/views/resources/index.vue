<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppPageFrame from "@/components/page/AppPageFrame.vue";
import AppPageHeader from "@/components/page/AppPageHeader.vue";
import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";
import AppToolbar from "@/components/page/AppToolbar.vue";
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
const activePool = ref("mailbox");
const recoveringAccountId = ref<number | null>(null);
const sub2ApiErrorActionId = ref<number | null>(null);
const pageSizeOptions = [
  { label: "20 / 页", value: "20" },
  { label: "50 / 页", value: "50" },
  { label: "100 / 页", value: "100" },
];
const poolOptions = [
  { label: "注册邮箱", value: "mailbox", icon: "icon-[mdi--inbox-multiple-outline]" },
  { label: "OAuth 邮箱", value: "oauth", icon: "icon-[mdi--email-lock-outline]" },
  { label: "恢复队列", value: "sub2api-error", icon: "icon-[mdi--email-alert-outline]" },
] as const;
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
    return "恢复队列";
  }
  return activePool.value === "oauth" ? "OAuth 邮箱" : "注册邮箱";
});
const pageDescription = computed(() => {
  if (activePool.value === "sub2api-error") {
    return "Sub2API 报错的账号会进这里；可发起恢复任务重新换取 token。";
  }
  return activePool.value === "oauth"
    ? "已注册账号的邮箱。Grok「仅 OAuth」和恢复流程会从这里取号。"
    : "新建账号用的邮箱库存。Grok/OpenAI 注册流程会从这里取号。";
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

const mailboxStatusTone = (item: MailboxEntryRecord) => {
  if (isCoolingDown(item)) {
    return "info" as const;
  }
  if (item.status === "active") {
    return "success" as const;
  }
  if (item.status === "used") {
    return "warning" as const;
  }
  return "danger" as const;
};

const sub2ApiErrorTone = (item: Sub2ApiErrorMailboxRecord) => item.disabled ? "warning" as const : "danger" as const;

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
  <AppPageFrame content-mode="fill">
    <template #header>
      <AppPageHeader
        eyebrow="启动前准备"
        :title="pageTitle"
        :description="pageDescription"
      >
        <AppStatusBadge tone="info" mono>{{ activeTotal.toLocaleString() }} 条</AppStatusBadge>
      </AppPageHeader>

      <AppSegmentedControl v-model="activePool" :items="poolOptions" aria-label="邮箱资源类型" />
    </template>

    <AppToolbar aria-label="邮箱资源操作">
      <template v-if="!isSub2ApiErrorPool">
        <AppFormField label="添加邮箱" for="resource-new-email" class="min-w-0 flex-1 sm:max-w-sm">
          <div class="flex min-w-0 gap-2">
            <BaseInput id="resource-new-email" v-model="mailboxDraft" class="min-w-0" placeholder="pool@example.com" size="md" @keyup.enter="createMailbox" />
            <BaseButton variant="primary" size="md" :loading="creatingMailbox" @click="createMailbox">
              <AppIcon name="icon-[mdi--plus]" :size="16" />
              添加
            </BaseButton>
          </div>
        </AppFormField>
        <AppFormField label="搜索资源" for="resource-search" class="min-w-0 flex-1 sm:max-w-sm">
          <div class="flex min-w-0 gap-2">
            <BaseInput id="resource-search" v-model="activeSearchDraft" class="min-w-0" placeholder="邮箱地址或备注" size="md" @keyup.enter="applyActiveSearch" />
            <BaseButton variant="outline" size="md" :disabled="activeLoading" @click="applyActiveSearch">
              <AppIcon name="icon-[mdi--magnify]" :size="16" />
              搜索
            </BaseButton>
          </div>
        </AppFormField>
      </template>
      <div v-else class="min-w-0">
        <h2 class="text-[15px] font-bold text-foreground">异常账号恢复</h2>
        <p class="mt-1 text-[13px] text-foreground-muted">重新获取凭据前可先检查禁用名单和最近错误。</p>
      </div>
      <template #actions>
        <BaseButton v-if="!isSub2ApiErrorPool && activePool === 'mailbox'" variant="outline" size="md" :disabled="activeLoading" @click="temporaryMailboxDialogOpen = true">
          <AppIcon name="icon-[mdi--email-plus-outline]" :size="16" />
          生成临时邮箱
        </BaseButton>
        <BaseButton v-if="!isSub2ApiErrorPool" variant="outline" size="md" :disabled="activeLoading" @click="importDialogOpen = true">
          <AppIcon name="icon-[mdi--file-import-outline]" :size="16" />
          批量导入
        </BaseButton>
        <BaseButton v-if="!isSub2ApiErrorPool && activeSearchDraft" variant="ghost" size="md" :disabled="activeLoading" @click="resetActiveSearch">清除搜索</BaseButton>
        <BaseButton v-if="isSub2ApiErrorPool" variant="primary" size="md" :disabled="activeLoading" @click="loadSub2ApiErrorMailboxes(activePage)">
          <AppIcon name="icon-[mdi--refresh]" :size="16" />
          刷新恢复队列
        </BaseButton>
      </template>
    </AppToolbar>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3.5">

      <BaseTable
        v-if="isSub2ApiErrorPool"
        :loading="activeLoading"
        caption="Sub2API 恢复队列"
        fill
        sticky-last-column
      >
        <template #head>
          <th class="py-3">邮箱</th>
          <th class="hidden py-3 md:table-cell">远端 ID</th>
          <th class="hidden py-3 md:table-cell">状态</th>
          <th class="hidden w-32 py-3 md:table-cell">禁用名单</th>
          <th class="hidden py-3 md:table-cell">错误</th>
          <th class="hidden py-3 md:table-cell">更新时间</th>
          <th class="py-3">操作</th>
        </template>
        <tr v-for="item in sub2ApiErrorMailboxes" :key="item.id">
          <td class="py-3">
            <div class="max-w-64 truncate font-mono text-xs" :title="item.email">{{ item.email }}</div>
          </td>
          <td class="hidden py-3 whitespace-nowrap font-mono text-xs text-foreground-muted md:table-cell">#{{ item.id }}</td>
          <td class="hidden py-3 md:table-cell">
            <AppStatusBadge tone="danger">
              {{ item.status || "error" }}
            </AppStatusBadge>
          </td>
          <td class="hidden w-32 py-3 md:table-cell">
            <div class="flex flex-col items-start gap-1">
              <AppStatusBadge :tone="sub2ApiErrorTone(item)">
                {{ item.disabled ? "已禁用" : "可恢复" }}
              </AppStatusBadge>
              <span v-if="item.disabledAt" class="text-xs text-foreground-muted">
                {{ formatChinaTime(item.disabledAt) }}
              </span>
            </div>
          </td>
          <td class="hidden max-w-[320px] py-3 text-xs text-foreground-muted md:table-cell" :title="item.errorMessage">
            {{ item.errorMessage || "-" }}
          </td>
          <td class="hidden py-3 whitespace-nowrap text-xs text-foreground-muted md:table-cell">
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
        <template v-if="!activeLoading && activeTotal === 0" #empty>
          <AppEmptyState
            icon="icon-[mdi--account-alert-outline]"
            title="恢复队列为空"
            description="当前没有需要重新获取凭据的异常账号。"
          />
        </template>
      </BaseTable>

      <BaseTable
        v-else
        :loading="activeLoading"
        caption="邮箱资源池"
        fill
        sticky-last-column
      >
        <template #head>
          <th class="py-3">邮箱</th>
          <th class="py-3">状态</th>
          <th class="hidden py-3 md:table-cell">创建时间</th>
          <th class="hidden py-3 md:table-cell">冷却至</th>
          <th class="hidden py-3 md:table-cell">最近使用</th>
          <th class="py-3">操作</th>
        </template>
        <tr v-for="item in activeItems" :key="item.id">
          <td class="py-3">
            <div class="max-w-64 truncate font-mono text-xs" :title="item.email">{{ item.email }}</div>
          </td>
          <td class="py-3">
            <AppStatusBadge :tone="mailboxStatusTone(item)">{{ mailboxStatusLabel(item) }}</AppStatusBadge>
          </td>
          <td class="hidden py-3 whitespace-nowrap text-xs text-foreground-muted md:table-cell">
            {{ formatChinaTime(item.createdAt) }}
          </td>
          <td class="hidden py-3 text-xs text-foreground-muted md:table-cell">
            {{ item.cooldownUntil ? formatChinaTime(item.cooldownUntil) : "-" }}
          </td>
          <td class="hidden py-3 text-xs text-foreground-muted md:table-cell">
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
        <template v-if="!activeLoading && activeTotal === 0" #empty>
          <AppEmptyState
            icon="icon-[mdi--inbox-outline]"
            title="邮箱资源为空"
            description="添加或导入邮箱后会显示在这里。"
          />
        </template>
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
  </AppPageFrame>
</template>
