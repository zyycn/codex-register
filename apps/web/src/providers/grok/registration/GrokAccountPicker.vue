<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";

import type { GrokAccount } from "../shared/grok.types";

const selectedAccountId = defineModel<string>("selectedAccountId", { default: "" });
const search = defineModel<string>("search", { default: "" });

const props = defineProps<{
  accounts: readonly GrokAccount[];
  page: number;
  pageSize: number;
  total: number;
  loading: boolean;
  disabled: boolean;
  error: string;
}>();

const emit = defineEmits<{
  search: [value: string];
  changePage: [page: number];
}>();

const knownAccountLabels = shallowRef(new Map<string, string>());
const mode = shallowRef<"auto" | "manual">(selectedAccountId.value ? "manual" : "auto");

const modeOptions = [
  { label: "自动领取", value: "auto" },
  { label: "手动指定", value: "manual" },
] as const;

watch(
  () => props.accounts,
  (accounts) => {
    const next = new Map(knownAccountLabels.value);
    for (const account of accounts) {
      next.set(account.id, `${account.email} · ${credentialLabel(account)}`);
    }
    knownAccountLabels.value = next;
  },
  { immediate: true },
);

watch(mode, (nextMode) => {
  if (nextMode === "auto") {
    selectedAccountId.value = "";
  }
});

watch(selectedAccountId, (accountId) => {
  if (accountId) {
    mode.value = "manual";
  }
});

const selectedAccountLabel = computed(() => {
  if (!selectedAccountId.value) {
    return "";
  }
  const account = props.accounts.find(item => item.id === selectedAccountId.value);
  return account
    ? `${account.email} · ${credentialLabel(account)}`
    : knownAccountLabels.value.get(selectedAccountId.value) || selectedAccountId.value;
});

const totalPages = computed(() =>
  Math.max(1, Math.ceil((Number(props.total) || 0) / Math.max(1, Number(props.pageSize) || 1))),
);

const rangeLabel = computed(() => {
  if (!props.total) {
    return "暂无可用账号";
  }
  const size = Math.max(1, Number(props.pageSize) || 1);
  const start = (props.page - 1) * size + 1;
  const end = Math.min(props.total, props.page * size);
  return `${start}-${end} / ${props.total.toLocaleString()}`;
});

function credentialLabel(account: GrokAccount): string {
  if (account.credentialState === "sso-ready") {
    return "SSO 就绪";
  }
  if (account.credentialState === "oauth-expired") {
    return "OAuth 已过期";
  }
  if (account.oauthPresent) {
    return "已有 OAuth";
  }
  return "可登录";
}

function submitSearch(): void {
  emit("search", search.value.trim());
}

function clearSearch(): void {
  search.value = "";
  emit("search", "");
}

function selectAccount(accountId: string): void {
  selectedAccountId.value = accountId;
}

function clearSelection(): void {
  selectedAccountId.value = "";
}
</script>

