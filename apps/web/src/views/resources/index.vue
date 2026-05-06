<script setup lang="ts">
import { onMounted, ref } from "vue";

import AppPageHeader from "@/components/page/AppPageHeader.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { formatChinaTime, isFutureTime } from "@/lib/datetime";
import {
  createMailboxEntry,
  deleteMailboxEntry,
  listMailboxEntries,
  updateMailboxEntryStatus,
} from "@/api/resources";
import type { MailboxEntryRecord } from "@/api/resources/type";
import { usePaginatedList } from "@/composables/use-paginated-list";
import MailboxImportDialog from "./components/MailboxImportDialog.vue";
import TemporaryMailboxDialog from "./components/TemporaryMailboxDialog.vue";

const mailboxDraft = ref("");
const creatingMailbox = ref(false);
const importDialogOpen = ref(false);
const temporaryMailboxDialogOpen = ref(false);
const mailboxActionId = ref<string | null>(null);
const mailboxActionType = ref<"toggle" | "delete" | null>(null);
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

const createMailbox = async () => {
  const email = String(mailboxDraft.value || "").trim();
  if (!email || creatingMailbox.value) {
    return;
  }
  creatingMailbox.value = true;
  try {
    await createMailboxEntry(email);
    mailboxDraft.value = "";
    await load(1);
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
    await updateMailboxEntryStatus(item.id, item.status === "active" ? "disabled" : "active");
    await load(page.value);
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
    await deleteMailboxEntry(item.id);
    await load(page.value);
  }
  finally {
    mailboxActionId.value = null;
    mailboxActionType.value = null;
  }
};

const handleImported = async () => {
  await load(1);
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

onMounted(() => {
  load();
});
</script>

<template>
  <div class="flex w-full flex-col gap-4 text-(--ui-text) xl:h-full">
    <AppPageHeader
      eyebrow="资源库存"
      title="邮箱池"
      description="统一维护可用邮箱资源，支持分页查看和批量智能导入。"
    >
      <div class="flex w-full flex-col gap-2 md:w-auto md:flex-row md:flex-wrap md:items-center">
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
          <BaseButton variant="outline" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="loading" @click="temporaryMailboxDialogOpen = true">
            临时邮箱
          </BaseButton>
          <BaseButton variant="ghost" size="md" class="w-auto flex-none whitespace-nowrap" :disabled="loading" @click="importDialogOpen = true">
            智能识别
          </BaseButton>
        </div>
      </div>
    </AppPageHeader>

    <div class="flex flex-col gap-4 xl:min-h-0 xl:flex-1">
      <div class="flex flex-wrap items-center justify-end gap-2">
        <div class="w-72 flex-none">
          <BaseInput
            v-model="searchDraft"
            placeholder="搜索邮箱或备注"
            size="sm"
            @keyup.enter="applySearch"
          />
        </div>
        <BaseButton variant="primary" size="sm" class="w-auto flex-none whitespace-nowrap" :disabled="loading" @click="applySearch">
          搜索
        </BaseButton>
        <BaseButton variant="ghost" size="sm" class="w-auto flex-none whitespace-nowrap" :disabled="loading || !searchDraft" @click="resetSearch">
          重置
        </BaseButton>
      </div>

      <BaseTable class="xl:min-h-0 xl:flex-1" maxHeightClass="xl:flex-1" :loading="loading">
        <template #head>
          <th class="py-3">邮箱</th>
          <th class="py-3">状态</th>
          <th class="py-3">创建时间</th>
          <th class="py-3">冷却至</th>
          <th class="py-3">最近使用</th>
          <th class="py-3">操作</th>
        </template>
        <tr v-for="item in mailboxes" :key="item.id">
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
        v-model:page="page"
        v-model:pageSize="pageSize"
        :total="total"
        :disabled="loading"
        :page-size-options="pageSizeOptions"
        @change="handlePaginationChange"
      />
    </div>

    <MailboxImportDialog
      :open="importDialogOpen"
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
