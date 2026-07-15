<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings, SmsCountry } from "@/api/settings/type";

const props = defineProps<{
  modelValue: IntegrationSettings;
  countries: SmsCountry[];
  countriesLoading: boolean;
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

const countryOptions = computed(() => props.countries.map(country => {
  const localName = country.chn || country.eng || country.rus || country.name || String(country.id);
  const englishName = country.eng || country.name || country.rus || country.chn || String(country.id);
  const suffix = [
    country.shortName,
    country.cc ? `+${country.cc}` : "",
    `#${country.id}`,
  ].filter(Boolean).join(" / ");
  return {
    label: `${localName} / ${englishName} (${suffix})${country.disabled ? " 不可用" : ""}`,
    value: String(country.id),
    disabled: country.disabled,
  };
}));

const countrySelectOptions = computed(() => {
  if (props.countriesLoading) {
    return [{ label: "正在读取国家…", value: String(props.modelValue.smsBowerCountry || 1), disabled: true }];
  }
  if (!countryOptions.value.length) {
    return [{ label: "无可用国家数据", value: String(props.modelValue.smsBowerCountry || 1), disabled: true }];
  }
  return countryOptions.value;
});
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-4">
    <AppFormField label="SMSBower API Key">
      <BaseInput :model-value="props.modelValue.smsBowerApiKey" type="password" placeholder="api key" @update:model-value="updateField('smsBowerApiKey', String($event))" />
    </AppFormField>
    <AppFormField class="lg:col-span-2" label="SMSBower API URL">
      <BaseInput :model-value="props.modelValue.smsBowerBaseUrl" placeholder="https://smsbower.page/stubs/handler_api.php" @update:model-value="updateField('smsBowerBaseUrl', String($event))" />
    </AppFormField>
    <AppFormField label="服务代码">
      <BaseInput :model-value="props.modelValue.smsBowerService" placeholder="dr" @update:model-value="updateField('smsBowerService', String($event))" />
    </AppFormField>
    <AppFormField label="接码国家">
      <BaseSelect :model-value="String(props.modelValue.smsBowerCountry || 1)" :options="countrySelectOptions" searchable search-placeholder="搜索国家、英文、区号或编号" :disabled="props.countriesLoading || countryOptions.length === 0" @update:model-value="updateField('smsBowerCountry', Number($event))" />
    </AppFormField>
    <AppFormField label="指定号码">
      <BaseInput :model-value="props.modelValue.smsBowerPreferredPhoneNumber" placeholder="留空自动取号" @update:model-value="updateField('smsBowerPreferredPhoneNumber', String($event))" />
    </AppFormField>
    <AppFormField label="最低单价">
      <BaseInput :model-value="props.modelValue.smsBowerMinPrice" type="number" placeholder="0" @update:model-value="updateField('smsBowerMinPrice', Number($event))" />
    </AppFormField>
    <AppFormField label="最高单价">
      <BaseInput :model-value="props.modelValue.smsBowerMaxPrice" type="number" placeholder="0.3" @update:model-value="updateField('smsBowerMaxPrice', Number($event))" />
    </AppFormField>
    <AppFormField label="验证码轮询次数">
      <BaseInput :model-value="props.modelValue.smsBowerPollAttempts" type="number" placeholder="48" @update:model-value="updateField('smsBowerPollAttempts', Number($event))" />
    </AppFormField>
    <AppFormField label="轮询间隔（毫秒）">
      <BaseInput :model-value="props.modelValue.smsBowerPollIntervalMs" type="number" placeholder="5000" @update:model-value="updateField('smsBowerPollIntervalMs', Number($event))" />
    </AppFormField>
    <div class="rounded-(--ui-radius-sm) bg-control px-3 py-2.5 text-xs leading-5 text-foreground-muted shadow-ui-inset lg:col-span-4">
      系统会先读取 SMSBower getPricesV3 供应商价格，在单价区间内选择最低可用 provider 后调用 getNumber；指定号码会优先复用本地未耗尽激活，找不到则自动取新号。
    </div>
  </div>
</template>
