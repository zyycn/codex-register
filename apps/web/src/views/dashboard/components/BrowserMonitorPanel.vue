<script setup lang="ts">
import { shallowRef, watch } from "vue";
import AppIcon from "@/components/AppIcon.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import type { RuntimeRun } from "../types";

const props = defineProps<{
  previews: RuntimeRun[];
  previewOpen: boolean;
  activePreview: RuntimeRun | null;
  previewStreamUrl: (run: RuntimeRun) => string;
  ensureTakeoverReady: () => Promise<boolean>;
  takeoverPending: boolean;
}>();

const emit = defineEmits<{
  openPreview: [RuntimeRun];
  closePreview: [];
}>();

const controlMode = shallowRef(false);
const takeoverUrl = "/takeover/codex-takeover.html?path=takeover/websockify";

function openMonitor(preview: RuntimeRun): void {
  controlMode.value = false;
  emit("openPreview", preview);
}

async function openTakeover(preview: RuntimeRun): Promise<void> {
  if (props.takeoverPending) {
    return;
  }
  if (!(await props.ensureTakeoverReady())) {
    return;
  }
  controlMode.value = true;
  emit("openPreview", preview);
}

async function openTakeoverWindow(): Promise<void> {
  if (props.takeoverPending) {
    return;
  }
  await props.ensureTakeoverReady();
  window.open(takeoverUrl, "_blank", "noopener,noreferrer");
}

function closeDialog(): void {
  controlMode.value = false;
  emit("closePreview");
}

watch(
  () => props.previewOpen,
  (open) => {
    if (!open) {
      controlMode.value = false;
    }
  },
);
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
            ? 'flex min-h-0'
            : 'grid min-h-0 auto-rows-fr gap-2 sm:grid-cols-2 xl:grid-cols-4'
          : 'relative flex flex-col'
      "
    >
      <template v-if="previews.length">
        <div
          v-for="preview in previews"
          :key="preview.id"
          :class="
            previews.length === 1
              ? 'flex h-full min-h-0 w-[min(100%,26rem)] flex-col overflow-hidden rounded-(--ui-radius-md) ui-control-sunken'
              : 'flex h-full min-h-0 flex-col overflow-hidden rounded-(--ui-radius-md) ui-control-sunken'
          "
        >
          <div class="relative flex-1 overflow-hidden rounded-[inherit] p-1">
            <img
              :src="previewStreamUrl(preview)"
              class="block h-full w-full cursor-pointer rounded-[calc(var(--ui-radius-md)-2px)] object-cover object-[center_10%]"
              alt="preview"
              @click="openMonitor(preview)"
            />
            <div class="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/50 via-black/20 to-transparent px-2 py-1">
              <div class="flex items-center justify-between gap-2">
                <div class="truncate text-[11px] leading-none text-(--ui-text-soft)">账号/邮箱: {{ preview.email }}</div>
                <BaseButton
                  variant="outline"
                  size="sm"
                  class="h-6 min-h-0 w-auto whitespace-nowrap px-2 text-[10px]"
                  :loading="takeoverPending"
                  @click.stop="openTakeover(preview)"
                >
                  {{ takeoverPending ? "接管启动中" : "接管" }}
                </BaseButton>
              </div>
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
      :open="previewOpen && Boolean(activePreview) && !controlMode"
      title="浏览器画面监控"
      :description="activePreview ? `账号/邮箱: ${activePreview.email || '-'}` : ''"
      max-width-class="max-w-6xl"
      @close="closeDialog"
    >
      <template #actions>
        <div class="flex items-center gap-2">
          <BaseButton
            variant="primary"
            size="sm"
            class="w-auto whitespace-nowrap"
            :disabled="!activePreview"
            :loading="takeoverPending"
            @click="activePreview && openTakeover(activePreview)"
          >
            {{ takeoverPending ? "接管启动中" : "接管" }}
          </BaseButton>
          <BaseButton
            variant="outline"
            size="sm"
            class="w-auto whitespace-nowrap"
            :loading="takeoverPending"
            @click="openTakeoverWindow"
          >
            新窗口打开
          </BaseButton>
        </div>
      </template>
      <div
        v-if="activePreview"
        class="h-[70vh] w-full overflow-hidden rounded-(--ui-radius-md) bg-(--ui-control)"
      >
        <img
          :src="previewStreamUrl(activePreview)"
          class="h-full w-full rounded-[inherit] object-contain"
          alt="preview-large"
        />
      </div>
    </BaseDialog>

    <Teleport to="body">
      <div
        v-if="previewOpen && activePreview && controlMode"
        class="fixed inset-0 z-70 bg-black/72 backdrop-blur-[2px]"
      >
        <div class="relative h-full overflow-hidden bg-black">
          <div class="pointer-events-none absolute right-3 top-3 z-10">
            <div class="pointer-events-auto flex items-center gap-2 rounded-[18px] bg-white/92 px-2 py-2 shadow-[0_10px_30px_rgba(15,23,42,0.18)]">
              <BaseButton
                variant="ghost"
                size="sm"
                class="w-auto whitespace-nowrap"
                @click="controlMode = false"
              >
                返回监看
              </BaseButton>
              <BaseButton
                variant="outline"
                size="sm"
                class="w-auto whitespace-nowrap"
                :loading="takeoverPending"
                @click="openTakeoverWindow"
              >
                新窗口打开
              </BaseButton>
              <button
                class="inline-flex h-9 w-9 items-center justify-center rounded-[14px] bg-(--ui-control) text-(--ui-text-soft) shadow-(--ui-shadow-soft) transition hover:bg-(--ui-control-hover)"
                type="button"
                aria-label="关闭"
                @click="closeDialog"
              >
                <AppIcon name="icon-[mdi--close]" :size="16" />
              </button>
            </div>
          </div>

          <div class="h-full w-full overflow-hidden bg-black">
            <iframe
              :src="takeoverUrl"
              class="block h-full w-full border-0"
              title="browser-takeover"
            />
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
