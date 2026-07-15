<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";

import AppIcon from "../AppIcon.vue";

const props = withDefaults(defineProps<{
  items: readonly {
    label: string;
    to: string;
    icon: string;
    description?: string;
  }[];
  ariaLabel?: string;
  showIcons?: boolean;
}>(), {
  ariaLabel: "工作区导航",
  showIcons: false,
});

const route = useRoute();
const navRef = useTemplateRef<HTMLElement>("nav");

function isActive(item: { to: string }): boolean {
  return route.path === item.to || route.path.startsWith(`${item.to}/`);
}

const activeLabel = computed(() =>
  props.items.find(item => isActive(item))?.label ?? "",
);

const activeIndex = computed(() => Math.max(0, props.items.findIndex(item => isActive(item))));

const segmentWidth = computed(() => {
  const longestLabelUnits = Math.max(...props.items.map(item => Array.from(item.label).reduce(
    (total, character) => total + (/^[\u0000-\u00ff]$/.test(character) ? 0.58 : 1),
    0,
  )), 1);
  const iconSpace = props.showIcons ? 20 : 0;
  return Math.min(176, Math.max(88, Math.ceil(longestLabelUnits * 14 + 32 + iconSpace)));
});

const trackStyle = computed(() => ({
  gridTemplateColumns: `repeat(${Math.max(1, props.items.length)}, ${segmentWidth.value}px)`,
}));

const indicatorStyle = computed(() => ({
  width: `${segmentWidth.value}px`,
  transform: `translateX(${activeIndex.value * segmentWidth.value}px)`,
}));

watch(
  activeIndex,
  async (index) => {
    await nextTick();
    const nav = navRef.value;
    if (!nav || nav.scrollWidth <= nav.clientWidth) {
      return;
    }
    const itemCenter = 4 + index * segmentWidth.value + segmentWidth.value / 2;
    nav.scrollLeft = Math.max(0, itemCenter - nav.clientWidth / 2);
  },
  { immediate: true, flush: "post" },
);
</script>

<template>
  <nav
    ref="nav"
    class="max-w-full min-w-0 overflow-x-auto"
    :aria-label="props.ariaLabel"
  >
    <div
      class="relative inline-grid rounded-(--ui-radius-md) bg-control-active p-1 shadow-ui-segment-track"
      :style="trackStyle"
      role="list"
    >
      <span
        class="pointer-events-none absolute top-1 bottom-1 left-1 z-0 rounded-[calc(var(--ui-radius-md)-4px)] bg-surface shadow-ui-segment transition-[transform,box-shadow] duration-(--ui-duration-normal) ease-(--ui-ease-standard) motion-reduce:transition-none"
        :style="indicatorStyle"
        aria-hidden="true"
      />
      <RouterLink
        v-for="item in props.items"
        :key="item.to"
        :to="item.to"
        class="relative z-1 inline-flex min-h-8.5 items-center justify-center gap-1.5 rounded-[calc(var(--ui-radius-md)-4px)] bg-transparent px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap shadow-none transition-colors duration-150 active:text-primary"
        :class="isActive(item) ? 'text-foreground' : 'text-foreground-muted hover:text-foreground'"
        :aria-current="isActive(item) ? 'page' : undefined"
        role="listitem"
      >
        <AppIcon v-if="props.showIcons" :name="item.icon" :size="15" aria-hidden="true" />
        <span class="max-w-38 overflow-hidden text-ellipsis sm:max-w-none">{{ item.label }}</span>
      </RouterLink>
    </div>
    <span class="sr-only" aria-live="polite">当前：{{ activeLabel }}</span>
  </nav>
</template>
