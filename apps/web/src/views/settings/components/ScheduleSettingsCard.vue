<script setup lang="ts">
import { computed } from "vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import BaseTimeInput from "@/components/ui/BaseTimeInput.vue";
import type { ScheduleSettings } from "@/api/settings/type";
import { scheduleModeOptions, scheduleUnitOptions } from "../constants";

const props = defineProps<{
  modelValue: ScheduleSettings;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [ScheduleSettings];
  save: [];
}>();

function updateField<K extends keyof ScheduleSettings>(key: K, value: ScheduleSettings[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}

function normalizeMode(value: unknown): ScheduleSettings["mode"] {
  if (value === "sequential" || value === "continuous") {
    return value;
  }
  return "random";
}

const sequentialTaskIntervalMinutes = computed(() => {
  return Math.max(1, Math.round(Number(props.modelValue.sequentialTaskIntervalMinutes || 5)));
});

const sequentialMinimumMinutes = computed(() => {
  return Math.max(1, Math.round(Number(props.modelValue.count || 1))) * sequentialTaskIntervalMinutes.value;
});

const effectiveIntervalMinutes = computed(() => {
  const every = Math.max(1, Math.round(Number(props.modelValue.every || 1)));
  return props.modelValue.unit === "hours" ? every * 60 : every;
});

const shouldShowSequentialGuard = computed(() => {
  return props.modelValue.mode === "sequential";
});

const isBelowSequentialMinimum = computed(() => {
  return shouldShowSequentialGuard.value && effectiveIntervalMinutes.value < sequentialMinimumMinutes.value;
});

const isContinuousMode = computed(() => {
  return props.modelValue.mode === "continuous";
});
</script>

<template>
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4" padding="md">
    <section class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
            <span class="h-2 w-2 rounded-full bg-(--ui-warning)"></span>
            <span>定时任务</span>
          </div>
          <div class="text-xs text-(--ui-text-muted)">
            在时间范围内按固定频率自动创建任务批次。留空开始/结束时间表示全天生效。
          </div>
        </div>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存定时任务
        </BaseButton>
      </div>

      <div class="border-t border-(--ui-border) pt-3">
        <div class="mb-2 text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">触发开关</div>
        <div class="grid gap-3 lg:grid-cols-4">
          <BaseCheckbox
            :model-value="props.modelValue.enabled"
            label="启用定时任务"
            @update:model-value="updateField('enabled', Boolean($event))"
          />
          <BaseCheckbox
            :model-value="props.modelValue.sub2apiErrorMonitorEnabled"
            label="异常号池自动恢复"
            @update:model-value="updateField('sub2apiErrorMonitorEnabled', Boolean($event))"
          />
          <BaseCheckbox
            :model-value="props.modelValue.smsInventoryMonitorEnabled"
            label="短信抢到号即触发"
            @update:model-value="updateField('smsInventoryMonitorEnabled', Boolean($event))"
          />
        </div>
        <div class="mt-2 text-xs text-(--ui-text-muted)">
          异常号池自动恢复和短信抢到号即触发可在定时任务关闭时独立运行，检测间隔独立于下方恢复任务策略。
        </div>
        <div class="mt-3 grid gap-3 lg:grid-cols-4">
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">异常号池检测间隔（分钟）</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.sub2apiErrorMonitorEveryMinutes"
                type="number"
                size="sm"
                @update:model-value="updateField('sub2apiErrorMonitorEveryMinutes', Number($event))"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">短信号池检测间隔（秒）</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.smsInventoryMonitorIntervalSeconds"
                type="number"
                size="sm"
                @update:model-value="updateField('smsInventoryMonitorIntervalSeconds', Number($event))"
              />
            </div>
          </div>
        </div>
      </div>

      <div class="border-t border-(--ui-border) pt-3">
        <div class="mb-2 text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">恢复任务策略</div>
        <div class="grid gap-3 lg:grid-cols-5">
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">每隔</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.every"
                type="number"
                size="sm"
                @update:model-value="updateField('every', Number($event))"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">单位</label>
            <div class="mt-2">
              <BaseSelect
                :model-value="props.modelValue.unit"
                :options="scheduleUnitOptions"
                size="sm"
                @update:modelValue="updateField('unit', $event === 'hours' ? 'hours' : 'minutes')"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">每次任务数量</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.count"
                type="number"
                size="sm"
                @update:model-value="updateField('count', Number($event))"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">顺序任务间隔（分钟）</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.sequentialTaskIntervalMinutes"
                type="number"
                size="sm"
                @update:model-value="updateField('sequentialTaskIntervalMinutes', Number($event))"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">执行方式</label>
            <div class="mt-2">
              <BaseSelect
                :model-value="props.modelValue.mode"
                :options="scheduleModeOptions"
                size="sm"
                @update:modelValue="updateField('mode', normalizeMode($event))"
              />
            </div>
          </div>
        </div>
        <div
          v-if="isContinuousMode"
          class="mt-3 rounded-xl border border-(--ui-border) bg-(--ui-surface-muted) px-3 py-2 text-xs text-(--ui-text-muted)"
        >
          连续模式会在时间窗口内保持队列有任务：没有待执行或运行中任务时立即创建下一批。
        </div>
        <div
          v-if="shouldShowSequentialGuard"
          class="mt-3 rounded-xl border px-3 py-2 text-xs"
          :class="isBelowSequentialMinimum
            ? 'border-(--ui-warning)/45 bg-(--ui-warning)/10 text-(--ui-text)'
            : 'border-(--ui-border) bg-(--ui-surface-muted) text-(--ui-text-muted)'"
        >
          顺序执行会按每个任务预留 {{ sequentialTaskIntervalMinutes }} 分钟，当前 {{ props.modelValue.count }} 个任务的最小周期是
          {{ sequentialMinimumMinutes }} 分钟；保存时低于该值会自动上调。
        </div>
      </div>

      <div class="border-t border-(--ui-border) pt-3">
        <div class="mb-2 text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">时间窗口</div>
        <div class="grid gap-3 lg:grid-cols-2">
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">开始时间</label>
            <div class="mt-2">
              <BaseTimeInput
                :model-value="props.modelValue.windowStart"
                size="sm"
                @update:model-value="updateField('windowStart', String($event))"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">结束时间</label>
            <div class="mt-2">
              <BaseTimeInput
                :model-value="props.modelValue.windowEnd"
                size="sm"
                @update:model-value="updateField('windowEnd', String($event))"
              />
            </div>
          </div>
        </div>
      </div>
    </section>

  </BaseCard>
</template>
