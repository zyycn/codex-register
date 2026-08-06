<script setup lang="ts">
import { computed, onMounted, shallowRef } from "vue";

import {
  createMailboxEntry,
  createOAuthMailboxEntry,
  deleteMailboxEntry,
  deleteOAuthMailboxEntry,
  importMailboxEntries,
  importOAuthMailboxEntries,
  listMailboxEntries,
  listOAuthMailboxEntries,
  updateMailboxEntryStatus,
  updateOAuthMailboxEntryStatus,
} from "@/api/resources";
import type { MailboxEntryRecord, MailboxImportInput } from "@/api/resources/type";
import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";
import AppToolbar from "@/components/page/AppToolbar.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BasePagination from "@/components/ui/BasePagination.vue";
import BaseTable from "@/components/ui/BaseTable.vue";
import { usePaginatedList } from "@/composables/use-paginated-list";
import { formatChinaTime, isFutureTime } from "@/lib/datetime";
import MailboxImportDialog from "@/views/resources/components/MailboxImportDialog.vue";
import TemporaryMailboxDialog from "@/views/resources/components/TemporaryMailboxDialog.vue";

const props = withDefaults(defineProps<{
  providerId: "openai" | "grok";
  showOAuth?: boolean;
}>(), {
  showOAuth: false,
});

const mailboxDraft = shallowRef("");
const creatingMailbox = shallowRef(false);
const importDialogOpen = shallowRef(false);
const temporaryMailboxDialogOpen = shallowRef(false);
const mailboxActionId = shallowRef<string | null>(null);
const activePool = shallowRef<"mailbox" | "oauth">("mailbox");
const poolOptions = computed(() => [
  { label: "注册邮箱", value: "mailbox", icon: "icon-[mdi--inbox-multiple-outline]" },
  ...(props.showOAuth
    ? [{ label: "OAuth 邮箱", value: "oauth", icon: "icon-[mdi--email-lock-outline]" }]
    : []),
]);

const mailboxList = usePaginatedList<MailboxEntryRecord>(
  params => listMailboxEntries(params, props.providerId),
);
const oauthMailboxList = usePaginatedList<MailboxEntryRecord>(
  params => listOAuthMailboxEntries(params, props.providerId),
);

const currentList = computed(() => activePool.value === "oauth" ? oauthMailboxList : mailboxList);
const activeItems = computed(() => currentList.value.items.value);
const activeLoading = computed(() => currentList.value.loading.value);
const activeTotal = computed(() => currentList.value.total.value);
const activePage = computed(() => currentList.value.page.value);
const activePageSize = computed(() => currentList.value.pageSize.value);
const activeSearchDraft = computed({
  get: () => currentList.value.searchDraft.value,
  set: value => {
    currentList.value.searchDraft.value = value;
  },
});
const activeImporter = computed(() => (items: MailboxImportInput[]) => activePool.value === "oauth"
  ? importOAuthMailboxEntries(items, props.providerId)
  : importMailboxEntries(items, props.providerId));

async function createMailbox(): Promise<void> {
  const email = mailboxDraft.value.trim();
  if (!email || creatingMailbox.value) {
    return;
  }
  creatingMailbox.value = true;
  try {
    if (activePool.value === "oauth") {
      await createOAuthMailboxEntry(email, undefined, props.providerId);
    } else {
      await createMailboxEntry(email, undefined, props.providerId);
    }
    mailboxDraft.value = "";
    await currentList.value.load(1);
  } finally {
    creatingMailbox.value = false;
  }
}

async function toggleMailbox(item: MailboxEntryRecord): Promise<void> {
  if (mailboxActionId.value) {
    return;
  }
  mailboxActionId.value = item.id;
  try {
    const status = item.status === "active" ? "disabled" : "active";
    if (activePool.value === "oauth") {
      await updateOAuthMailboxEntryStatus(item.id, status, props.providerId);
    } else {
      await updateMailboxEntryStatus(item.id, status, props.providerId);
    }
    await currentList.value.load(activePage.value);
  } finally {
    mailboxActionId.value = null;
  }
}

async function removeMailbox(item: MailboxEntryRecord): Promise<void> {
  if (mailboxActionId.value) {
    return;
  }
  mailboxActionId.value = item.id;
  try {
    if (activePool.value === "oauth") {
      await deleteOAuthMailboxEntry(item.id, props.providerId);
    } else {
      await deleteMailboxEntry(item.id, props.providerId);
    }
    await currentList.value.load(activePage.value);
  } finally {
    mailboxActionId.value = null;
  }
}

function mailboxStatus(item: MailboxEntryRecord): { label: string; tone: "success" | "warning" | "info" | "danger" } {
  if (isFutureTime(item.cooldownUntil)) {
    return { label: "冷却中", tone: "info" };
  }
  if (item.status === "active") {
    return { label: "启用", tone: "success" };
  }
  if (item.status === "used") {
    return { label: "已使用", tone: "warning" };
  }
  return { label: "停用", tone: "danger" };
}