<template>
  <AppSubsection
    title="账号来源"
    description="自动从账号池领取，或手动指定一个明确账号。"
    icon="icon-[mdi--account-arrow-right-outline]"
    body-class="grid gap-3"
  >
    <template #actions>
      <AppSegmentedControl v-model="mode" :items="modeOptions" mode="selection" aria-label="账号来源" />
    </template>

    <div v-if="mode === 'auto'" class="flex items-center gap-3 rounded-(--ui-radius-sm) bg-surface px-3 py-3 shadow-ui-soft">
      <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft text-primary shadow-ui-soft">
        <AppIcon name="icon-[mdi--account-arrow-right-outline]" :size="17" aria-hidden="true" />
      </span>
      <div class="min-w-0">
        <strong class="block text-[13px] text-foreground">按账号池顺序自动领取</strong>
        <span class="mt-0.5 block text-xs leading-5 text-foreground-muted">每个任务领取一个可用账号；失败账号会由运行链路处理。</span>
      </div>
    </div>

    <div v-else class="grid gap-3">
      <div class="flex min-w-0 gap-2">
        <BaseInput v-model="search" class="min-w-0 flex-1" size="sm" placeholder="搜索整个账号库" :disabled="props.loading || props.disabled" @keyup.enter="submitSearch" />
        <BaseButton type="button" variant="outline" size="sm" :disabled="props.loading || props.disabled" @click="submitSearch">
          <AppIcon name="icon-[mdi--magnify]" :size="15" aria-hidden="true" />搜索
        </BaseButton>
        <BaseButton v-if="search" type="button" variant="ghost" size="sm" :disabled="props.loading || props.disabled" @click="clearSearch">清除</BaseButton>
      </div>

      <div v-if="selectedAccountId" class="flex min-w-0 items-center gap-2 rounded-(--ui-radius-sm) bg-primary-soft px-3 py-2 shadow-ui-inset">
        <AppIcon name="icon-[mdi--check-circle-outline]" class="shrink-0 text-primary" :size="16" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate text-xs font-semibold text-foreground" :title="selectedAccountLabel">已选择：{{ selectedAccountLabel }}</span>
        <BaseButton type="button" variant="ghost" size="sm" :disabled="props.disabled" @click="clearSelection">取消指定</BaseButton>
      </div>

      <div class="grid gap-1.5" :aria-busy="props.loading">
        <template v-if="props.loading">
          <div v-for="index in 4" :key="index" class="h-11 animate-pulse rounded-(--ui-radius-sm) bg-control-active shadow-ui-inset" />
        </template>

        <template v-else-if="props.accounts.length">
          <button
            v-for="account in props.accounts"
            :key="account.id"
            type="button"
            class="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-(--ui-radius-sm) bg-surface px-3 py-2 text-left shadow-ui-soft transition-[color,background-color,box-shadow] duration-150 hover:bg-control-hover hover:shadow-ui-raised active:shadow-ui-pressed disabled:cursor-not-allowed disabled:opacity-50"
            :class="selectedAccountId === account.id ? 'text-foreground shadow-ui-inset' : 'text-foreground-soft'"
            :disabled="props.disabled"
            :aria-pressed="selectedAccountId === account.id"
            @click="selectAccount(account.id)"
          >
            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-(--ui-radius-xs) bg-primary-soft text-primary shadow-ui-soft">
              <AppIcon name="icon-[mdi--account-outline]" :size="15" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <strong class="block truncate text-xs text-foreground" :title="account.email">{{ account.email }}</strong>
              <span class="mt-0.5 block truncate font-mono text-[10.5px] text-foreground-faint">{{ account.id }}</span>
            </span>
            <AppStatusBadge :tone="account.oauthPresent ? 'info' : 'neutral'">{{ credentialLabel(account) }}</AppStatusBadge>
            <AppIcon v-if="selectedAccountId === account.id" name="icon-[mdi--check-circle]" class="shrink-0 text-primary" :size="16" aria-hidden="true" />
          </button>
        </template>

        <AppEmptyState v-else compact title="没有匹配账号" description="调整搜索关键词后重试。" />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 rounded-(--ui-radius-sm) bg-control px-3 py-2 shadow-ui-inset">
        <span class="font-mono text-[11px] tabular-nums text-foreground-muted">{{ rangeLabel }} · 第 {{ props.page }} / {{ totalPages }} 页</span>
        <div class="flex items-center gap-1.5">
          <BaseButton type="button" variant="outline" size="sm" icon-only :disabled="props.page <= 1 || props.loading || props.disabled" aria-label="上一页账号" title="上一页" @click="emit('changePage', props.page - 1)">
            <AppIcon name="icon-[mdi--chevron-left]" :size="16" aria-hidden="true" />
          </BaseButton>
          <BaseButton type="button" variant="outline" size="sm" icon-only :disabled="props.page >= totalPages || props.loading || props.disabled" aria-label="下一页账号" title="下一页" @click="emit('changePage', props.page + 1)">
            <AppIcon name="icon-[mdi--chevron-right]" :size="16" aria-hidden="true" />
          </BaseButton>
        </div>
      </div>
    </div>

    <AppInlineAlert v-if="props.error" tone="danger">
      {{ props.error }}
    </AppInlineAlert>
  </AppSubsection>
</template>
