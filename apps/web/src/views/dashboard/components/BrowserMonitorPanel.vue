<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import type { RuntimeRun } from "../types";

defineProps<{
  previews: RuntimeRun[];
  previewOpen: boolean;
  activePreview: RuntimeRun | null;
  previewStreamUrl: (run: RuntimeRun) => string;
}>();

const emit = defineEmits<{
  openPreview: [RuntimeRun];
  closePreview: [];
}>();
</script>

<template>
  <div class="order-2 flex h-48 flex-col gap-1 overflow-visible md:order-0 md:h-60 md:flex-none md:gap-2 md:overflow-hidden">
    <div class="flex items-center gap-2 text-sm text-(--ui-text-muted)">
      <AppIcon name="icon-[mdi--monitor-eye]" :size="16" />
      <span>浏览器画面监控</span>
    </div>
    <div
      class="flex h-48 min-h-0 md:flex-1"
      :class="
        previews.length
          ? previews.length === 1
            ? 'grid gap-2 justify-items-start content-start'
            : 'grid gap-2 sm:grid-cols-2 xl:grid-cols-4 content-start'
          : 'relative flex flex-col'
      "
    >
      <template v-if="previews.length">
        <div
          v-for="preview in previews"
          :key="preview.id"
          :class="
            previews.length === 1
              ? 'flex h-full w-[min(100%,26rem)] flex-col overflow-hidden rounded-(--ui-radius-md) ui-control-sunken'
              : 'flex h-full flex-col overflow-hidden rounded-(--ui-radius-md) ui-control-sunken'
          "
        >
          <div class="relative h-full overflow-hidden rounded-[inherit] p-1">
            <img
              :src="previewStreamUrl(preview)"
              class="block h-full w-full cursor-pointer rounded-[calc(var(--ui-radius-md)-2px)] object-cover object-[center_10%]"
              alt="preview"
              @click="emit('openPreview', preview)"
            />
            <div class="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/50 via-black/20 to-transparent px-2 py-1">
              <div class="truncate text-[11px] leading-none text-(--ui-text-soft)">账号/邮箱: {{ preview.email }}</div>
            </div>
          </div>
        </div>
      </template>
      <div
        v-else
        class="flex h-48 items-center justify-center rounded-(--ui-radius-md) ui-control-sunken px-4 text-center text-sm text-(--ui-text-faint) md:min-h-44 md:flex-1"
      >
        暂无实时画面
      </div>
    </div>
    <BaseDialog
      :open="previewOpen && Boolean(activePreview)"
      title="浏览器画面监控"
      :description="activePreview ? `账号/邮箱: ${activePreview.email || '-'}` : ''"
      max-width-class="max-w-6xl"
      @close="emit('closePreview')"
    >
      <div v-if="activePreview" class="h-[70vh] w-full rounded-(--ui-radius-md) bg-(--ui-control)">
        <img
          :src="previewStreamUrl(activePreview)"
          class="h-full w-full rounded-[inherit] object-contain"
          alt="preview-large"
        />
      </div>
    </BaseDialog>
  </div>
</template>