onMounted(() => {
  void mailboxList.load();
  if (props.showOAuth) {
    void oauthMailboxList.load();
  }
});
</script>

<template>
  <section class="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3.5">
    <AppSegmentedControl
      v-if="props.showOAuth"
      v-model="activePool"
      :items="poolOptions"
      aria-label="邮箱资源类型"
    />

    <AppToolbar aria-label="邮箱资源操作">
      <AppFormField label="添加邮箱" for="provider-mailbox-new" class="min-w-0 flex-1 sm:max-w-sm">
        <div class="flex min-w-0 gap-2">
          <BaseInput id="provider-mailbox-new" v-model="mailboxDraft" placeholder="pool@example.com" @keyup.enter="createMailbox" />
          <BaseButton variant="primary" :loading="creatingMailbox" @click="createMailbox">
            <AppIcon name="icon-[mdi--plus]" :size="16" />
            添加
          </BaseButton>
        </div>
      </AppFormField>
      <AppFormField label="搜索" for="provider-mailbox-search" class="min-w-0 flex-1 sm:max-w-sm">
        <BaseInput id="provider-mailbox-search" v-model="activeSearchDraft" placeholder="邮箱或备注" @keyup.enter="currentList.applySearch" />
      </AppFormField>
      <template #actions>
        <BaseButton variant="outline" :disabled="activeLoading" @click="currentList.applySearch">
          <AppIcon name="icon-[mdi--magnify]" :size="16" />
          搜索
        </BaseButton>
        <BaseButton v-if="activePool === 'mailbox'" variant="outline" @click="temporaryMailboxDialogOpen = true">
          <AppIcon name="icon-[mdi--email-plus-outline]" :size="16" />
          生成
        </BaseButton>
        <BaseButton variant="outline" @click="importDialogOpen = true">
          <AppIcon name="icon-[mdi--file-import-outline]" :size="16" />
          导入
        </BaseButton>
      </template>
    </AppToolbar>

    <BaseTable :loading="activeLoading" caption="Provider 邮箱资源" fill sticky-last-column>
      <template #head>
        <th class="py-3">邮箱</th>
        <th class="py-3">状态</th>
        <th class="hidden py-3 md:table-cell">创建时间</th>
        <th class="hidden py-3 lg:table-cell">最近使用</th>
        <th class="w-40 min-w-40 max-w-40 py-3">操作</th>
      </template>
      <tr v-for="item in activeItems" :key="item.id">
        <td class="py-3"><div class="max-w-72 truncate font-mono text-xs" :title="item.email">{{ item.email }}</div></td>
        <td class="py-3"><AppStatusBadge :tone="mailboxStatus(item).tone">{{ mailboxStatus(item).label }}</AppStatusBadge></td>
        <td class="hidden py-3 font-mono text-xs text-foreground-muted md:table-cell">{{ formatChinaTime(item.createdAt) }}</td>
        <td class="hidden py-3 font-mono text-xs text-foreground-muted lg:table-cell">{{ item.lastUsedAt ? formatChinaTime(item.lastUsedAt) : "-" }}</td>
        <td class="w-40 min-w-40 max-w-40 py-3">
          <div class="flex justify-start gap-1.5">
            <BaseButton variant="ghost" size="sm" :disabled="Boolean(mailboxActionId)" @click="toggleMailbox(item)">
              {{ item.status === "active" ? "停用" : "启用" }}
            </BaseButton>
            <BaseButton variant="ghost" size="sm" :disabled="Boolean(mailboxActionId)" @click="removeMailbox(item)">删除</BaseButton>
          </div>
        </td>
      </tr>
      <template v-if="!activeLoading && activeItems.length === 0" #empty>
        <AppEmptyState icon="icon-[mdi--inbox-outline]" title="当前邮箱池为空" description="添加或导入邮箱后会显示在这里。" />
      </template>
    </BaseTable>

    <BasePagination
      :page="activePage"
      :page-size="activePageSize"
      :total="activeTotal"
      :disabled="activeLoading"
      @update:page="currentList.page.value = $event"
      @update:page-size="currentList.pageSize.value = $event"
      @change="currentList.handlePaginationChange"
    />

    <MailboxImportDialog
      :open="importDialogOpen"
      :importer="activeImporter"
      :allow-duplicates="activePool === 'oauth'"
      @close="importDialogOpen = false"
      @imported="currentList.load(1)"
    />
    <TemporaryMailboxDialog
      :open="temporaryMailboxDialogOpen"
      :provider-id="props.providerId"
      @close="temporaryMailboxDialogOpen = false"
      @imported="mailboxList.load(1)"
    />
  </section>
</template>
