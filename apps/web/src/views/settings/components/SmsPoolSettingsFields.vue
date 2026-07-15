<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings, SmsCountry, SmsPoolPool, SmsPoolService } from "@/api/settings/type";

const props = defineProps<{
  modelValue: IntegrationSettings;
  countries: SmsCountry[];
  services: SmsPoolService[];
  pools: SmsPoolPool[];
  countriesLoading: boolean;
  servicesLoading: boolean;
  poolsLoading: boolean;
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
  label: `${country.name || country.eng || country.chn || country.id}${country.shortName ? ` / ${country.shortName}` : ""} (#${country.id})`,
  value: String(country.id),
  disabled: country.disabled,
})));

const serviceOptions = computed(() => props.services.map(service => ({
  label: `${service.name} (#${service.id})`,
  value: String(service.id),
  disabled: service.disabled,
})));

const poolOptions = computed(() => props.pools.map(pool => ({
  label: `${pool.name} (#${pool.id})`,
  value: String(pool.id),
  disabled: pool.disabled,
})));

const pricingOptionOptions = [
  { label: "最高成功率", value: "1" },
  { label: "最低价格", value: "0" },
];

const countrySelectOptions = computed(() => {
  if (props.countriesLoading) {
    return [{ label: "正在读取国家…", value: String(props.modelValue.smsPoolCountry || 1), disabled: true }];
  }
  if (!countryOptions.value.length) {
    return [{ label: "无可用国家数据", value: String(props.modelValue.smsPoolCountry || 1), disabled: true }];
  }
  return countryOptions.value;
});

const serviceSelectOptions = computed(() => {
  if (props.servicesLoading) {
    return [{ label: "正在读取服务…", value: String(props.modelValue.smsPoolService || "671"), disabled: true }];
  }
  if (!serviceOptions.value.length) {
    return [{ label: "无可用服务数据", value: String(props.modelValue.smsPoolService || "671"), disabled: true }];
  }
  return serviceOptions.value;
});

const poolSelectOptions = computed(() => {
  const emptyOption = { label: "自动选择 pool", value: "" };
  if (props.poolsLoading) {
    return [emptyOption, { label: "正在读取 pool…", value: "__loading", disabled: true }];
  }
  if (!poolOptions.value.length) {
    return [emptyOption, { label: "无 pool 数据", value: "__empty", disabled: true }];
  }
  return [emptyOption, ...poolOptions.value];
});
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-4">
    <AppFormField label="SMSPool API Key">
      <BaseInput :model-value="props.modelValue.smsPoolApiKey" type="password" placeholder="api key" @update:model-value="updateField('smsPoolApiKey', String($event))" />
    </AppFormField>
    <AppFormField class="lg:col-span-2" label="SMSPool API URL">
      <BaseInput :model-value="props.modelValue.smsPoolBaseUrl" placeholder="https://api.smspool.net" @update:model-value="updateField('smsPoolBaseUrl', String($event))" />
    </AppFormField>
    <AppFormField class="lg:col-span-2" label="接码国家">
      <BaseSelect :model-value="String(props.modelValue.smsPoolCountry || 1)" :options="countrySelectOptions" searchable search-placeholder="搜索国家或编号" :disabled="props.countriesLoading || countryOptions.length === 0" @update:model-value="updateField('smsPoolCountry', Number($event))" />
    </AppFormField>
    <AppFormField class="lg:col-span-2" label="服务">
      <BaseSelect :model-value="String(props.modelValue.smsPoolService || '671')" :options="serviceSelectOptions" searchable search-placeholder="搜索服务名或编号" :disabled="props.servicesLoading || serviceOptions.length === 0" @update:model-value="updateField('smsPoolService', String($event))" />
    </AppFormField>
    <AppFormField label="资源池">
      <BaseSelect :model-value="props.modelValue.smsPoolPool" :options="poolSelectOptions" searchable search-placeholder="搜索资源池" :disabled="props.poolsLoading" @update:model-value="updateField('smsPoolPool', String($event))" />
    </AppFormField>
    <AppFormField label="指定号码">
      <BaseInput :model-value="props.modelValue.smsPoolPreferredPhoneNumber" placeholder="留空自动取号" @update:model-value="updateField('smsPoolPreferredPhoneNumber', String($event))" />
    </AppFormField>
    <AppFormField label="最高单价">
      <BaseInput :model-value="props.modelValue.smsPoolMaxPrice" type="number" placeholder="0.3" @update:model-value="updateField('smsPoolMaxPrice', Number($event))" />
    </AppFormField>
    <AppFormField label="定价策略">
      <BaseSelect :model-value="String(props.modelValue.smsPoolPricingOption ?? 1)" :options="pricingOptionOptions" @update:model-value="updateField('smsPoolPricingOption', Number($event))" />
    </AppFormField>
    <AppFormField label="验证码轮询次数">
      <BaseInput :model-value="props.modelValue.smsPoolPollAttempts" type="number" placeholder="48" @update:model-value="updateField('smsPoolPollAttempts', Number($event))" />
    </AppFormField>
    <AppFormField label="轮询间隔（毫秒）">
      <BaseInput :model-value="props.modelValue.smsPoolPollIntervalMs" type="number" placeholder="5000" @update:model-value="updateField('smsPoolPollIntervalMs', Number($event))" />
    </AppFormField>
    <div class="rounded-(--ui-radius-sm) bg-control px-3 py-2.5 text-xs leading-5 text-foreground-muted shadow-ui-inset lg:col-span-4">
      系统会先读取 SMSPool 当前服务价格，未超过最高单价才调用 /purchase/sms 购买；指定号码填写后会严格使用该号码，拿不到则失败。
    </div>
  </div>
</template>
