<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings, SmsCodeGgCountry, SmsCodeGgOperator, SmsCodeGgProduct, SmsCodeGgService, SmsCountry, SmsOperator, SmsPoolPool, SmsPoolService } from "@/api/settings/type";
import GrizzlySmsSettingsFields from "./GrizzlySmsSettingsFields.vue";
import HeroSmsSettingsFields from "./HeroSmsSettingsFields.vue";
import SmsCodeGgSettingsFields from "./SmsCodeGgSettingsFields.vue";
import SmsBowerSettingsFields from "./SmsBowerSettingsFields.vue";
import SmsPoolSettingsFields from "./SmsPoolSettingsFields.vue";
import { smsOptions } from "../constants";

const props = defineProps<{
  modelValue: IntegrationSettings;
  smsCodeGgCountries: SmsCodeGgCountry[];
  smsCodeGgServices: SmsCodeGgService[];
  smsCodeGgProducts: SmsCodeGgProduct[];
  smsCodeGgOperators: SmsCodeGgOperator[];
  heroSmsCountries: SmsCountry[];
  heroSmsOperators: SmsOperator[];
  smsPoolCountries: SmsCountry[];
  smsPoolServices: SmsPoolService[];
  smsPoolPools: SmsPoolPool[];
  smsBowerCountries: SmsCountry[];
  grizzlySmsCountries: SmsCountry[];
  heroSmsCountriesLoading: boolean;
  heroSmsOperatorsLoading: boolean;
  smsCodeGgCountriesLoading: boolean;
  smsCodeGgServicesLoading: boolean;
  smsCodeGgProductsLoading: boolean;
  smsCodeGgOperatorsLoading: boolean;
  smsPoolCountriesLoading: boolean;
  smsPoolServicesLoading: boolean;
  smsPoolPoolsLoading: boolean;
  smsBowerCountriesLoading: boolean;
  grizzlySmsCountriesLoading: boolean;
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
  <AppSection
    class="w-full"
    title="短信通道"
    description="配置手机号接码供应商、号码限制与验证码轮询策略。"
    icon="icon-[mdi--message-processing-outline]"
    padding="spacious"
  >
      <template #actions>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存短信设置
        </BaseButton>
      </template>

      <div class="grid gap-3">
        <AppSubsection
          title="基础策略"
          description="选择短信来源，并限制同一号码可成功绑定的账号数量。"
          icon="icon-[mdi--tune-variant]"
        >
          <div class="grid gap-4 lg:grid-cols-2">
          <AppFormField label="短信供应商">
              <BaseSelect
                :model-value="props.modelValue.smsProvider"
                :options="smsOptions"
                @update:modelValue="updateSmsProvider(String($event))"
              />
          </AppFormField>
          <AppFormField label="号码最大绑定次数" help="达到次数后自动放弃当前号码。">
              <BaseInput
                :model-value="props.modelValue.smsMaxSuccessfulTokenBindings"
                type="number"
                placeholder="3"
                @update:model-value="updateField('smsMaxSuccessfulTokenBindings', Number($event))"
              />
          </AppFormField>
          </div>
        </AppSubsection>

        <AppSubsection
          v-if="props.modelValue.smsProvider !== 'none'"
          title="供应商参数"
          description="以下连接、取号与轮询参数仅作用于当前短信供应商。"
          icon="icon-[mdi--server-network-outline]"
        >
          <SmsCodeGgSettingsFields
            v-if="props.modelValue.smsProvider === 'smscode'"
            :model-value="props.modelValue"
            :countries="props.smsCodeGgCountries"
            :services="props.smsCodeGgServices"
            :products="props.smsCodeGgProducts"
            :operators="props.smsCodeGgOperators"
            :countries-loading="props.smsCodeGgCountriesLoading"
            :services-loading="props.smsCodeGgServicesLoading"
            :products-loading="props.smsCodeGgProductsLoading"
            :operators-loading="props.smsCodeGgOperatorsLoading"
            @update:model-value="updateSettings"
          />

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

          <GrizzlySmsSettingsFields
            v-if="props.modelValue.smsProvider === 'grizzlysms'"
            :model-value="props.modelValue"
            :countries="props.grizzlySmsCountries"
            :countries-loading="props.grizzlySmsCountriesLoading"
            @update:model-value="updateSettings"
          />
        </AppSubsection>

        <div v-if="props.modelValue.smsProvider === 'none'" class="rounded-(--ui-radius-md) bg-surface-soft px-3.5 py-3 text-xs text-foreground-muted shadow-ui-inset">
          不启用短信接码时，注册流程会继续使用现有邮箱验证路径。
        </div>
      </div>
  </AppSection>
</template>
