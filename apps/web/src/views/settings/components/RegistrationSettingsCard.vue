<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings, SignupScenario } from "@/api/settings/type";
import { signupScenarioOptions } from "../constants";

const props = defineProps<{
  modelValue: IntegrationSettings;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [IntegrationSettings];
  save: [];
}>();

function updateSignupScenario(value: string): void {
  emit("update:modelValue", {
    ...props.modelValue,
    signupScenario: value as SignupScenario,
  });
}
</script>

<template>
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4" padding="md">
    <section class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
            <span class="h-2 w-2 rounded-full bg-(--ui-success)"></span>
            <span>注册模式</span>
          </div>
          <div class="text-xs text-(--ui-text-muted)">
            选择新任务进入 ChatGPT 注册时优先使用的入口。
          </div>
        </div>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存注册模式
        </BaseButton>
      </div>

      <div class="grid gap-3 border-t border-(--ui-border) pt-3 lg:grid-cols-3">
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">注册入口</label>
          <div class="mt-2">
            <BaseSelect
              :model-value="props.modelValue.signupScenario"
              :options="signupScenarioOptions"
              size="sm"
              @update:model-value="updateSignupScenario(String($event))"
            />
          </div>
        </div>
        <div class="text-xs text-(--ui-text-muted) lg:col-span-2">
          <template v-if="props.modelValue.signupScenario === 'chatgpt-phone-first'">
            手机号优先会先消耗短信接码，再继续现有 OAuth 和邮箱绑定链路。
          </template>
          <template v-else>
            邮箱优先保持当前流程：先邮箱注册，OAuth 阶段按需绑定手机号。
          </template>
        </div>
        <div
          v-if="props.modelValue.signupScenario === 'chatgpt-phone-first' && props.modelValue.smsProvider === 'none'"
          class="rounded-(--ui-radius-sm) border border-(--ui-warning)/45 bg-(--ui-warning)/10 px-3 py-2 text-xs text-(--ui-text-soft) lg:col-span-3"
        >
          手机号优先需要在短信接码中启用 HeroSMS、SMSPool 或 SMSBower。
        </div>
      </div>
    </section>
  </BaseCard>
</template>
