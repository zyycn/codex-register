<script setup lang="ts">
import { computed, nextTick } from "vue";

import AppIcon from "../AppIcon.vue";

const model = defineModel<string>({ required: true });

const props = withDefaults(defineProps<{
  items: readonly {
    label: string;
    value: string;
    icon?: string;
    disabled?: boolean;
  }[];
  ariaLabel?: string;
  mode?: "tabs" | "selection";
  showIcons?: boolean;
  fluid?: boolean;
}>(), {
  ariaLabel: "视图切换",
  mode: "tabs",
  showIcons: false,
  fluid: false,
});

const activeIndex = computed(() => Math.max(
  0,
  props.items.findIndex(item => item.value === model.value),
));

const segmentWidth = computed(() => {
  const longestLabelUnits = Math.max(...props.items.map(item => Array.from(item.label).reduce(
    (total, character) => total + (/^[\u0000-\u00ff]$/.test(character) ? 0.58 : 1),
    0,
  )), 1);
  const iconSpace = props.showIcons ? 20 : 0;
  return Math.min(176, Math.max(88, Math.ceil(longestLabelUnits * 14 + 32 + iconSpace)));
});

const trackStyle = computed(() => ({
  gridTemplateColumns: props.fluid
    ? `repeat(${Math.max(1, props.items.length)}, minmax(0, 1fr))`
    : `repeat(${Math.max(1, props.items.length)}, ${segmentWidth.value}px)`,
}));

const indicatorStyle = computed(() => props.fluid
  ? {
      width: `${100 / Math.max(1, props.items.length)}%`,
      transform: `translateX(${activeIndex.value * 100}%)`,
    }
  : {
      width: `${segmentWidth.value}px`,
      transform: `translateX(${activeIndex.value * segmentWidth.value}px)`,
    });

function handleKeydown(event: KeyboardEvent, index: number): void {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
    return;
  }
  const enabledIndices = props.items
    .map((item, itemIndex) => item.disabled ? -1 : itemIndex)
    .filter(itemIndex => itemIndex >= 0);
  if (enabledIndices.length === 0) {
    return;
  }
  event.preventDefault();
  const currentPosition = Math.max(0, enabledIndices.indexOf(index));
  const nextPosition = event.key === "Home"
    ? 0
    : event.key === "End"
      ? enabledIndices.length - 1
      : event.key === "ArrowRight"
        ? (currentPosition + 1) % enabledIndices.length
        : (currentPosition - 1 + enabledIndices.length) % enabledIndices.length;
  const nextIndex = enabledIndices[nextPosition];
  const nextItem = props.items[nextIndex];
  if (!nextItem) {
    return;
  }
  model.value = nextItem.value;
  void nextTick(() => {
    const group = (event.currentTarget as HTMLElement).parentElement;
    group?.querySelectorAll<HTMLButtonElement>("[data-segment]")[nextIndex]?.focus();
  });
}
</script>

<template>
  <div
    class="-m-2 max-w-[calc(100%+1rem)] min-w-0 overflow-x-auto p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    :class="props.fluid ? 'w-[calc(100%+1rem)]' : ''"
    :role="props.mode === 'tabs' ? 'tablist' : 'group'"
    :aria-label="props.ariaLabel"
  >
    <div
      class="relative rounded-(--ui-radius-md) bg-control-active p-1 shadow-ui-segment-track"
      :class="props.fluid ? 'grid w-full' : 'inline-grid'"
      :style="trackStyle"
    >
      <span
        class="pointer-events-none absolute top-1 bottom-1 left-1 z-0 rounded-[calc(var(--ui-radius-md)-4px)] bg-surface shadow-ui-segment transition-[transform,box-shadow] duration-(--ui-duration-normal) ease-(--ui-ease-standard) motion-reduce:transition-none"
        :style="indicatorStyle"
        aria-hidden="true"
      />
      <button
        v-for="(item, index) in props.items"
        :key="item.value"
        type="button"
        :role="props.mode === 'tabs' ? 'tab' : undefined"
        data-segment
        class="relative z-1 inline-flex min-h-8.5 min-w-0 cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-[calc(var(--ui-radius-md)-4px)] bg-transparent px-3 py-1.5 text-[13px] font-semibold text-ellipsis whitespace-nowrap shadow-none transition-colors duration-150 active:text-primary disabled:cursor-not-allowed disabled:opacity-50"
        :class="model === item.value ? 'text-foreground' : 'text-foreground-muted hover:text-foreground'"
        :aria-selected="props.mode === 'tabs' ? model === item.value : undefined"
        :aria-pressed="props.mode === 'selection' ? model === item.value : undefined"
        :disabled="item.disabled"
        :tabindex="model === item.value ? 0 : -1"
        @click="model = item.value"
        @keydown="handleKeydown($event, index)"
      >
        <AppIcon v-if="props.showIcons && item.icon" :name="item.icon" :size="15" aria-hidden="true" />
        {{ item.label }}
      </button>
    </div>
  </div>
</template>
