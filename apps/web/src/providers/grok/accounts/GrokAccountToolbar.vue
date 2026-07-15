<script setup lang="ts">
import { computed } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppToolbar from "@/components/page/AppToolbar.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";

import type { GrokAccountAvailability } from "../shared/grok.types";

const search = defineModel<string>("search", { default: "" });
const availability = defineModel<GrokAccountAvailability | "all">("availability", {
  default: "all",
});

const props = defineProps<{
  total: number;
  loading: boolean;
  selectedCount: number;
  testing: boolean;
}>();

const emit = defineEmits<{
  reset: [];
  import: [];
  refresh: [];
  testSelected: [];
}>();

const hasChangedFilters = computed(() =>
  search.value.trim().length > 0 || availability.value !== "all");
</script>

<template>
  <AppToolbar aria-label="Grok 账号筛选">
    <div class="grid min-w-0 flex-1 gap-3 lg:grid-cols-[minmax(13rem,0.6fr)_minmax(15rem,1fr)_10rem] lg:items-end">
      <div class="flex h-8.5 min-w-0 items-center gap-2.5 self-end">
        <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft text-primary shadow-ui-soft">
          <AppIcon name="icon-[mdi--account-multiple-outline]" :size="17" aria-hidden="true" />
        </span>
        <div class="min-w-0">
          <h2 class="text-[13px] font-bold text-foreground">账号库</h2>
          <p class="mt-0.5 text-xs text-foreground-muted">
            <span class="font-mono tabular-nums text-foreground">{{ props.total.toLocaleString() }}</span> 个账号
          </p>
        </div>
      </div>
      <AppFormField label="搜索账号" for="grok-account-search" class="min-w-0">
        <BaseInput id="grok-account-search" v-model="search" size="sm" placeholder="输入邮箱…" />
      </AppFormField>
      <AppFormField label="账号状态" for="grok-account-availability" class="w-full sm:w-40">
        <BaseSelect
          id="grok-account-availability"
          v-model="availability"
          size="sm"
          :options="[
            { label: '全部可用性', value: 'all' },
            { label: '可领取', value: 'available' },
            { label: '执行占用', value: 'claimed' },
            { label: '已停用', value: 'disabled' },
          ]"
        />
      </AppFormField>
    </div>

    <template #actions>
      <BaseButton v-if="hasChangedFilters" variant="outline" size="sm" :disabled="props.loading" @click="emit('reset')">重置</BaseButton>
      <BaseButton variant="outline" size="sm" icon-only :loading="props.loading" aria-label="刷新账号池" title="刷新账号池" @click="emit('refresh')">
        <AppIcon name="icon-[mdi--refresh]" :size="15" aria-hidden="true" />
      </BaseButton>
      <BaseButton
        variant="outline"
        size="sm"
        :loading="props.testing"
        :disabled="props.loading || props.selectedCount === 0"
        @click="emit('testSelected')"
      >
        <AppIcon name="icon-[mdi--shield-check-outline]" :size="14" aria-hidden="true" />
        {{ props.selectedCount > 0 ? `测试已选 ${props.selectedCount}` : "批量测试" }}
      </BaseButton>
      <BaseButton variant="primary" size="sm" @click="emit('import')">
        <AppIcon name="icon-[mdi--file-import-outline]" :size="14" aria-hidden="true" />
        导入
      </BaseButton>
    </template>
  </AppToolbar>
</template>
