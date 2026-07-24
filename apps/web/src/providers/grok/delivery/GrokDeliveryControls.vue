<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import AppIcon from "@/components/AppIcon.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";

import type { GrokDeliveryScope, GrokDeliveryTarget } from "./use-grok-delivery";

const props = defineProps<{
  scope: GrokDeliveryScope;
  target: GrokDeliveryTarget;
  selectedCount: number;
  total: number;
  exporting: boolean;
  uploading: boolean;
  sub2apiReady: boolean;
  sub2apiDetail: string;
  cprReady: boolean;
  cprDetail: string;
  search: string;
  resultCount: number;
  loading: boolean;
}>();

const emit = defineEmits<{
  setScope: [scope: GrokDeliveryScope];
  setTarget: [target: GrokDeliveryTarget];
  export: [];
  upload: [];
  "update:search": [value: string];
  search: [];
  refresh: [];
}>();

const scopeModel = computed<string>({
  get: () => props.scope,
  set: value => emit("setScope", value === "selected" ? "selected" : "all"),
});

const targetModel = computed<string>({
  get: () => props.target,
  set: value => emit("setTarget", value === "cpr" ? "cpr" : "sub2api"),
});

const scopeOptions = [
  { label: "全部有效凭据", value: "all" },
  { label: "仅交付已选账号", value: "selected" },
] as const;

const targetOptions = [
  { label: "Sub2API", value: "sub2api" },
  { label: "CPR", value: "cpr" },
] as const;

const targetLabel = computed(() => props.target === "cpr" ? "CPR" : "Sub2API");
const targetReady = computed(() => props.target === "cpr" ? props.cprReady : props.sub2apiReady);
const targetDetail = computed(() => props.target === "cpr" ? props.cprDetail : props.sub2apiDetail);

const scopeDescription = computed(() => props.scope === "all"
  ? "读取账号库中的全部有效 OAuth 凭据。"
  : `跨搜索与分页保留选择，当前已选 ${props.selectedCount.toLocaleString()} 个账号。`);

const selectionMissing = computed(() =>
  props.scope === "selected" && props.selectedCount === 0);
</script>

