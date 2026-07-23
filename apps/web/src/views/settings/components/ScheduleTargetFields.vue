<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { ScheduleProviderFlow, ScheduleProviderId } from "@/api/settings/type";
import { scheduleProviderFlowOptions, scheduleProviderOptions } from "../constants";

const props = defineProps<{
  providerId: ScheduleProviderId;
  providerFlow: ScheduleProviderFlow;
  lockedProvider?: boolean;
}>();

const emit = defineEmits<{
  "update:target": [{ providerId: ScheduleProviderId; providerFlow: ScheduleProviderFlow }];
}>();

const flowOptions = computed(() => scheduleProviderFlowOptions[props.providerId]);
const targetHint = computed(() => {
  if (props.providerId === "openai" && props.providerFlow === "oauth-only") {
    return "从 OAuth 邮箱池领取已注册邮箱并完成授权，不会注册新账号。";
  }
  if (props.providerId === "grok" && props.providerFlow === "oauth-only") {
    return "从账号库领取已有账号并完成 OAuth 授权。";
  }
  if (props.providerId === "openai") {
    return "注册新账号并完成 Codex OAuth 授权。";
  }
  return "注册新账号并完成 OAuth 授权。";
});

function updateProvider(value: unknown): void {
  const providerId: ScheduleProviderId = value === "openai" ? "openai" : "grok";
  const options = scheduleProviderFlowOptions[providerId];
  const providerFlow = options.some(option => option.value === props.providerFlow)
    ? props.providerFlow
    : options[0].value;
  emit("update:target", { providerId, providerFlow });
}

function updateFlow(value: unknown): void {
  const providerFlow = flowOptions.value.find(option => option.value === value)?.value
    ?? flowOptions.value[0].value;
  emit("update:target", {
    providerId: props.providerId,
    providerFlow,
  });
}
</script>

<template>
  <div>
    <div
      class="grid gap-3"
      :class="props.lockedProvider ? 'max-w-md' : 'max-w-4xl sm:grid-cols-2'"
    >
      <AppFormField v-if="!props.lockedProvider" label="任务平台">
        <BaseSelect
          :model-value="props.providerId"
          :options="scheduleProviderOptions"
          @update:model-value="updateProvider"
        />
      </AppFormField>
      <AppFormField label="流程">
        <BaseSelect
          :model-value="props.providerFlow"
          :options="flowOptions"
          @update:model-value="updateFlow"
        />
      </AppFormField>
    </div>
    <p class="mt-2 text-xs text-foreground-muted">
      {{ targetHint }}
    </p>
  </div>
</template>
