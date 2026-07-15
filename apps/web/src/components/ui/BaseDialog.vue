<script setup lang="ts">
import {
  nextTick,
  onMounted,
  onUnmounted,
  useId,
  useTemplateRef,
  watch,
} from "vue";

import AppIcon from "@/components/AppIcon.vue";
import BaseScrollbar from "./BaseScrollbar.vue";

const props = withDefaults(defineProps<{
  open: boolean;
  title?: string;
  description?: string;
  maxWidthClass?: string;
  scrollBody?: boolean;
}>(), {
  title: "",
  description: "",
  maxWidthClass: "max-w-4xl",
  scrollBody: true,
});

const emit = defineEmits<{
  close: [];
}>();

const panel = useTemplateRef<HTMLElement>("panel");
const titleId = useId();
const descriptionId = useId();
let previouslyFocused: HTMLElement | null = null;
let previousBodyOverflow = "";

function close(): void {
  emit("close");
}

function handleBackdropClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) {
    close();
  }
}

function handleKeydown(event: KeyboardEvent): void {
  if (!props.open) {
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    close();
    return;
  }
  if (event.key !== "Tab") {
    return;
  }
  const focusable = focusableElements();
  if (focusable.length === 0) {
    event.preventDefault();
    panel.value?.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  }
  else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

function focusableElements(): HTMLElement[] {
  if (!panel.value) {
    return [];
  }
  const selector = [
    "button:not([disabled])",
    "a[href]",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");
  return Array.from(panel.value.querySelectorAll<HTMLElement>(selector))
    .filter(element => !element.hasAttribute("hidden"));
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      previouslyFocused = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      await nextTick();
      const first = focusableElements()[0];
      if (first) {
        first.focus();
      }
      else {
        panel.value?.focus();
      }
      return;
    }
    document.body.style.overflow = previousBodyOverflow;
    const target = previouslyFocused;
    previouslyFocused = null;
    await nextTick();
    target?.focus();
  },
  { immediate: true },
);

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
});

onUnmounted(() => {
  document.body.style.overflow = previousBodyOverflow;
  window.removeEventListener("keydown", handleKeydown);
});
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200 ease-out"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-150 ease-in"
      leave-to-class="opacity-0"
    >
      <div
        v-if="props.open"
        class="fixed inset-0 z-(--ui-z-dialog) flex items-end justify-center overscroll-contain p-3 [padding-right:max(0.75rem,env(safe-area-inset-right))] [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))] [padding-left:max(0.75rem,env(safe-area-inset-left))] sm:items-center sm:p-4"
        @click="handleBackdropClick"
      >
        <div class="pointer-events-none absolute inset-0 bg-dialog-backdrop backdrop-blur-[3px]" />
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="props.title ? titleId : undefined"
          :aria-describedby="props.description ? descriptionId : undefined"
          tabindex="-1"
          class="relative flex max-h-[min(88dvh,60rem)] min-h-0 w-full flex-col overflow-hidden rounded-(--ui-radius-xl) bg-surface p-4 text-foreground shadow-ui-float outline-none transition-[box-shadow] duration-200"
          :class="props.maxWidthClass"
        >
          <div class="flex items-start justify-between gap-4 pb-3 shadow-[inset_0_-1px_0_var(--ui-divider),inset_0_-2px_0_color-mix(in_srgb,var(--ui-surface-raised)_75%,transparent)]">
            <div class="min-w-0">
              <h2 v-if="props.title" :id="titleId" class="m-0 text-base font-bold tracking-tight text-foreground">
                {{ props.title }}
              </h2>
              <div v-if="props.description" :id="descriptionId" class="mt-1 text-[13px] leading-5 text-foreground-muted">
                {{ props.description }}
              </div>
            </div>
            <div class="flex items-center gap-2">
              <slot name="actions" />
              <button
                class="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-(--ui-radius-sm) bg-control text-foreground-soft shadow-ui-soft transition-[color,background-color,box-shadow] duration-150 hover:bg-control-hover hover:text-foreground hover:shadow-ui-raised active:shadow-ui-pressed"
                type="button"
                aria-label="关闭"
                @click="close"
              >
                <AppIcon name="icon-[mdi--close]" :size="16" aria-hidden="true" />
              </button>
            </div>
          </div>
          <BaseScrollbar v-if="props.scrollBody" class="mt-3 min-h-0 flex-1" track-inset="default" view-class="pr-1">
            <slot />
          </BaseScrollbar>
          <div v-else class="mt-3 min-h-0 flex-1">
            <slot />
          </div>
          <div
            v-if="$slots.footer"
            class="mt-3 pt-3 shadow-[inset_0_1px_0_var(--ui-divider),inset_0_2px_0_color-mix(in_srgb,var(--ui-surface-raised)_75%,transparent)]"
          >
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