<template>
  <section
    class="grid gap-2 rounded-(--ui-radius-md) bg-surface-raised p-3 shadow-ui-raised sm:hidden"
    aria-label="凭据交付筛选"
  >
    <div class="flex min-w-0 items-center justify-between gap-2">
      <strong class="text-[13px] text-foreground">交付账号</strong>
      <AppStatusBadge :tone="targetReady ? 'success' : 'warning'" :title="targetDetail" dot>
        {{ targetReady ? `${targetLabel} 可用` : `${targetLabel} 未就绪` }}
      </AppStatusBadge>
    </div>

    <AppSegmentedControl v-model="scopeModel" :items="scopeOptions" mode="selection" aria-label="交付范围" />
    <AppSegmentedControl v-model="targetModel" :items="targetOptions" mode="selection" aria-label="交付目标" />

    <div class="flex min-w-0 gap-2">
      <BaseInput class="min-w-0 flex-1" :model-value="props.search" size="sm" placeholder="搜索账号…" aria-label="搜索交付账号" @update:model-value="emit('update:search', String($event ?? ''))" @keyup.enter="emit('search')" />
      <BaseButton size="sm" variant="outline" icon-only :disabled="props.loading" aria-label="搜索账号" title="搜索账号" @click="emit('search')">
        <AppIcon name="icon-[mdi--magnify]" :size="15" aria-hidden="true" />
      </BaseButton>
      <BaseButton size="sm" variant="outline" icon-only :loading="props.loading" aria-label="刷新账号" title="刷新账号" @click="emit('refresh')">
        <AppIcon name="icon-[mdi--refresh]" :size="15" aria-hidden="true" />
      </BaseButton>
    </div>

    <div class="flex min-w-0 items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-3 text-[11px] text-foreground-muted">
        <span class="font-mono tabular-nums">{{ props.resultCount.toLocaleString() }} / {{ props.total.toLocaleString() }}</span>
        <span>已选 <strong class="font-mono tabular-nums text-primary">{{ props.selectedCount.toLocaleString() }}</strong></span>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <BaseButton variant="outline" size="sm" icon-only :loading="props.exporting" :disabled="props.uploading || selectionMissing" aria-label="下载 JSON" title="下载 JSON" @click="emit('export')">
          <AppIcon name="icon-[mdi--download-outline]" :size="15" aria-hidden="true" />
        </BaseButton>
        <BaseButton variant="primary" size="sm" icon-only :loading="props.uploading" :disabled="props.exporting || !targetReady || selectionMissing" :aria-label="`上传 ${targetLabel}`" :title="`上传 ${targetLabel}`" @click="emit('upload')">
          <AppIcon name="icon-[mdi--tray-arrow-up]" :size="15" aria-hidden="true" />
        </BaseButton>
      </div>
    </div>
  </section>

  <AppSection
    class="hidden sm:block"
    title="凭据交付"
    :description="`选择账号范围，下载兼容 JSON 或由服务端直接上传到 ${targetLabel}。`"
    icon="icon-[mdi--tray-arrow-up]"
    padding="compact"
  >
    <template #actions>
      <div class="flex items-center gap-2">
        <AppStatusBadge :tone="targetReady ? 'success' : 'warning'" :title="targetDetail" dot>
          {{ targetReady ? `${targetLabel} 可用` : `${targetLabel} 未就绪` }}
        </AppStatusBadge>
        <RouterLink
          v-if="!targetReady"
          class="rounded-(--ui-radius-xs) bg-surface px-2 py-1 text-xs font-semibold text-primary shadow-ui-soft transition-[background-color,box-shadow] duration-150 hover:bg-control-hover hover:shadow-ui-raised active:shadow-ui-pressed"
          to="/providers/grok/settings?section=delivery"
        >配置连接</RouterLink>
      </div>
    </template>

    <div class="grid min-w-0 gap-3 lg:grid-cols-[minmax(10rem,0.55fr)_minmax(18rem,0.9fr)_minmax(22rem,1.25fr)] lg:items-start">
      <AppFormField label="交付目标" :help="targetDetail">
        <AppSegmentedControl v-model="targetModel" :items="targetOptions" mode="selection" aria-label="交付目标" />
      </AppFormField>

      <AppFormField label="交付范围" :help="scopeDescription">
        <AppSegmentedControl v-model="scopeModel" :items="scopeOptions" mode="selection" aria-label="交付范围" />
      </AppFormField>

      <AppFormField label="搜索账号" help="支持邮箱、备注或账号 ID。">
        <div class="flex min-w-0 gap-2">
          <BaseInput class="min-w-0 flex-1" :model-value="props.search" size="sm" placeholder="输入关键词…" @update:model-value="emit('update:search', String($event ?? ''))" @keyup.enter="emit('search')" />
          <BaseButton size="sm" variant="outline" :disabled="props.loading" @click="emit('search')">
            <AppIcon name="icon-[mdi--magnify]" :size="14" aria-hidden="true" />搜索
          </BaseButton>
          <BaseButton size="sm" variant="ghost" :loading="props.loading" @click="emit('refresh')">
            <AppIcon name="icon-[mdi--refresh]" :size="14" aria-hidden="true" />刷新
          </BaseButton>
        </div>
      </AppFormField>
    </div>

    <template #footer>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-foreground-muted">
        <span class="inline-flex items-center gap-1.5"><AppIcon name="icon-[mdi--filter-check-outline]" :size="14" aria-hidden="true" />当前结果 <strong class="font-mono tabular-nums text-foreground">{{ props.resultCount.toLocaleString() }}</strong></span>
        <span class="inline-flex items-center gap-1.5"><AppIcon name="icon-[mdi--database-outline]" :size="14" aria-hidden="true" />账号库 <strong class="font-mono tabular-nums text-foreground">{{ props.total.toLocaleString() }}</strong></span>
        <span class="inline-flex items-center gap-1.5"><AppIcon name="icon-[mdi--checkbox-marked-circle-outline]" :size="14" aria-hidden="true" />已选 <strong class="font-mono tabular-nums text-primary">{{ props.selectedCount.toLocaleString() }}</strong></span>
      </div>

      <div class="flex flex-wrap items-center justify-end gap-2">
        <BaseButton variant="outline" size="sm" :loading="props.exporting" :disabled="props.uploading || selectionMissing" @click="emit('export')">
          <AppIcon name="icon-[mdi--download-outline]" :size="14" aria-hidden="true" />下载 JSON
        </BaseButton>
        <BaseButton variant="primary" size="sm" :loading="props.uploading" :disabled="props.exporting || !targetReady || selectionMissing" @click="emit('upload')">
          <AppIcon name="icon-[mdi--tray-arrow-up]" :size="14" aria-hidden="true" />上传 {{ targetLabel }}
        </BaseButton>
      </div>
    </template>
  </AppSection>
</template>
