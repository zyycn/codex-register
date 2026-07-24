<script setup lang="ts">
import { computed, shallowRef } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";

import type { GrokDeliveryPolicy } from "../shared/grok.types";
import type { GrokExecutionCommand } from "./execution.types";

const props = defineProps<{
  ready: boolean;
  sub2apiReady: boolean;
  cprReady: boolean;
  submitting: boolean;
}>();

const emit = defineEmits<{
  submit: [GrokExecutionCommand];
}>();

const count = shallowRef(1);
const deliveryPolicy = shallowRef<GrokDeliveryPolicy>("vault-only");
const normalizedCount = computed(() =>
  Math.max(1, Math.min(500, Math.round(Number(count.value || 1)))));
const deliveryTargetLabel = computed(() => deliveryPolicy.value === "cpr" ? "CPR" : "Sub2API");
const deliveryBlocked = computed(() => (
  deliveryPolicy.value === "sub2api" && !props.sub2apiReady
) || (
  deliveryPolicy.value === "cpr" && !props.cprReady
));

function submit(): void {
  if (!props.ready || props.submitting || deliveryBlocked.value) {
    return;
  }
  emit("submit", {
    flow: "full",
    count: normalizedCount.value,
    deliveryPolicy: deliveryPolicy.value,
  });
}
</script>

<template>
  <form class="min-w-0" @submit.prevent="submit">
    <AppSection
      eyebrow="新账号流程"
      title="创建注册与授权任务"
      description="申请邮箱、注册 Grok，并在同一指纹浏览器会话中完成 OAuth 授权。"
      icon="icon-[mdi--account-plus-outline]"
    >
      <AppSubsection
        title="任务配置"
        description="设置本批注册数量，以及授权成功后的凭据去向。"
        icon="icon-[mdi--tune-vertical-variant]"
        body-class="grid gap-4 lg:grid-cols-2"
      >
        <AppFormField label="任务数量" help="按顺序执行，单次最多创建 500 个任务。">
          <BaseInput v-model="count" type="number" :disabled="props.submitting" />
        </AppFormField>

        <AppFormField
          label="凭据处理"
          :help="deliveryBlocked
            ? `${deliveryTargetLabel} 尚未就绪，请先配置连接。`
            : '账号与 OAuth 凭据会保存到 Grok 账号库。'"
          :error="deliveryBlocked ? `当前不能直接上传到 ${deliveryTargetLabel}。` : ''"
        >
        <BaseSelect
          v-model="deliveryPolicy"
          :disabled="props.submitting"
          :options="[
            { label: '保存到账号库', value: 'vault-only' },
            { label: '保存并上传 Sub2API', value: 'sub2api' },
            { label: '保存并上传 CPR', value: 'cpr' },
          ]"
        />
        </AppFormField>
      </AppSubsection>

      <template #footer>
        <div>
          <div class="text-xs font-semibold text-foreground-faint">待创建</div>
          <span class="mt-0.5 block font-mono font-semibold tabular-nums text-foreground">
            {{ normalizedCount.toLocaleString() }} 个任务
          </span>
        </div>
        <BaseButton
          type="submit"
          variant="primary"
          class="w-full min-[480px]:w-auto"
          :loading="props.submitting"
          :disabled="!props.ready || deliveryBlocked"
        >
          <AppIcon name="icon-[mdi--play-outline]" :size="16" />
          创建注册任务
        </BaseButton>
      </template>
    </AppSection>
  </form>
</template>
