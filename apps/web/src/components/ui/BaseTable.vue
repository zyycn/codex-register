<script setup lang="ts">
import { computed } from "vue";
import BaseCard from "./BaseCard.vue";
import BaseLoadingOverlay from "./BaseLoadingOverlay.vue";

const props = withDefaults(
  defineProps<{
    loading?: boolean;
    loadingLabel?: string;
    maxHeightClass?: string;
  }>(),
  {
    loading: false,
    loadingLabel: "加载中...",
    maxHeightClass: "max-h-[calc(100dvh-13rem)]",
  },
);

const scrollClass = computed(() => props.maxHeightClass);
</script>

<template>
  <BaseCard class="relative flex h-full min-h-0 flex-col overflow-hidden" padding="lg">
    <BaseLoadingOverlay :show="loading" :label="loadingLabel" />
    <div
      :class="['table-scroll min-h-0 overflow-auto', scrollClass]"
      :aria-busy="loading"
    >
      <table class="base-table min-w-full w-max border-separate border-spacing-0 text-left text-sm text-(--ui-text-soft)">
        <thead class="text-xs uppercase tracking-[0.16em] text-(--ui-text-muted)">
          <tr>
            <slot name="head" />
          </tr>
        </thead>
        <tbody>
          <slot />
        </tbody>
      </table>
    </div>
  </BaseCard>
</template>

<style scoped>
.table-scroll {
  scrollbar-gutter: stable both-edges;
}

.base-table {
  table-layout: auto;
}

.base-table :deep(thead th) {
  position: sticky;
  top: 0;
  z-index: 11;
  background: var(--ui-surface);
  box-shadow: inset 0 -1px 0 var(--ui-border);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  white-space: nowrap;
}

.base-table :deep(th),
.base-table :deep(td) {
  padding-left: 20px;
  padding-right: 20px;
}

.base-table :deep(td) {
  vertical-align: top;
}

.base-table :deep(tbody tr) {
  transition:
    background-color 180ms ease,
    box-shadow 180ms ease;
}

.base-table :deep(tbody tr:hover) {
  background: color-mix(in srgb, var(--ui-control-hover) 88%, transparent);
}

.base-table :deep(thead th:first-child) {
  border-top-left-radius: 16px;
}

.base-table :deep(thead th:last-child) {
  border-top-right-radius: 16px;
}
</style>
