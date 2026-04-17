<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";

defineProps<{
  browserStatus: string;
  activeRuntimeCount: number;
  previewCount: number;
  successCount: number;
}>();
</script>

<template>
  <section class="rounded-(--ui-radius-md) ui-control-sunken px-3 py-2">
    <div class="flex items-center gap-2 text-xs text-(--ui-text-muted)">
      <AppIcon name="icon-[mdi--view-dashboard-outline]" :size="14" />
      <span>运行摘要</span>
    </div>
    <div class="mt-2 grid grid-cols-2 gap-2">
      <div class="rounded-(--ui-radius-md) bg-(--ui-control) px-3 py-2">
        <div class="flex items-center gap-2 text-[11px] text-(--ui-text-muted)">
          <span class="h-2 w-2 rounded-full bg-(--ui-success)"></span>
          <span>浏览器</span>
        </div>
        <div class="mt-1 text-sm font-semibold text-(--ui-text)">{{ browserStatus }}</div>
      </div>
      <div class="rounded-(--ui-radius-md) bg-(--ui-control) px-3 py-2">
        <div class="flex items-center gap-2 text-[11px] text-(--ui-text-muted)">
          <span class="h-2 w-2 rounded-full bg-(--ui-primary-end)"></span>
          <span>活跃运行</span>
        </div>
        <div class="mt-1 text-sm font-semibold text-(--ui-text)">{{ activeRuntimeCount }}</div>
      </div>
      <div class="rounded-(--ui-radius-md) bg-(--ui-control) px-3 py-2">
        <div class="flex items-center gap-2 text-[11px] text-(--ui-text-muted)">
          <span class="h-2 w-2 rounded-full bg-(--ui-info)"></span>
          <span>实时画面</span>
        </div>
        <div class="mt-1 text-sm font-semibold text-(--ui-text)">{{ previewCount }}</div>
      </div>
      <div class="rounded-(--ui-radius-md) bg-(--ui-control) px-3 py-2">
        <div class="flex items-center gap-2 text-[11px] text-(--ui-text-muted)">
          <span class="h-2 w-2 rounded-full bg-(--ui-warning)"></span>
          <span>成功数量</span>
        </div>
        <div class="mt-1 text-sm font-semibold text-(--ui-text)">{{ successCount }}</div>
      </div>
    </div>
  </section>
</template>
