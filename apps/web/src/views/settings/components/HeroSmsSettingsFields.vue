<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings, SmsCountry, SmsOperator } from "@/api/settings/type";

const props = defineProps<{
  modelValue: IntegrationSettings;
  countries: SmsCountry[];
  operators: SmsOperator[];
  countriesLoading: boolean;
  operatorsLoading: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [IntegrationSettings];
}>();

function updateField<K extends keyof IntegrationSettings>(key: K, value: IntegrationSettings[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}

const countryOptions = computed(() => props.countries.map(country => ({
  label: `${country.chn || country.eng || country.rus || country.id} / ${country.eng || country.rus || country.chn || country.id} (#${country.id})${country.disabled ? " 不可用" : ""}`,
  value: String(country.id),
  disabled: country.disabled,
})));

const operatorOptions = computed(() => props.operators.map(operator => ({
  label: `${operator.localName || operator.name} (${operator.name})`,
  value: operator.name,
})));

const countrySelectOptions = computed(() => {
  if (props.countriesLoading) {
    return [{ label: "正在读取国家…", value: String(props.modelValue.heroSmsCountry || 182), disabled: true }];
  }
  if (!countryOptions.value.length) {
    return [{ label: "无可用国家数据", value: String(props.modelValue.heroSmsCountry || 182), disabled: true }];
  }
  return countryOptions.value;
});

const operatorSelectOptions = computed(() => {
  const emptyOption = { label: "不指定运营商", value: "" };
  if (props.operatorsLoading) {
    return [emptyOption, { label: "正在读取运营商…", value: "__loading", disabled: true }];
  }
  if (!operatorOptions.value.length) {
    return [emptyOption, { label: "无运营商数据", value: "__empty", disabled: true }];
  }
  return [emptyOption, ...operatorOptions.value];
});
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-4">
    <AppFormField label="HeroSMS API Key">
      <BaseInput :model-value="props.modelValue.heroSmsApiKey" type="password" placeholder="api key" @update:model-value="updateField('heroSmsApiKey', String($event))" />
    </AppFormField>
    <AppFormField class="lg:col-span-2" label="HeroSMS API URL">
      <BaseInput :model-value="props.modelValue.heroSmsBaseUrl" placeholder="https://hero-sms.com/stubs/handler_api.php" @update:model-value="updateField('heroSmsBaseUrl', String($event))" />
    </AppFormField>
    <AppFormField label="服务代码">
      <BaseInput :model-value="props.modelValue.heroSmsService" placeholder="dr" @update:model-value="updateField('heroSmsService', String($event))" />
    </AppFormField>
    <AppFormField class="lg:col-span-2" label="接码国家">
      <BaseSelect
        :model-value="String(props.modelValue.heroSmsCountry || 182)"
        :options="countrySelectOptions"
        searchable
        search-placeholder="搜索国家、英文或编号"
        :disabled="props.countriesLoading || countryOptions.length === 0"
        @update:model-value="updateField('heroSmsCountry', Number($event))"
      />
    </AppFormField>
    <AppFormField class="lg:col-span-2" label="运营商">
      <BaseSelect
        :model-value="props.modelValue.heroSmsOperator"
        :options="operatorSelectOptions"
        searchable
        search-placeholder="搜索运营商"
        :disabled="props.operatorsLoading"
        @update:model-value="updateField('heroSmsOperator', String($event))"
      />
    </AppFormField>
    <AppFormField label="最低单价">
      <BaseInput :model-value="props.modelValue.heroSmsMinPrice" type="number" placeholder="0" @update:model-value="updateField('heroSmsMinPrice', Number($event))" />
    </AppFormField>
    <AppFormField label="最高单价">
      <BaseInput :model-value="props.modelValue.heroSmsMaxPrice" type="number" placeholder="0.3" @update:model-value="updateField('heroSmsMaxPrice', Number($event))" />
    </AppFormField>
    <AppFormField label="验证码轮询次数">
      <BaseInput :model-value="props.modelValue.heroSmsPollAttempts" type="number" placeholder="48" @update:model-value="updateField('heroSmsPollAttempts', Number($event))" />
    </AppFormField>
    <AppFormField label="轮询间隔（毫秒）">
      <BaseInput :model-value="props.modelValue.heroSmsPollIntervalMs" type="number" placeholder="5000" @update:model-value="updateField('heroSmsPollIntervalMs', Number($event))" />
    </AppFormField>
    <div class="rounded-(--ui-radius-sm) bg-control px-3 py-2.5 text-xs leading-5 text-foreground-muted shadow-ui-inset lg:col-span-4">
      系统会先读取 HeroSMS 当前价格，在单价区间内选择最低可用价格并按固定价格购买；选择运营商后会在购买请求里携带 operator。
    </div>
  </div>
</template>
