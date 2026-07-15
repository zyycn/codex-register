<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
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
  <AppSection
    class="w-full"
    title="定时任务"
    description="在设定时间窗内按固定频率创建任务；开始与结束时间留空表示全天生效。"
    icon="icon-[mdi--calendar-clock-outline]"
  >
      <template #actions>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存定时设置
        </BaseButton>
      </template>

      <div class="grid gap-3">
        <AppSubsection
          title="触发与检测"
          description="3 类触发条件彼此独立；检测任务按各自周期运行。"
          icon="icon-[mdi--toggle-switch-outline]"
        >
        <div class="grid gap-3 lg:grid-cols-3">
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
        <div class="mt-2 text-xs text-foreground-muted">
          异常号池自动恢复和短信抢到号即触发可在定时任务关闭时独立运行，检测间隔独立于下方恢复任务策略。
        </div>
        <div class="mt-3 grid gap-4 lg:grid-cols-2">
          <AppFormField label="异常账号检测间隔（分钟）">
              <BaseInput
                :model-value="props.modelValue.sub2apiErrorMonitorEveryMinutes"
                type="number"
                @update:model-value="updateField('sub2apiErrorMonitorEveryMinutes', Number($event))"
              />
          </AppFormField>
          <AppFormField label="短信库存检测间隔（秒）">
              <BaseInput
                :model-value="props.modelValue.smsInventoryMonitorIntervalSeconds"
                type="number"
                @update:model-value="updateField('smsInventoryMonitorIntervalSeconds', Number($event))"
              />
          </AppFormField>
        </div>
        </AppSubsection>

        <AppSubsection
          title="恢复任务策略"
          description="控制任务创建频率、批量大小与队列执行方式。"
          icon="icon-[mdi--calendar-sync-outline]"
        >
        <div class="grid gap-4 lg:grid-cols-5">
          <AppFormField label="执行间隔">
              <BaseInput
                :model-value="props.modelValue.every"
                type="number"
                @update:model-value="updateField('every', Number($event))"
              />
          </AppFormField>
          <AppFormField label="间隔单位">
              <BaseSelect
                :model-value="props.modelValue.unit"
                :options="scheduleUnitOptions"
                @update:modelValue="updateField('unit', $event === 'hours' ? 'hours' : 'minutes')"
              />
          </AppFormField>
          <AppFormField label="每批任务数">
              <BaseInput
                :model-value="props.modelValue.count"
                type="number"
                @update:model-value="updateField('count', Number($event))"
              />
          </AppFormField>
          <AppFormField label="顺序任务间隔（分钟）">
              <BaseInput
                :model-value="props.modelValue.sequentialTaskIntervalMinutes"
                type="number"
                @update:model-value="updateField('sequentialTaskIntervalMinutes', Number($event))"
              />
          </AppFormField>
          <AppFormField label="执行方式">
              <BaseSelect
                :model-value="props.modelValue.mode"
                :options="scheduleModeOptions"
                @update:modelValue="updateField('mode', normalizeMode($event))"
              />
          </AppFormField>
        </div>
        <div
          v-if="isContinuousMode"
          class="mt-3 rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 text-xs text-foreground-muted shadow-ui-inset"
        >
          连续模式会在时间窗口内保持队列有任务：没有待执行或运行中任务时立即创建下一批。
        </div>
        <div
          v-if="shouldShowSequentialGuard"
          class="mt-3 rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 text-xs shadow-ui-inset"
          :class="isBelowSequentialMinimum
            ? 'text-warning'
            : 'text-foreground-muted'"
        >
          顺序执行会按每个任务预留 {{ sequentialTaskIntervalMinutes }} 分钟，当前 {{ props.modelValue.count }} 个任务的最小周期是
          {{ sequentialMinimumMinutes }} 分钟；保存时低于该值会自动上调。
        </div>
        </AppSubsection>

        <AppSubsection
          title="生效时间窗口"
          description="开始或结束时间留空时，调度在全天范围内生效。"
          icon="icon-[mdi--clock-time-four-outline]"
        >
        <div class="grid gap-4 lg:grid-cols-2">
          <AppFormField label="开始时间">
              <BaseTimeInput
                :model-value="props.modelValue.windowStart"
                @update:model-value="updateField('windowStart', String($event))"
              />
          </AppFormField>
          <AppFormField label="结束时间">
              <BaseTimeInput
                :model-value="props.modelValue.windowEnd"
                @update:model-value="updateField('windowEnd', String($event))"
              />
          </AppFormField>
        </div>
        </AppSubsection>
      </div>
  </AppSection>
</template>
