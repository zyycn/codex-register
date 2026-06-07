<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings, SmsCountry, SmsOperator, SmsPoolPool, SmsPoolService } from "@/api/settings/type";
import HeroSmsSettingsFields from "./HeroSmsSettingsFields.vue";
import SmsBowerSettingsFields from "./SmsBowerSettingsFields.vue";
import SmsPoolSettingsFields from "./SmsPoolSettingsFields.vue";
import { smsOptions } from "../constants";

const props = defineProps<{
  modelValue: IntegrationSettings;
  heroSmsCountries: SmsCountry[];
  heroSmsOperators: SmsOperator[];
  smsPoolCountries: SmsCountry[];
  smsPoolServices: SmsPoolService[];
  smsPoolPools: SmsPoolPool[];
  smsBowerCountries: SmsCountry[];
  heroSmsCountriesLoading: boolean;
  heroSmsOperatorsLoading: boolean;
  smsPoolCountriesLoading: boolean;
  smsPoolServicesLoading: boolean;
  smsPoolPoolsLoading: boolean;
  smsBowerCountriesLoading: boolean;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [IntegrationSettings];
  save: [];
}>();

function updateSettings(nextSettings: IntegrationSettings): void {
  emit("update:modelValue", nextSettings);
}

function updateSmsProvider(provider: string): void {
  emit("update:modelValue", {
    ...props.modelValue,
    smsProvider: provider,
  });
}

function updateField<K extends keyof IntegrationSettings>(key: K, value: IntegrationSettings[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}
</script>

<template>
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4" padding="md">
    <section class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
            <span class="h-2 w-2 rounded-full bg-(--ui-warning)"></span>
            <span>短信接码</span>
          </div>
          <div class="text-xs text-(--ui-text-muted)">
            配置手机号接码供应商和轮询策略。
          </div>
        </div>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存短信配置
        </BaseButton>
      </div>

      <div class="space-y-3 border-t border-(--ui-border) pt-3">
        <div class="grid gap-3 lg:grid-cols-3">
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">短信供应商</label>
            <div class="mt-2">
              <BaseSelect
                :model-value="props.modelValue.smsProvider"
                :options="smsOptions"
                size="sm"
                @update:modelValue="updateSmsProvider(String($event))"
              />
            </div>
          </div>
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">号码最大绑定次数</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.smsMaxSuccessfulTokenBindings"
                type="number"
                placeholder="3"
                size="sm"
                @update:model-value="updateField('smsMaxSuccessfulTokenBindings', Number($event))"
              />
            </div>
          </div>
        </div>

        <HeroSmsSettingsFields
          v-if="props.modelValue.smsProvider === 'herosms'"
          :model-value="props.modelValue"
          :countries="props.heroSmsCountries"
          :operators="props.heroSmsOperators"
          :countries-loading="props.heroSmsCountriesLoading"
          :operators-loading="props.heroSmsOperatorsLoading"
          @update:model-value="updateSettings"
        />

        <SmsPoolSettingsFields
          v-if="props.modelValue.smsProvider === 'sms-pool'"
          :model-value="props.modelValue"
          :countries="props.smsPoolCountries"
          :services="props.smsPoolServices"
          :pools="props.smsPoolPools"
          :countries-loading="props.smsPoolCountriesLoading"
          :services-loading="props.smsPoolServicesLoading"
          :pools-loading="props.smsPoolPoolsLoading"
          @update:model-value="updateSettings"
        />

        <SmsBowerSettingsFields
          v-if="props.modelValue.smsProvider === 'smsbower'"
          :model-value="props.modelValue"
          :countries="props.smsBowerCountries"
          :countries-loading="props.smsBowerCountriesLoading"
          @update:model-value="updateSettings"
        />

        <div v-if="props.modelValue.smsProvider === 'none'" class="text-xs text-(--ui-text-muted)">
          不启用短信接码时，注册流程会继续使用现有邮箱验证路径。
        </div>
      </div>
    </section>

  </BaseCard>
</template>
