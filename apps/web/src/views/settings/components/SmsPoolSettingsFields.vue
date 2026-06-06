<script setup lang="ts">
import { computed } from "vue";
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
    return [{ label: "正在读取国家...", value: String(props.modelValue.smsPoolCountry || 1), disabled: true }];
  }
  if (!countryOptions.value.length) {
    return [{ label: "无可用国家数据", value: String(props.modelValue.smsPoolCountry || 1), disabled: true }];
  }
  return countryOptions.value;
});

const serviceSelectOptions = computed(() => {
  if (props.servicesLoading) {
    return [{ label: "正在读取服务...", value: String(props.modelValue.smsPoolService || "671"), disabled: true }];
  }
  if (!serviceOptions.value.length) {
    return [{ label: "无可用服务数据", value: String(props.modelValue.smsPoolService || "671"), disabled: true }];
  }
  return serviceOptions.value;
});

const poolSelectOptions = computed(() => {
  const emptyOption = { label: "自动选择 pool", value: "" };
  if (props.poolsLoading) {
    return [emptyOption, { label: "正在读取 pool...", value: "__loading", disabled: true }];
  }
  if (!poolOptions.value.length) {
    return [emptyOption, { label: "无 pool 数据", value: "__empty", disabled: true }];
  }
  return [emptyOption, ...poolOptions.value];
});
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-4">
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">SMSPool API Key</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.smsPoolApiKey"
            type="password"
            placeholder="api key"
            size="sm"
            @update:model-value="updateField('smsPoolApiKey', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0 lg:col-span-2">
        <label class="text-xs text-(--ui-text-muted)">SMSPool API URL</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.smsPoolBaseUrl"
            placeholder="https://api.smspool.net"
            size="sm"
            @update:model-value="updateField('smsPoolBaseUrl', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0 lg:col-span-2">
        <label class="text-xs text-(--ui-text-muted)">接码国家</label>
        <div class="mt-2">
          <BaseSelect
            :model-value="String(props.modelValue.smsPoolCountry || 1)"
            :options="countrySelectOptions"
            searchable
            search-placeholder="搜索国家或编号"
            size="sm"
            :disabled="props.countriesLoading || countryOptions.length === 0"
            @update:modelValue="updateField('smsPoolCountry', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0 lg:col-span-2">
        <label class="text-xs text-(--ui-text-muted)">服务</label>
        <div class="mt-2">
          <BaseSelect
            :model-value="String(props.modelValue.smsPoolService || '671')"
            :options="serviceSelectOptions"
            searchable
            search-placeholder="搜索服务名或编号"
            size="sm"
            :disabled="props.servicesLoading || serviceOptions.length === 0"
            @update:modelValue="updateField('smsPoolService', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">Pool</label>
        <div class="mt-2">
          <BaseSelect
            :model-value="props.modelValue.smsPoolPool"
            :options="poolSelectOptions"
            searchable
            search-placeholder="搜索 pool"
            size="sm"
            :disabled="props.poolsLoading"
            @update:modelValue="updateField('smsPoolPool', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">指定号码</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.smsPoolPreferredPhoneNumber"
            placeholder="留空自动取号"
            size="sm"
            @update:model-value="updateField('smsPoolPreferredPhoneNumber', String($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">最高单价</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.smsPoolMaxPrice"
            type="number"
            placeholder="0.3"
            size="sm"
            @update:model-value="updateField('smsPoolMaxPrice', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">定价选项</label>
        <div class="mt-2">
          <BaseSelect
            :model-value="String(props.modelValue.smsPoolPricingOption ?? 1)"
            :options="pricingOptionOptions"
            size="sm"
            @update:modelValue="updateField('smsPoolPricingOption', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">验证码轮询次数</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.smsPoolPollAttempts"
            type="number"
            placeholder="48"
            size="sm"
            @update:model-value="updateField('smsPoolPollAttempts', Number($event))"
          />
        </div>
      </div>
      <div class="min-w-0">
        <label class="text-xs text-(--ui-text-muted)">验证码轮询间隔 ms</label>
        <div class="mt-2">
          <BaseInput
            :model-value="props.modelValue.smsPoolPollIntervalMs"
            type="number"
            placeholder="5000"
            size="sm"
            @update:model-value="updateField('smsPoolPollIntervalMs', Number($event))"
          />
        </div>
      </div>
    <div class="text-xs leading-relaxed text-(--ui-text-muted) lg:col-span-4">
      系统会先读取 SMSPool 当前服务价格，未超过最高单价才调用 /purchase/sms 购买；指定号码填写后会严格使用该号码，拿不到则失败。
    </div>
  </div>
</template>
