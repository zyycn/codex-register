<script setup lang="ts">
import { useAttrs } from "vue";

import BaseLoadingOverlay from "./BaseLoadingOverlay.vue";
import BaseScrollbar from "./BaseScrollbar.vue";

defineOptions({ inheritAttrs: false });

const attrs = useAttrs();

withDefaults(
  defineProps<{
    loading?: boolean;
    loadingLabel?: string;
    caption?: string;
    stickyLastColumn?: boolean;
    fill?: boolean;
  }>(),
  {
    loading: false,
    loadingLabel: "加载中…",
    caption: "",
    stickyLastColumn: false,
    fill: false,
  },
);
</script>

<template>
  <div
    v-bind="attrs"
    class="relative flex min-h-0 flex-col overflow-hidden rounded-(--ui-radius-md) bg-surface shadow-ui-raised"
    :class="[
      attrs.class,
      stickyLastColumn
        ? '[&_th:last-child]:sticky [&_th:last-child]:right-0 [&_th:last-child]:z-[calc(var(--ui-z-table-header)+1)] [&_th:last-child]:w-40 [&_th:last-child]:min-w-40 [&_th:last-child]:max-w-40 [&_th:last-child]:bg-surface [&_td:last-child]:sticky [&_td:last-child]:right-0 [&_td:last-child]:z-(--ui-z-table-action) [&_td:last-child]:w-40 [&_td:last-child]:min-w-40 [&_td:last-child]:max-w-40 [&_td:last-child]:bg-surface [&_td:last-child]:transition-colors [&_tbody_tr:hover_td:last-child]:bg-control-hover'
        : '',
      fill ? 'h-full flex-1' : '',
    ]"
  >
    <BaseLoadingOverlay :show="loading" :label="loadingLabel" />
    <BaseScrollbar
      class="min-h-0"
      :class="fill ? 'flex-1' : ''"
      track-inset="default"
      :vertical-track-start="36"
      horizontal
      :aria-busy="loading"
    >
      <table
        class="w-max min-w-full table-auto text-left text-xs leading-4.5 text-foreground-soft [&_td]:px-3 [&_td]:!py-1.5 [&_td]:align-middle [&_td]:shadow-[inset_0_-1px_0_var(--ui-divider)] [&_td:first-child]:pl-3.5 [&_td:last-child]:min-w-28 [&_td:last-child]:pr-6 [&_td:last-child]:text-left [&_th]:px-3 [&_th]:!py-1.5 [&_th:first-child]:pl-3.5 [&_th:last-child]:min-w-28 [&_th:last-child]:pr-6 [&_th:last-child]:text-left [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-(--ui-z-table-header) [&_thead_th]:h-9 [&_thead_th]:whitespace-nowrap [&_thead_th]:bg-surface [&_thead_th]:text-[11px] [&_thead_th]:font-bold [&_thead_th]:shadow-[inset_0_-1px_0_var(--ui-divider),inset_0_-2px_0_color-mix(in_srgb,var(--ui-surface-raised)_76%,transparent)] [&_tbody_tr]:transition-[background-color,box-shadow] [&_tbody_tr]:duration-150 [&_tbody_tr:hover]:bg-control-hover [&_tbody_tr:last-child_td]:shadow-none max-md:[&_td]:px-2 max-md:[&_td:first-child]:pl-2.5 max-md:[&_td:last-child]:pr-5 max-md:[&_th]:px-2 max-md:[&_th:first-child]:pl-2.5 max-md:[&_th:last-child]:pr-5 motion-reduce:[&_tbody_tr]:transition-none"
      >
        <caption v-if="caption" class="sr-only">{{ caption }}</caption>
        <thead class="text-foreground-muted">
          <tr>
            <slot name="head" />
          </tr>
        </thead>
        <tbody>
          <slot />
        </tbody>
      </table>
    </BaseScrollbar>
    <div
      v-if="$slots.empty && !loading"
      class="absolute inset-x-0 top-9 bottom-0 z-[calc(var(--ui-z-table-header)-1)] grid place-items-center bg-surface"
    >
      <slot name="empty" />
    </div>
  </div>
</template>
