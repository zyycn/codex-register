<script setup lang="ts">
import { shallowRef, watch } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppSection from "@/components/page/AppSection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import type { RuntimeRun } from "../types";
import RuntimePreviewImage from "./RuntimePreviewImage.vue";

const props = defineProps<{
  previews: RuntimeRun[];
  previewOpen: boolean;
  activePreview: RuntimeRun | null;
  previewImageUrl: (run: RuntimeRun) => string;
  ensureTakeoverReady: () => Promise<boolean>;
  takeoverPending: boolean;
}>();

const emit = defineEmits<{
  openPreview: [RuntimeRun];
  closePreview: [];
}>();

const controlMode = shallowRef(false);
const livePreviewMode = shallowRef(false);
const takeoverUrl = "/takeover/codex-takeover.html?path=takeover/websockify";
const livePreviewUrl = "/takeover/codex-takeover.html?path=takeover/websockify&viewOnly=true";

async function openMonitor(preview: RuntimeRun): Promise<void> {
  controlMode.value = false;
  livePreviewMode.value = false;
  emit("openPreview", preview);
  if (await props.ensureTakeoverReady()) {
    livePreviewMode.value = true;
  }
}

async function openTakeover(preview: RuntimeRun): Promise<void> {
  if (props.takeoverPending) {
    return;
  }
  if (!(await props.ensureTakeoverReady())) {
    return;
  }
  livePreviewMode.value = false;
  controlMode.value = true;
  emit("openPreview", preview);
}

async function openTakeoverWindow(): Promise<void> {
  if (props.takeoverPending) {
    return;
  }
  if (!(await props.ensureTakeoverReady())) {
    return;
  }
  window.open(takeoverUrl, "_blank", "noopener,noreferrer");
}

function closeDialog(): void {
  controlMode.value = false;
  livePreviewMode.value = false;
  emit("closePreview");
}

watch(
  () => props.previewOpen,
  (open) => {
    if (!open) {
      controlMode.value = false;
      livePreviewMode.value = false;
    }
  },
);
</script>

