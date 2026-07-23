<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  useAttrs,
  useId,
  useTemplateRef,
  watch,
} from "vue";

import BaseScrollbar from "./BaseScrollbar.vue";

defineOptions({ inheritAttrs: false });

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
    size: "md",
    searchable: false,
    searchPlaceholder: "搜索…",
    disabled: false,
  },
);

const attrs = useAttrs();
const instanceId = useId();
const rootRef = useTemplateRef<HTMLDivElement>("root");
const triggerRef = useTemplateRef<HTMLButtonElement>("trigger");
const searchRef = useTemplateRef<HTMLInputElement>("search");
const menuRef = useTemplateRef<HTMLDivElement>("menu");
const open = shallowRef(false);
const placement = shallowRef<"top" | "bottom">("bottom");
const maxMenuHeight = shallowRef("16rem");
const menuStyle = shallowRef<Record<string, string>>({});
const searchQuery = shallowRef("");
const highlightedIndex = shallowRef(-1);

const triggerId = computed(() =>
  typeof attrs.id === "string" && attrs.id ? attrs.id : `${instanceId}-trigger`,
);
const listboxId = `${instanceId}-listbox`;

const triggerAttrs = computed(() => Object.fromEntries(
  Object.entries(attrs).filter(([key]) => !["class", "style", "id", "name"].includes(key)),
));

const fieldName = computed(() => typeof attrs.name === "string" ? attrs.name : "");

const selectedLabel = computed(() =>
  props.options.find(option => option.value === model.value)?.label || model.value,
);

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

const activeOptionId = computed(() =>
  highlightedIndex.value >= 0 ? `${instanceId}-option-${highlightedIndex.value}` : undefined,
);
const optionListMaxHeight = computed(() => props.searchable
  ? `calc(${maxMenuHeight.value} - 3rem)`
  : maxMenuHeight.value);

function optionId(index: number): string {
  return `${instanceId}-option-${index}`;
}

function closeMenu(restoreFocus = false): void {
  open.value = false;
  if (restoreFocus) {
    void nextTick(() => triggerRef.value?.focus());
  }
}

function selectOption(value: string): void {
  const option = props.options.find(item => item.value === value);
  if (option?.disabled) {
    return;
  }
  model.value = value;
  closeMenu(true);
}

function moveHighlight(delta: number): void {
  if (!open.value || filteredOptions.value.length === 0) {
    return;
  }
  const start = highlightedIndex.value >= 0 ? highlightedIndex.value : delta > 0 ? -1 : 0;
  for (let offset = 1; offset <= filteredOptions.value.length; offset += 1) {
    const next = (start + delta * offset + filteredOptions.value.length) % filteredOptions.value.length;
    if (!filteredOptions.value[next]?.disabled) {
      highlightedIndex.value = next;
      return;
    }
  }
}

function selectHighlighted(): void {
  const option = filteredOptions.value[highlightedIndex.value];
  if (option && !option.disabled) {
    selectOption(option.value);
  }
}

function handleSearchKeydown(event: KeyboardEvent): void {
  event.stopPropagation();
  if (event.key === "ArrowDown") {
    event.preventDefault();
    moveHighlight(1);
  }
  else if (event.key === "ArrowUp") {
    event.preventDefault();
    moveHighlight(-1);
  }
  else if (event.key === "Enter") {
    event.preventDefault();
    selectHighlighted();
  }
  else if (event.key === "Escape") {
    event.preventDefault();
    closeMenu(true);
  }
}

function toggleOpen(): void {
  if (props.disabled) {
    return;
  }
  if (open.value) {
    closeMenu();
    return;
  }
  updatePlacement();
  open.value = true;
}

function updatePlacement(): void {
  const root = rootRef.value;
  if (!root) {
    return;
  }
  const rect = root.getBoundingClientRect();
  const viewportHeight = window.innerHeight;
  const viewportWidth = window.innerWidth;
  const viewportPadding = 12;
  const gap = 8;
  const spaceBelow = viewportHeight - rect.bottom - viewportPadding - gap;
  const spaceAbove = rect.top - viewportPadding - gap;
  const searchHeight = props.searchable ? 48 : 0;
  const estimatedMenuHeight = Math.max(144, Math.min(320, filteredOptions.value.length * 40 + searchHeight + 8));

  const width = Math.min(rect.width, viewportWidth - viewportPadding * 2);
  const left = Math.min(
    Math.max(viewportPadding, rect.left),
    viewportWidth - viewportPadding - width,
  );

  if (spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow) {
    placement.value = "top";
    maxMenuHeight.value = `${Math.max(120, Math.min(spaceAbove, estimatedMenuHeight))}px`;
    menuStyle.value = {
      right: "auto",
      bottom: `${viewportHeight - rect.top + gap}px`,
      left: `${left}px`,
      width: `${width}px`,
      maxHeight: maxMenuHeight.value,
    };
    return;
  }

  placement.value = "bottom";
  maxMenuHeight.value = `${Math.max(120, Math.min(spaceBelow, estimatedMenuHeight))}px`;
  menuStyle.value = {
    top: `${rect.bottom + gap}px`,
    right: "auto",
    bottom: "auto",
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: maxMenuHeight.value,
  };
}

function handleOutsideClick(event: MouseEvent): void {
  const root = rootRef.value;
  const menu = menuRef.value;
  const target = event.target as Node;
  if (root && !root.contains(target) && !menu?.contains(target)) {
    closeMenu();
  }
}

function handleViewportChange(): void {
  if (open.value) {
    updatePlacement();
  }
}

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

