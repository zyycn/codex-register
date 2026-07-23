<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppIcon from "@/components/AppIcon.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import BaseTimeInput from "@/components/ui/BaseTimeInput.vue";
import type { ScheduleSettings } from "@/api/settings/type";
import { scheduleModeOptions, scheduleUnitOptions } from "../constants";
import ScheduleTargetFields from "./ScheduleTargetFields.vue";

const props = defineProps<{
  providerId?: "openai" | "grok";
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

function updateTarget(target: Pick<ScheduleSettings, "providerId" | "providerFlow">): void {
  emit("update:modelValue", {
    ...props.modelValue,
    ...target,
  });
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
  <section class="grid min-w-0 gap-3.5">
    <header class="flex min-w-0 flex-wrap items-center justify-between gap-3 px-1">
      <div class="flex min-w-0 items-center gap-3">
        <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft text-primary shadow-ui-soft">
          <AppIcon name="icon-[mdi--calendar-clock-outline]" :size="16" aria-hidden="true" />
        </span>
        <div class="min-w-0">
          <h3 class="text-sm font-bold text-foreground">定时任务</h3>
          <p class="mt-0.5 text-xs text-foreground-muted">设置自动创建任务的频率、触发条件和生效时间。</p>
        </div>
      </div>
      <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
        保存定时设置
      </BaseButton>
    </header>

    <div class="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(22rem,0.65fr)] xl:items-start">
      <AppSubsection
        title="任务策略"
        description="控制目标流程、创建频率、批量大小与队列执行方式。"
        icon="icon-[mdi--calendar-sync-outline]"
        tone="raised"
      >
        <ScheduleTargetFields
          :provider-id="props.providerId ?? props.modelValue.providerId"
          :provider-flow="props.modelValue.providerFlow"
          :locked-provider="Boolean(props.providerId)"
          class="mb-3"
          @update:target="updateTarget"
        />
        <div class="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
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
          :class="isBelowSequentialMinimum ? 'text-warning' : 'text-foreground-muted'"
        >
          顺序执行会按每个任务预留 {{ sequentialTaskIntervalMinutes }} 分钟，当前 {{ props.modelValue.count }} 个任务的最小周期是
          {{ sequentialMinimumMinutes }} 分钟；保存时低于该值会自动上调。
        </div>
      </AppSubsection>

      <div class="grid min-w-0 gap-3">
        <AppSubsection
          title="触发与检测"
          description="定时创建与短信库存触发彼此独立。"
          icon="icon-[mdi--toggle-switch-outline]"
          tone="raised"
        >
        <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          <BaseCheckbox
            :model-value="props.modelValue.enabled"
            label="启用定时任务"
            field
            @update:model-value="updateField('enabled', Boolean($event))"
          />
          <BaseCheckbox
            :model-value="props.modelValue.smsInventoryMonitorEnabled"
            label="短信抢到号即触发"
            field
            @update:model-value="updateField('smsInventoryMonitorEnabled', Boolean($event))"
          />
        </div>
        <div class="mt-3 max-w-72">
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
          title="生效时间窗口"
          description="开始或结束时间留空时，调度在全天范围内生效。"
          icon="icon-[mdi--clock-time-four-outline]"
          tone="raised"
        >
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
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
    </div>
  </section>
</template>
