<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

interface BaseSelectOption {
  label: string;
  value: string;
  disabled?: boolean;
}

const model = defineModel<string>({ default: "" });

const props = withDefaults(
  defineProps<{
    options: BaseSelectOption[];
    size?: "sm" | "md";
    searchable?: boolean;
    searchPlaceholder?: string;
    disabled?: boolean;
  }>(),
  {
    size: "sm",
    searchable: false,
    searchPlaceholder: "搜索...",
    disabled: false,
  },
);

const rootRef = ref<HTMLDivElement | null>(null);
const open = shallowRef(false);
const placement = shallowRef<"top" | "bottom">("bottom");
const maxMenuHeight = shallowRef("16rem");
const searchQuery = shallowRef("");

const sizeClass = computed(() =>
  props.size === "md"
    ? "px-3 py-1.5 text-sm"
    : "px-3 py-1.5 text-xs",
);

const shellClass = computed(
  () =>
    `flex min-h-9 w-full items-center justify-between gap-3 rounded-(--ui-radius-sm) ui-control-input ${sizeClass.value} text-(--ui-text) outline-hidden disabled:cursor-not-allowed disabled:opacity-60`,
);

const selectedLabel = computed(() => {
  return props.options.find((option) => option.value === model.value)?.label || model.value;
});

const filteredOptions = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!props.searchable || !query) {
    return props.options;
  }
  return props.options.filter((option) => {
    const searchable = `${option.label} ${option.value}`.toLowerCase();
    return searchable.includes(query);
  });
});

const selectOption = (value: string) => {
  const option = props.options.find(item => item.value === value);
  if (option?.disabled) {
    return;
  }
  model.value = value;
  open.value = false;
  searchQuery.value = "";
};

const toggleOpen = () => {
  if (props.disabled) {
    return;
  }
  open.value = !open.value;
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
  const searchHeight = props.searchable ? 48 : 0;
  const estimatedMenuHeight = Math.max(144, Math.min(320, filteredOptions.value.length * 40 + searchHeight + 8));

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
    return;
  }
  searchQuery.value = "";
});
</script>

<template>
  <div ref="rootRef" class="relative">
    <button type="button" :class="shellClass" :disabled="props.disabled" @click="toggleOpen">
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
        placement === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2',
      ]"
      :style="{ maxHeight: maxMenuHeight }"
    >
      <div v-if="props.searchable" class="sticky top-0 z-10 bg-(--ui-surface-soft) p-1">
        <input
          v-model="searchQuery"
          type="search"
          class="w-full rounded-(--ui-radius-sm) bg-(--ui-control) px-3 py-2 text-xs text-(--ui-text) outline-hidden shadow-(--ui-shadow-inset) placeholder:text-(--ui-text-faint)"
          :placeholder="props.searchPlaceholder"
          @click.stop
          @keydown.stop
        />
      </div>
      <button
        v-for="option in filteredOptions"
        :key="option.value"
        type="button"
        class="flex w-full items-center justify-between gap-3 rounded-(--ui-radius-sm) px-3 py-2 text-left text-xs text-(--ui-text-soft) transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 enabled:hover:bg-(--ui-control-hover) enabled:hover:text-(--ui-text)"
        :class="option.value === model ? 'text-(--ui-text)' : ''"
        :disabled="option.disabled"
        @click="selectOption(option.value)"
      >
        <span class="min-w-0 truncate">{{ option.label }}</span>
        <span v-if="option.value === model" class="h-1.5 w-1.5 rounded-full bg-(--ui-info)"></span>
      </button>
      <div
        v-if="filteredOptions.length === 0"
        class="px-3 py-4 text-center text-xs text-(--ui-text-faint)"
      >
        没有匹配项
      </div>
    </div>
  </div>
</template>
