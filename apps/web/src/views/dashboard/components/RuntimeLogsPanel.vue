<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import { formatChinaTime } from "@/lib/datetime";
import { logMessageClass } from "../display";
import type { RuntimeLogEntry, RuntimeLogFilter } from "../types";

defineProps<{
  logs: RuntimeLogEntry[];
  logFilter: RuntimeLogFilter;
}>();

const emit = defineEmits<{
  "update:logFilter": [RuntimeLogFilter];
}>();
</script>

<template>
  <div class="order-3 flex min-h-0 flex-col gap-2 md:order-0 md:flex-1 md:gap-2 md:overflow-hidden">
    <div class="flex flex-wrap items-center justify-between gap-2 text-sm text-(--ui-text-muted)">
      <div class="flex items-center gap-2">
        <AppIcon name="icon-[mdi--console-line]" :size="16" />
        <span>运行日志</span>
      </div>
      <div class="flex flex-wrap gap-2">
        <BaseButton variant="outline" size="sm" :active="logFilter === 'all'" @click="emit('update:logFilter', 'all')">全部</BaseButton>
        <BaseButton variant="outline" size="sm" :active="logFilter === 'success'" @click="emit('update:logFilter', 'success')">成功</BaseButton>
        <BaseButton variant="outline" size="sm" :active="logFilter === 'warn'" @click="emit('update:logFilter', 'warn')">警告</BaseButton>
        <BaseButton variant="outline" size="sm" :active="logFilter === 'error'" @click="emit('update:logFilter', 'error')">错误</BaseButton>
      </div>
    </div>
    <BaseCard class="flex min-h-56 max-h-[40dvh] flex-col overflow-hidden md:min-h-0 md:max-h-none md:flex-1" padding="sm">
      <div
        v-if="logs.length === 0"
        class="flex min-h-40 flex-1 items-center justify-center py-8 text-center text-sm text-(--ui-text-faint) md:min-h-0 md:py-0"
      >
        暂无日志
      </div>
      <div v-else class="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        <div
          v-for="entry in logs"
          :key="entry.timestamp + entry.message"
          class="flex items-start gap-3 rounded-(--ui-radius-md) bg-(--ui-control) px-2.5 py-2 text-[11px] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
        >
          <span>{{ entry.displayEmoji || entry.emoji || "•" }}</span>
          <div class="flex-1 space-y-1">
            <div :class="logMessageClass(entry.displayLevel || entry.level)">{{ entry.displayMessage || entry.message }}</div>
            <div v-if="entry.displayDetail" class="text-(--ui-text-muted)">{{ entry.displayDetail }}</div>
            <div class="text-(--ui-text-faint)">{{ formatChinaTime(entry.timestamp) }}</div>
          </div>
        </div>
      </div>
    </BaseCard>
  </div>
</template>
