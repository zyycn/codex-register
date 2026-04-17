<script setup lang="ts">
import { onUnmounted, watch } from "vue";
import AppIcon from "@/components/AppIcon.vue";
import BaseCard from "./BaseCard.vue";

const props = withDefaults(defineProps<{
  open: boolean;
  title?: string;
  description?: string;
  maxWidthClass?: string;
}>(), {
  title: "",
  description: "",
  maxWidthClass: "max-w-4xl",
});

const emit = defineEmits<{
  close: [];
}>();

function close(): void {
  emit("close");
}

function handleBackdropClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) {
    close();
  }
}

function handleKeydown(event: KeyboardEvent): void {
  if (props.open && event.key === "Escape") {
    close();
  }
}

watch(
  () => props.open,
  (open) => {
    document.body.style.overflow = open ? "hidden" : "";
  },
  { immediate: true },
);

window.addEventListener("keydown", handleKeydown);

onUnmounted(() => {
  document.body.style.overflow = "";
  window.removeEventListener("keydown", handleKeydown);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-60 flex items-center justify-center p-4"
      @click="handleBackdropClick"
    >
      <div class="absolute inset-0 bg-[color-mix(in_srgb,var(--ui-page-bg)_72%,black)]/70 backdrop-blur-[2px]" />
      <BaseCard
        class="relative flex max-h-[min(88dvh,60rem)] min-h-0 w-full flex-col overflow-hidden"
        :class="maxWidthClass"
        padding="md"
      >
        <div class="flex items-start justify-between gap-4 border-b border-(--ui-border) pb-3">
          <div class="min-w-0">
            <div v-if="title" class="text-base font-semibold text-(--ui-text)">
              {{ title }}
            </div>
            <div v-if="description" class="mt-1 text-sm text-(--ui-text-muted)">
              {{ description }}
            </div>
          </div>
          <div class="flex items-center gap-2">
            <slot name="actions" />
            <button
              class="inline-flex h-9 w-9 items-center justify-center rounded-[14px] bg-(--ui-control) text-(--ui-text-soft) shadow-(--ui-shadow-soft) transition hover:bg-(--ui-control-hover)"
              type="button"
              aria-label="关闭"
              @click="close"
            >
              <AppIcon name="icon-[mdi--close]" :size="16" />
            </button>
          </div>
        </div>
        <div class="mt-3 min-h-0 flex-1 overflow-y-auto">
          <slot />
        </div>
      </BaseCard>
    </div>
  </Teleport>
</template>
