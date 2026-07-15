<script setup lang="ts">
import { computed } from "vue";

import AppIcon from "../AppIcon.vue";
import BaseButton from "./BaseButton.vue";
import BaseSelect from "./BaseSelect.vue";

type PageItem = number | "ellipsis";

const page = defineModel<number>("page", {
  default: 1,
});

const pageSize = defineModel<string>("pageSize", {
  default: "20",
});

const props = withDefaults(
  defineProps<{
    total: number;
    pageSizeOptions?: Array<{ label: string; value: string }>;
    disabled?: boolean;
    maxVisiblePages?: number;
  }>(),
  {
    pageSizeOptions: () => [
      { label: "20 / 页", value: "20" },
      { label: "50 / 页", value: "50" },
      { label: "100 / 页", value: "100" },
    ],
    disabled: false,
    maxVisiblePages: 7,
  },
);

const emit = defineEmits<{
  change: [{ page: number; pageSize: string }];
}>();

const effectiveMaxVisiblePages = computed(() => {
  const configured = Math.max(5, Math.round(Number(props.maxVisiblePages || 7)));
  return configured;
});

const totalPages = computed(() => {
  const size = Math.max(1, Number(pageSize.value) || 1);
  return Math.max(1, Math.ceil((Number(props.total) || 0) / size));
});

const pageItems = computed<PageItem[]>(() => {
  const total = totalPages.value;
  const current = clampPage(page.value);
  const maxVisible = effectiveMaxVisiblePages.value;

  if (total <= maxVisible) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }

  const siblingCount = maxVisible <= 5 ? 0 : 1;
  const items: PageItem[] = [1];
  let left = Math.max(2, current - siblingCount);
  let right = Math.min(total - 1, current + siblingCount);

  if (current <= 2 + siblingCount) {
    left = 2;
    right = Math.min(total - 1, 2 + siblingCount * 2);
  } else if (current >= total - (1 + siblingCount)) {
    left = Math.max(2, total - (siblingCount * 2 + 1));
    right = total - 1;
  }

  if (left > 2) {
    items.push("ellipsis");
  }

  for (let index = left; index <= right; index += 1) {
    items.push(index);
  }

  if (right < total - 1) {
    items.push("ellipsis");
  }

  items.push(total);
  return items;
});

const clampPage = (value: number) => {
  const next = Math.round(Number(value || 1));
  return Math.max(1, Math.min(next, totalPages.value));
};

const goToPage = (value: number) => {
  if (props.disabled) {
    return;
  }
  const next = clampPage(value);
  if (next === page.value) {
    return;
  }
  page.value = next;
  emit("change", { page: next, pageSize: pageSize.value });
};

const selectPageSize = (value: string) => {
  if (props.disabled) {
    return;
  }
  if (value === pageSize.value && page.value === 1) {
    return;
  }
  pageSize.value = value;
  page.value = 1;
  emit("change", { page: 1, pageSize: value });
};
</script>

<template>
  <nav class="flex flex-wrap items-center justify-between gap-2 rounded-(--ui-radius-md) bg-surface p-3 shadow-ui-soft sm:gap-3" aria-label="分页导航">
      <div class="hidden tabular-nums text-foreground-muted sm:block">
        共 {{ props.total.toLocaleString() }} 条
      </div>

      <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        <BaseButton
          variant="outline"
          size="sm"
          :icon-only="true"
          aria-label="上一页"
          title="上一页"
          :disabled="props.disabled || page <= 1"
          @click="goToPage(page - 1)"
        >
          <AppIcon name="icon-[mdi--chevron-left]" :size="16" />
        </BaseButton>

        <template v-for="(item, index) in pageItems" :key="typeof item === 'number' ? `page-${item}` : `ellipsis-${index}`">
          <BaseButton
            v-if="typeof item === 'number'"
            variant="outline"
            size="sm"
            :active="item === page"
            :disabled="props.disabled"
            :aria-label="`第 ${item} 页`"
            :aria-current="item === page ? 'page' : undefined"
            :class="item === page ? '' : 'hidden sm:inline-flex'"
            @click="goToPage(item)"
          >
            {{ item }}
          </BaseButton>
          <span v-else class="hidden px-1 text-foreground-faint sm:inline">…</span>
        </template>

        <BaseButton
          variant="outline"
          size="sm"
          :icon-only="true"
          aria-label="下一页"
          title="下一页"
          :disabled="props.disabled || page >= totalPages"
          @click="goToPage(page + 1)"
        >
          <AppIcon name="icon-[mdi--chevron-right]" :size="16" />
        </BaseButton>

        <div class="hidden w-28 sm:block">
          <BaseSelect
            :model-value="pageSize"
            :options="props.pageSizeOptions"
            size="sm"
            aria-label="每页条数"
            @update:modelValue="selectPageSize"
          />
        </div>

        <div class="ml-1 hidden font-mono text-xs tabular-nums text-foreground-muted sm:block">
          第 {{ page }} / {{ totalPages }} 页
        </div>
      </div>
  </nav>
</template>
