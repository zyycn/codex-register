<script setup lang="ts">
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
</script>

<template>
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4" padding="md">
    <section class="space-y-3">
      <div class="space-y-1">
        <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
          <span class="h-2 w-2 rounded-full bg-(--ui-warning)"></span>
          <span>定时任务</span>
        </div>
        <div class="text-xs text-(--ui-text-muted)">
          在时间范围内按固定频率自动创建任务批次。留空开始/结束时间表示全天生效。
        </div>
      </div>

      <div class="border-t border-(--ui-border) pt-3">
        <div class="mb-2 text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">触发开关</div>
        <div class="grid max-w-xl gap-3">
          <BaseCheckbox
            :model-value="props.modelValue.enabled"
            label="启用定时任务"
            @update:model-value="updateField('enabled', Boolean($event))"
          />
        </div>
      </div>

      <div class="border-t border-(--ui-border) pt-3">
        <div class="mb-2 text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">执行频率</div>
        <div class="grid max-w-xl grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] gap-3">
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
                @update:model-value="updateField('unit', $event === 'hours' ? 'hours' : 'minutes')"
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
            <label class="text-xs text-(--ui-text-muted)">执行方式</label>
            <div class="mt-2">
              <BaseSelect
                :model-value="props.modelValue.mode"
                :options="scheduleModeOptions"
                size="sm"
                @update:model-value="updateField('mode', $event === 'sequential' ? 'sequential' : 'random')"
              />
            </div>
          </div>
        </div>
      </div>

      <div class="border-t border-(--ui-border) pt-3">
        <div class="mb-2 text-[11px] uppercase tracking-[0.18em] text-(--ui-text-faint)">时间窗口</div>
        <div class="grid max-w-xl gap-3 md:grid-cols-[minmax(0,12rem)_minmax(0,12rem)]">
          <div>
            <label class="text-xs text-(--ui-text-muted)">开始时间</label>
            <div class="mt-2">
              <BaseTimeInput
                :model-value="props.modelValue.windowStart"
                size="sm"
                @update:model-value="updateField('windowStart', String($event))"
              />
            </div>
          </div>
          <div>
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

    <div class="shrink-0 pt-2 pb-4">
      <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
        {{ props.saving ? "保存中..." : "保存定时任务" }}
      </BaseButton>
    </div>
  </BaseCard>
</template>
