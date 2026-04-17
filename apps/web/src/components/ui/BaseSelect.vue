<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const model = defineModel<string>({ default: "" });

const props = withDefaults(
  defineProps<{
    options: Array<{ label: string; value: string }>;
    size?: "sm" | "md";
  }>(),
  {
    size: "sm",
  },
);

const rootRef = ref<HTMLDivElement | null>(null);
const open = ref(false);
const placement = ref<"top" | "bottom">("bottom");
const maxMenuHeight = ref("16rem");

const sizeClass = computed(() =>
  props.size === "md"
    ? "px-3 py-1.5 text-sm"
    : "px-3 py-1.5 text-xs",
);

const shellClass = computed(
  () =>
    `flex min-h-9 w-full items-center justify-between gap-3 rounded-(--ui-radius-sm) ui-control-input ${sizeClass.value} text-(--ui-text) outline-none`,
);

const selectedLabel = computed(() => {
  return props.options.find((option) => option.value === model.value)?.label || "";
});

const selectOption = (value: string) => {
  model.value = value;
  open.value = false;
};

const updatePlacement = () => {
  const root = rootRef.value;
  if (!root) {
    return;
  }
  const rect = root.getBoundingClientRect();
  const viewportHeight = window.innerHeight;
  const viewportPadding = 12;
  const gap = 8;
  const spaceBelow = viewportHeight - rect.bottom - viewportPadding - gap;
  const spaceAbove = rect.top - viewportPadding - gap;
  const estimatedMenuHeight = Math.max(144, Math.min(256, props.options.length * 40 + 8));

  if (spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow) {
    placement.value = "top";
    maxMenuHeight.value = `${Math.max(120, Math.min(spaceAbove, estimatedMenuHeight))}px`;
    return;
  }

  placement.value = "bottom";
  maxMenuHeight.value = `${Math.max(120, Math.min(spaceBelow, estimatedMenuHeight))}px`;
};

const handleOutsideClick = (event: MouseEvent) => {
  const root = rootRef.value;
  if (!root) {
    return;
  }
  if (!root.contains(event.target as Node)) {
    open.value = false;
  }
};

const handleViewportChange = () => {
  if (open.value) {
    updatePlacement();
  }
};

onMounted(() => {
  document.addEventListener("click", handleOutsideClick);
  window.addEventListener("resize", handleViewportChange);
  window.addEventListener("scroll", handleViewportChange, true);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", handleOutsideClick);
  window.removeEventListener("resize", handleViewportChange);
  window.removeEventListener("scroll", handleViewportChange, true);
});

watch(open, (value) => {
  if (value) {
    requestAnimationFrame(updatePlacement);
  }
});
</script>

<template>
  <div ref="rootRef" class="relative">
    <button type="button" :class="shellClass" @click="open = !open">
      <span class="min-w-0 flex-1 truncate text-left">{{ selectedLabel }}</span>
      <span class="pointer-events-none flex items-center text-(--ui-text-muted)">
        <svg viewBox="0 0 20 20" aria-hidden="true" class="h-4 w-4 fill-current transition-transform" :class="open ? 'rotate-180' : ''">
          <path d="M5.5 7.5 10 12l4.5-4.5 1.4 1.4L10 14.8 4.1 8.9l1.4-1.4Z" />
        </svg>
      </span>
    </button>

    <div
      v-if="open"
      :class="[
        'absolute left-0 right-0 z-50 overflow-auto rounded-(--ui-radius-sm) bg-(--ui-surface-soft) p-1 shadow-(--ui-shadow-soft)',
        placement === 'bottom' ? 'top-[calc(100%+0.5rem)]' : 'bottom-[calc(100%+0.5rem)]',
      ]"
      :style="{ maxHeight: maxMenuHeight }"
    >
      <button
        v-for="option in props.options"
        :key="option.value"
        type="button"
        class="flex w-full items-center justify-between rounded-(--ui-radius-sm) px-3 py-2 text-left text-xs text-(--ui-text-soft) transition-colors duration-200 hover:bg-(--ui-control-hover) hover:text-(--ui-text)"
        :class="option.value === model ? 'text-(--ui-text)' : ''"
        @click="selectOption(option.value)"
      >
        <span>{{ option.label }}</span>
        <span v-if="option.value === model" class="h-1.5 w-1.5 rounded-full bg-(--ui-info)"></span>
      </button>
    </div>
  </div>
</template>
