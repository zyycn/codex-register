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
    <div class="grid min-w-0 flex-1 gap-3 lg:grid-cols-[minmax(15rem,1fr)_10rem] lg:items-end">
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
