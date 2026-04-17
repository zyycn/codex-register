<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";

const props = defineProps<{
  batchCount: number;
  workerConcurrency: number;
  workerIntervalSec: number;
  updatingWorker: boolean;
  runActionPending: boolean;
  hasControllableJobs: boolean;
  pendingRunAction: "start" | "stop" | null;
}>();

const emit = defineEmits<{
  "update:batchCount": [number];
  "update:workerConcurrency": [number];
  "update:workerIntervalSec": [number];
  start: [];
  stop: [];
}>();
</script>

<template>
  <section class="rounded-(--ui-radius-md) ui-control-sunken px-3 py-2">
    <div class="flex items-center gap-2 text-xs text-(--ui-text-muted)">
      <AppIcon name="icon-[mdi--tune-variant]" :size="14" />
      <span>启动参数</span>
    </div>
    <div class="mt-2 grid grid-cols-3 gap-2">
      <div class="rounded-(--ui-radius-md) bg-(--ui-control) px-2.5 py-2">
        <div class="text-[11px] text-(--ui-text-muted)">批量数量</div>
        <BaseInput
          :model-value="props.batchCount"
          type="number"
          size="sm"
          class="mt-1 w-full"
          @update:model-value="emit('update:batchCount', Number($event))"
        />
      </div>
      <div class="rounded-(--ui-radius-md) bg-(--ui-control) px-2.5 py-2">
        <div class="text-[11px] text-(--ui-text-muted)">线程</div>
        <BaseInput
          :model-value="props.workerConcurrency"
          type="number"
          size="sm"
          class="mt-1 w-full"
          @update:model-value="emit('update:workerConcurrency', Number($event))"
        />
      </div>
      <div class="rounded-(--ui-radius-md) bg-(--ui-control) px-2.5 py-2">
        <div class="text-[11px] text-(--ui-text-muted)">间隔(秒)</div>
        <BaseInput
          :model-value="props.workerIntervalSec"
          type="number"
          size="sm"
          class="mt-1 w-full"
          @update:model-value="emit('update:workerIntervalSec', Number($event))"
        />
      </div>
    </div>
    <div class="mt-2 grid grid-cols-3 gap-2">
      <div class="col-span-3 rounded-(--ui-radius-md) bg-(--ui-control) px-2.5 py-2">
        <BaseButton
          v-if="!props.hasControllableJobs"
          variant="primary"
          size="sm"
          class="w-full"
          :disabled="props.updatingWorker || props.runActionPending"
          @click="emit('start')"
        >
          <AppIcon name="icon-[mdi--play-circle-outline]" :size="16" />
          {{ props.pendingRunAction === "start" ? "启动中..." : "开始" }}
        </BaseButton>
        <BaseButton
          v-else
          variant="ghost"
          size="sm"
          class="w-full"
          :disabled="props.updatingWorker || props.runActionPending"
          @click="emit('stop')"
        >
          <AppIcon name="icon-[mdi--stop-circle-outline]" :size="16" />
          {{ props.pendingRunAction === "stop" ? "停止中..." : "停止" }}
        </BaseButton>
      </div>
    </div>
  </section>
</template>