watch(open, async (value) => {
  if (value) {
    const selectedIndex = filteredOptions.value.findIndex(option => option.value === model.value && !option.disabled);
    highlightedIndex.value = selectedIndex >= 0
      ? selectedIndex
      : filteredOptions.value.findIndex(option => !option.disabled);
    await nextTick();
    updatePlacement();
    if (props.searchable) {
      searchRef.value?.focus();
    }
    return;
  }
  searchQuery.value = "";
  highlightedIndex.value = -1;
});

watch(searchQuery, () => {
  highlightedIndex.value = filteredOptions.value.findIndex(option => !option.disabled);
  void nextTick(updatePlacement);
});

watch(highlightedIndex, async () => {
  await nextTick();
  if (activeOptionId.value) {
    document.getElementById(activeOptionId.value)?.scrollIntoView({ block: "nearest" });
  }
});
</script>

<template>
  <div ref="root" class="relative min-w-0" :class="$attrs.class" :style="$attrs.style">
    <input v-if="fieldName" type="hidden" :name="fieldName" :value="model" />
    <button
      v-bind="triggerAttrs"
      :id="triggerId"
      ref="trigger"
      type="button"
      :role="props.searchable ? undefined : 'combobox'"
      class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-(--ui-radius-sm) bg-control text-foreground shadow-ui-inset outline-none transition-[background-color,box-shadow] duration-150 hover:bg-control-hover focus-visible:bg-surface-raised focus-visible:shadow-ui-input-active disabled:cursor-not-allowed disabled:opacity-55"
      :class="props.size === 'md'
        ? 'h-10 px-3 text-sm'
        : 'h-8.5 px-2.5 text-[13px]'"
      :disabled="props.disabled"
      aria-haspopup="listbox"
      :aria-controls="listboxId"
      :aria-expanded="open"
      :aria-activedescendant="!props.searchable ? activeOptionId : undefined"
      @click="toggleOpen"
      @keydown.down.prevent="open ? moveHighlight(1) : toggleOpen()"
      @keydown.up.prevent="open ? moveHighlight(-1) : toggleOpen()"
      @keydown.enter.prevent="open ? selectHighlighted() : toggleOpen()"
      @keydown.space.prevent="open ? selectHighlighted() : toggleOpen()"
      @keydown.esc.prevent="closeMenu()"
    >
      <span class="min-w-0 flex-1 truncate text-left">{{ selectedLabel }}</span>
      <span class="pointer-events-none flex shrink-0 items-center text-foreground-muted">
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          class="h-4 w-4 fill-current transition-transform duration-150"
          :class="open ? 'rotate-180' : ''"
        >
          <path d="M5.5 7.5 10 12l4.5-4.5 1.4 1.4L10 14.8 4.1 8.9l1.4-1.4Z" />
        </svg>
      </span>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="menu"
        class="fixed z-(--ui-z-popover) flex min-h-0 flex-col overflow-hidden rounded-(--ui-radius-sm) bg-surface-raised p-1 shadow-ui-float"
        :data-placement="placement"
        :style="menuStyle"
      >
        <div v-if="props.searchable" class="relative z-10 shrink-0 bg-surface-raised pb-1">
          <input
            ref="search"
            v-model="searchQuery"
            type="search"
            role="combobox"
            autocomplete="off"
            spellcheck="false"
            aria-label="搜索选项"
            aria-autocomplete="list"
            :aria-controls="listboxId"
            :aria-expanded="open"
            :aria-activedescendant="activeOptionId"
            class="min-h-8.5 w-full rounded-(--ui-radius-xs) bg-control px-2.5 py-1.5 text-foreground shadow-ui-inset outline-none transition-[box-shadow] duration-150 placeholder:text-foreground-faint focus-visible:shadow-ui-input-active"
            :placeholder="props.searchPlaceholder"
            @click.stop
            @keydown="handleSearchKeydown"
          />
        </div>
        <BaseScrollbar
          class="min-h-0"
          :max-height="optionListMaxHeight"
          track-inset="default"
          view-class="pr-2"
        >
          <div
            :id="listboxId"
            role="listbox"
            :aria-labelledby="triggerId"
          >
            <button
              v-for="(option, index) in filteredOptions"
              :id="optionId(index)"
              :key="option.value"
              role="option"
              :aria-selected="option.value === model"
              type="button"
              class="flex min-h-8.5 w-full cursor-pointer items-center justify-between gap-2 rounded-(--ui-radius-xs) bg-transparent px-2.5 py-1.5 text-left text-[13px] text-foreground-soft transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 enabled:hover:bg-control-hover enabled:hover:text-foreground"
              :class="[
                option.value === model ? 'bg-primary-soft font-semibold text-foreground' : '',
                index === highlightedIndex ? 'bg-control-hover text-foreground' : '',
              ]"
              :disabled="option.disabled"
              @mouseenter="highlightedIndex = index"
              @click="selectOption(option.value)"
            >
              <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
              <svg
                v-if="option.value === model"
                viewBox="0 0 20 20"
                aria-hidden="true"
                class="h-4 w-4 shrink-0 fill-current text-primary"
              >
                <path d="m7.9 13.4-3.3-3.3-1.4 1.4 4.7 4.7L17 7l-1.4-1.4z" />
              </svg>
            </button>
            <div v-if="filteredOptions.length === 0" class="grid min-h-20 place-items-center p-3 text-xs text-foreground-muted">
              没有匹配项
            </div>
          </div>
        </BaseScrollbar>
      </div>
    </Teleport>
  </div>
</template>
