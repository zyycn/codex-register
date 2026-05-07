<script setup lang="ts">
import { computed } from "vue";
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
    return [{ label: "正在读取国家...", value: String(props.modelValue.heroSmsCountry || 182), disabled: true }];
  }
  if (!countryOptions.value.length) {
    return [{ label: "无可用国家数据", value: String(props.modelValue.heroSmsCountry || 182), disabled: true }];
  }
  return countryOptions.value;
});

const operatorSelectOptions = computed(() => {
  const emptyOption = { label: "不指定运营商", value: "" };
  if (props.operatorsLoading) {
    return [emptyOption, { label: "正在读取运营商...", value: "__loading", disabled: true }];
  }
  if (!operatorOptions.value.length) {
    return [emptyOption, { label: "无运营商数据", value: "__empty", disabled: true }];
  }
  return [emptyOption, ...operatorOptions.value];
});
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-4">
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">HeroSMS API Key</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.heroSmsApiKey"
            type="password"
            placeholder="api key"
            size="sm"
            @update:model-value="updateField('heroSmsApiKey', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0 lg:col-span-2">
        <label class="text-xs text-(--ui-text-muted)">HeroSMS API URL</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.heroSmsBaseUrl"
            placeholder="https://hero-sms.com/stubs/handler_api.php"
            size="sm"
            @update:model-value="updateField('heroSmsBaseUrl', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">服务代码</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.heroSmsService"
            placeholder="dr"
            size="sm"
            @update:model-value="updateField('heroSmsService', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0 lg:col-span-2">
        <label class="text-xs text-(--ui-text-muted)">接码国家</label>
        <div class="mt-2">
          <BaseSelect
            :model-value="String(props.modelValue.heroSmsCountry || 182)"
            :options="countrySelectOptions"
            searchable
            search-placeholder="搜索国家、英文或编号"
            size="sm"
            :disabled="props.countriesLoading || countryOptions.length === 0"
            @update:modelValue="updateField('heroSmsCountry', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0 lg:col-span-2">
        <label class="text-xs text-(--ui-text-muted)">运营商</label>
        <div class="mt-2">
          <BaseSelect
            :model-value="props.modelValue.heroSmsOperator"
            :options="operatorSelectOptions"
            searchable
            search-placeholder="搜索运营商"
            size="sm"
            :disabled="props.operatorsLoading"
            @update:modelValue="updateField('heroSmsOperator', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">最低单价</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.heroSmsMinPrice"
            type="number"
            placeholder="0"
            size="sm"
            @update:model-value="updateField('heroSmsMinPrice', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">最高单价</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.heroSmsMaxPrice"
            type="number"
            placeholder="0.3"
            size="sm"
            @update:model-value="updateField('heroSmsMaxPrice', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">验证码轮询次数</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.heroSmsPollAttempts"
            type="number"
            placeholder="48"
            size="sm"
            @update:model-value="updateField('heroSmsPollAttempts', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">验证码轮询间隔 ms</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.heroSmsPollIntervalMs"
            type="number"
            placeholder="5000"
            size="sm"
            @update:model-value="updateField('heroSmsPollIntervalMs', Number($event))"
          />
        </div>
      </div>
    <div class="text-xs leading-relaxed text-(--ui-text-muted) lg:col-span-4">
      系统会先读取 HeroSMS 当前价格，在单价区间内选择最低可用价格并按固定价格购买；选择运营商后会在购买请求里携带 operator。
    </div>
  </div>
</template>
