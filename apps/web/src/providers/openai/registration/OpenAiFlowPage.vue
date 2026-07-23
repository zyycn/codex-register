<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import AppExecutionReceipt from "@/components/feedback/AppExecutionReceipt.vue";
import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import AppToolbar from "@/components/page/AppToolbar.vue";
import BaseButton from "@/components/ui/BaseButton.vue";

import OpenAiFlowOverview from "./OpenAiFlowOverview.vue";
import OpenAiRunForm from "./OpenAiRunForm.vue";
import type { OpenAiSubmissionCommand } from "./execution.types";
import { useOpenAiExecution } from "./use-openai-execution";
import { useOpenAiSettings } from "./use-openai-settings";

const execution = useOpenAiExecution();
const settings = useOpenAiSettings();

const visibleError = computed(() => execution.error.value || settings.error.value);
const credentialLabel = computed(() => settings.settings.value?.agentIdentityEnabled
  ? "Agent Identity"
  : "Codex OAuth");

async function submit(command: OpenAiSubmissionCommand): Promise<void> {
  execution.reset();
  try {
    await settings.save({
      signupScenario: command.signupScenario,
      agentIdentityEnabled: command.agentIdentityEnabled,
    });
  }
  catch {
    return;
  }
  await execution.submit({
    flow: "codex-oauth",
    count: command.count,
  });
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3.5">
    <AppToolbar align="center" aria-label="OpenAI 任务说明">
      <div class="min-w-0">
        <div class="text-xs font-semibold text-primary">创建任务</div>
        <h2 class="mt-1 text-[15px] font-bold text-foreground">{{ credentialLabel }}</h2>
        <p class="mt-0.5 text-[13px] text-foreground-muted">注册 OpenAI 账号并获取 {{ credentialLabel }} 凭据。创建后可在工作台观察进度。</p>
      </div>
      <template #actions>
        <RouterLink
          class="inline-flex min-h-8.5 items-center rounded-(--ui-radius-sm) bg-control px-3 text-xs font-semibold text-foreground-soft shadow-ui-soft transition-[color,box-shadow] duration-150 hover:text-primary hover:shadow-ui-raised"
          to="/"
        >
          回工作台
        </RouterLink>
      </template>
    </AppToolbar>

    <AppInlineAlert v-if="settings.error.value && !settings.settings.value" tone="danger">
      <span>
        {{ settings.error.value }}
      </span>
      <template #actions>
        <BaseButton size="sm" variant="outline" :loading="settings.loading.value" @click="settings.load">
          重新读取
        </BaseButton>
      </template>
    </AppInlineAlert>

    <div class="grid min-w-0 gap-3.5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
      <OpenAiRunForm
        :settings="settings.settings.value"
        :loading-settings="settings.loading.value"
        :saving-settings="settings.saving.value"
        :submitting="execution.submitting.value"
        @submit="submit"
      />
      <OpenAiFlowOverview
        :agent-identity-enabled="Boolean(settings.settings.value?.agentIdentityEnabled)"
      />
    </div>
    <AppExecutionReceipt
      :id="execution.receipt.value?.id"
      :kind="execution.receipt.value?.kind"
      :error="visibleError"
      title="OpenAI 任务已进入执行队列"
    />
  </div>
</template>
