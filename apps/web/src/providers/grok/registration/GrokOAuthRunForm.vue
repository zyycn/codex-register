<script setup lang="ts">
import { computed, shallowRef } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";

import type { GrokAccount, GrokDeliveryPolicy } from "../shared/grok.types";
import GrokAccountPicker from "./GrokAccountPicker.vue";
import type { GrokExecutionCommand } from "./execution.types";

const props = defineProps<{
  ready: boolean;
  sub2apiReady: boolean;
  cprReady: boolean;
  accounts: readonly GrokAccount[];
  accountPage: number;
  accountPageSize: number;
  accountTotal: number;
  accountsLoading: boolean;
  accountsError: string;
  submitting: boolean;
}>();

const emit = defineEmits<{
  submit: [GrokExecutionCommand];
  searchAccounts: [value: string];
  changeAccountPage: [page: number];
}>();

const count = shallowRef(1);
const sourceAccountId = shallowRef("");
const accountSearch = shallowRef("");
const deliveryPolicy = shallowRef<GrokDeliveryPolicy>("vault-only");

const effectiveCount = computed(() => sourceAccountId.value
  ? 1
  : clampCount(count.value));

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
    flow: "oauth-only",
    count: effectiveCount.value,
    sourceAccountId: sourceAccountId.value || undefined,
    deliveryPolicy: deliveryPolicy.value,
  });
}

function clampCount(value: unknown): number {
  return Math.max(1, Math.min(500, Math.round(Number(value || 1))));
}

</script>

<template>
  <form class="min-w-0" @submit.prevent="submit">
    <AppSection
      eyebrow="已有账号流程"
      title="创建账号授权任务"
      description="从 Grok 账号库领取登录凭据，在指纹浏览器中完成登录和 OAuth 授权。"
      icon="icon-[mdi--key-chain-variant]"
    >
      <div class="grid gap-4">
        <GrokAccountPicker
          v-model:selected-account-id="sourceAccountId"
          v-model:search="accountSearch"
          :accounts="props.accounts"
          :page="props.accountPage"
          :page-size="props.accountPageSize"
          :total="props.accountTotal"
          :loading="props.accountsLoading"
          :disabled="props.submitting"
          :error="props.accountsError"
          @search="emit('searchAccounts', $event)"
          @change-page="emit('changeAccountPage', $event)"
        />

        <AppSubsection
          title="任务配置"
          description="设置创建数量，以及授权成功后的凭据去向。"
          icon="icon-[mdi--tune-vertical-variant]"
          body-class="grid gap-4 sm:grid-cols-2"
        >
          <AppFormField
            label="任务数量"
            :help="sourceAccountId ? '已指定账号，任务数量固定为 1。' : '自动领取可批量创建，最多 500 个任务。'"
          >
          <BaseInput
            v-model="count"
            type="number"
            :disabled="Boolean(sourceAccountId) || props.submitting"
          />
          </AppFormField>

          <AppFormField
            label="凭据处理"
            :help="deliveryBlocked
              ? `${deliveryTargetLabel} 尚未就绪，请先配置连接。`
              : 'OAuth 凭据会更新到所选 Grok 账号。'"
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
      </div>

      <template #footer>
        <div>
          <div class="text-xs font-semibold text-foreground-faint">待创建</div>
          <span class="mt-0.5 block font-mono font-semibold tabular-nums text-foreground">
            {{ effectiveCount.toLocaleString() }} 个任务
          </span>
        </div>
        <BaseButton
          type="submit"
          variant="primary"
          class="w-full min-[480px]:w-auto"
          :loading="props.submitting"
          :disabled="!props.ready || deliveryBlocked"
        >
          <AppIcon name="icon-[mdi--play-outline]" :size="16" aria-hidden="true" />
          创建授权任务
        </BaseButton>
      </template>
    </AppSection>
  </form>
</template>
