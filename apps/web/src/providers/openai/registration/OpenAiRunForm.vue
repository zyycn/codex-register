<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";
import { RouterLink } from "vue-router";

import type {
  IntegrationSettings,
  SignupScenario,
} from "@/api/settings/type";
import AppIcon from "@/components/AppIcon.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";

import type { OpenAiSubmissionCommand } from "./execution.types";

type OpenAiSettings = Pick<IntegrationSettings, "signupScenario" | "agentIdentityEnabled">;

const props = defineProps<{
  settings: OpenAiSettings | null;
  loadingSettings: boolean;
  savingSettings: boolean;
  submitting: boolean;
}>();

const emit = defineEmits<{
  submit: [OpenAiSubmissionCommand];
}>();

const count = shallowRef(1);
const signupScenario = shallowRef<SignupScenario>("chatgpt");
const agentIdentityEnabled = shallowRef(false);

watch(
  () => props.settings,
  (settings) => {
    if (!settings) {
      return;
    }
    signupScenario.value = settings.signupScenario;
    agentIdentityEnabled.value = settings.agentIdentityEnabled;
  },
  { immediate: true },
);

const busy = computed(() => props.loadingSettings || props.savingSettings || props.submitting);
const effectiveCount = computed(() => Math.max(1, Math.min(500, Math.round(Number(count.value || 1)))));
const credentialLabel = computed(() => agentIdentityEnabled.value ? "Agent Identity" : "Codex OAuth");

function submit(): void {
  if (!props.settings || busy.value) {
    return;
  }
  emit("submit", {
    count: effectiveCount.value,
    signupScenario: signupScenario.value,
    agentIdentityEnabled: agentIdentityEnabled.value,
  });
}
</script>

<template>
  <form class="min-w-0" @submit.prevent="submit">
    <AppSection
      title="创建 OpenAI 凭据任务"
      :description="`注册 OpenAI 账号并保存 ${credentialLabel} 凭据。`"
      icon="icon-[mdi--shield-key-outline]"
    >
      <template #actions>
        <AppStatusBadge tone="info">{{ credentialLabel }}</AppStatusBadge>
      </template>

      <div class="grid gap-3">
        <AppSubsection
          title="基础任务"
          description="设置本批任务数量和注册验证方式。"
          icon="icon-[mdi--tune-vertical-variant]"
          body-class="grid gap-4 lg:grid-cols-3"
        >
        <AppFormField label="任务数量" help="按顺序执行，单次最多创建 500 个任务。">
        <BaseInput
          v-model="count"
          type="number"
          :disabled="busy"
        />
        </AppFormField>

        <AppFormField label="注册方式" help="手机号优先需要先启用可用的短信供应商。">
          <BaseSelect
            v-model="signupScenario"
            :disabled="busy"
            :options="[
              { label: '邮箱优先', value: 'chatgpt' },
              { label: '手机号优先', value: 'chatgpt-phone-first' },
            ]"
          />
        </AppFormField>

        <AppFormField label="凭据方式" help="开启后跳过 OAuth，保存 Agent Identity 凭据。">
          <BaseCheckbox
            v-model="agentIdentityEnabled"
            :disabled="busy"
            field
            label="启用 Agent Identity"
          />
        </AppFormField>
        </AppSubsection>

      </div>

      <template #footer>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-faint">
          <span class="font-mono tabular-nums">{{ effectiveCount.toLocaleString() }} 个任务</span>
          <RouterLink class="text-primary hover:underline" to="/providers/openai/settings?section=mail">检查邮件设置</RouterLink>
          <RouterLink class="text-primary hover:underline" to="/providers/openai/settings?section=delivery">检查交付设置</RouterLink>
        </div>
        <BaseButton
          type="submit"
          variant="primary"
          class="w-full min-[480px]:w-auto"
          :loading="props.savingSettings || props.submitting"
          :disabled="!props.settings || props.loadingSettings"
        >
          <AppIcon name="icon-[mdi--play-outline]" :size="16" aria-hidden="true" />
          创建 {{ credentialLabel }} 任务
        </BaseButton>
      </template>
    </AppSection>
  </form>
</template>