<template>
  <AppSection
    class="flex min-h-0 flex-col xl:h-full"
    title="浏览器画面"
    description="查看实时画面，必要时切换为人工接管。"
    icon="icon-[mdi--monitor-eye]"
    padding="none"
    body-class="min-h-0 flex-1"
    :stack-actions-on-mobile="false"
  >
    <template #actions>
      <AppStatusBadge :tone="props.previews.length ? 'success' : 'neutral'" dot mono>
        {{ props.previews.length }} 路
      </AppStatusBadge>
    </template>

    <div
      v-if="props.previews.length"
      class="grid h-full min-h-0 gap-2 p-3"
      :class="props.previews.length === 1 ? 'grid-cols-1' : 'sm:grid-cols-2'"
    >
      <article
        v-for="preview in props.previews"
        :key="preview.id"
        class="group relative min-h-64 overflow-hidden rounded-(--ui-radius-md) bg-[#0a0d12] sm:min-h-72 xl:h-full xl:min-h-0"
      >
        <button
          type="button"
          class="absolute inset-0 block h-full w-full cursor-zoom-in overflow-hidden text-left focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-(--ui-primary-start)"
          :aria-label="`放大查看 ${preview.email || preview.id} 的浏览器画面`"
          @click="openMonitor(preview)"
        >
          <RuntimePreviewImage
            :src="props.previewImageUrl(preview)"
            image-class="block h-full w-full object-cover object-[center_10%]"
            :alt="`${preview.email || preview.id} 的浏览器实时预览`"
          />
        </button>

        <div class="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 via-black/50 to-transparent px-3 pb-3 pt-12 text-white">
          <div class="flex items-end justify-between gap-3">
            <div class="min-w-0">
              <div class="truncate text-xs font-medium" :title="preview.email || preview.id">
                {{ preview.email || preview.id }}
              </div>
            </div>
            <BaseButton
              variant="primary"
              size="sm"
              class="pointer-events-auto min-h-8 w-auto shrink-0 px-2.5 text-xs"
              :loading="props.takeoverPending"
              @click.stop="openTakeover(preview)"
            >
              <AppIcon name="icon-[mdi--cursor-default-click-outline]" :size="14" aria-hidden="true" />
              接管
            </BaseButton>
          </div>
        </div>
      </article>
    </div>

    <AppEmptyState
      v-else
      compact
      class="h-full min-h-64"
      icon="icon-[mdi--monitor-off]"
      title="当前没有浏览器画面"
      description="任务进入网页阶段后，实时画面会自动显示。"
    />

    <BaseDialog
      :open="props.previewOpen && Boolean(props.activePreview) && !controlMode"
      title="浏览器画面监控"
      :description="props.activePreview ? `账号/邮箱：${props.activePreview.email || '-'}` : ''"
      max-width-class="max-w-6xl"
      @close="closeDialog"
    >
      <template #actions>
        <div class="flex items-center gap-2">
          <BaseButton
            variant="primary"
            size="sm"
            class="w-auto whitespace-nowrap"
            :disabled="!props.activePreview"
            :loading="props.takeoverPending"
            @click="props.activePreview && openTakeover(props.activePreview)"
          >
            接管浏览器
          </BaseButton>
          <BaseButton
            variant="outline"
            size="sm"
            class="w-auto whitespace-nowrap"
            :disabled="props.takeoverPending"
            @click="openTakeoverWindow"
          >
            新窗口打开
          </BaseButton>
        </div>
      </template>
      <div
        v-if="props.activePreview"
        class="h-[70vh] w-full overflow-hidden rounded-xl bg-black"
      >
        <iframe
          v-if="livePreviewMode"
          :src="livePreviewUrl"
          class="block h-full w-full border-0"
          title="浏览器实时画面"
        />
        <RuntimePreviewImage
          v-else
          :src="props.previewImageUrl(props.activePreview)"
          image-class="block h-full w-full object-contain"
          :alt="`${props.activePreview.email || props.activePreview.id} 的浏览器放大预览`"
        />
      </div>
    </BaseDialog>

    <Teleport to="body">
      <div
        v-if="props.previewOpen && props.activePreview && controlMode"
        class="fixed inset-0 z-70 bg-black"
      >
        <div class="relative h-full overflow-hidden bg-black">
          <div class="pointer-events-none absolute right-3 top-[calc(env(safe-area-inset-top,0px)+0.75rem)] z-10">
            <div class="pointer-events-auto flex flex-wrap items-center justify-end gap-2 rounded-xl bg-black/70 p-2 text-white shadow-ui-float backdrop-blur-xl">
              <BaseButton
                variant="outline"
                size="sm"
                class="w-auto whitespace-nowrap bg-white/10 text-white shadow-[4px_4px_9px_rgba(0,0,0,0.35),-3px_-3px_8px_rgba(255,255,255,0.12)] hover:bg-white/15"
                @click="controlMode = false"
              >
                返回监看
              </BaseButton>
              <BaseButton
                variant="outline"
                size="sm"
                class="w-auto whitespace-nowrap bg-white/10 text-white shadow-[4px_4px_9px_rgba(0,0,0,0.35),-3px_-3px_8px_rgba(255,255,255,0.12)] hover:bg-white/15"
                :disabled="props.takeoverPending"
                @click="openTakeoverWindow"
              >
                新窗口打开
              </BaseButton>
              <button
                class="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/15"
                type="button"
                aria-label="关闭浏览器接管"
                @click="closeDialog"
              >
                <AppIcon name="icon-[mdi--close]" :size="16" aria-hidden="true" />
              </button>
            </div>
          </div>

          <iframe
            :src="takeoverUrl"
            class="block h-full w-full border-0"
            title="浏览器人工接管"
          />
        </div>
      </div>
    </Teleport>
  </AppSection>
</template>
