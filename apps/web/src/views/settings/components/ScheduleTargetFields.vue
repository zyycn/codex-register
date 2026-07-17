<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { ScheduleProviderFlow, ScheduleProviderId } from "@/api/settings/type";
import { scheduleProviderFlowOptions, scheduleProviderOptions } from "../constants";

const props = defineProps<{
  providerId: ScheduleProviderId;
  providerFlow: ScheduleProviderFlow;
}>();

const emit = defineEmits<{
  "update:target": [{ providerId: ScheduleProviderId; providerFlow: ScheduleProviderFlow }];
}>();

const flowOptions = computed(() => scheduleProviderFlowOptions[props.providerId]);
const targetHint = computed(() => {
  if (props.providerId === "openai" && props.providerFlow === "oauth-only") {
    return "OpenAI 仅 OAuth 固定从 OAuth 邮箱池领取已注册邮箱，不会注册新账号。";
  }
  if (props.providerId === "grok" && props.providerFlow === "oauth-only") {
    return "Grok 仅 OAuth 从独立的 Grok 账号池领取登录凭据。";
  }
  return "平台与流程会写入新创建的任务，不会因全局 Provider 配置变化而切换。";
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
    <div class="grid gap-4 lg:grid-cols-2">
      <AppFormField label="任务平台">
        <BaseSelect
          :model-value="props.providerId"
          :options="scheduleProviderOptions"
          @update:model-value="updateProvider"
        />
      </AppFormField>
      <AppFormField label="任务流程">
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
