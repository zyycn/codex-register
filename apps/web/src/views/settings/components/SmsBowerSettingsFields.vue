<script setup lang="ts">
import { computed } from "vue";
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
    return [{ label: "正在读取国家...", value: String(props.modelValue.smsBowerCountry || 1), disabled: true }];
  }
  if (!countryOptions.value.length) {
    return [{ label: "无可用国家数据", value: String(props.modelValue.smsBowerCountry || 1), disabled: true }];
  }
  return countryOptions.value;
});
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-4">
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">SMSBower API Key</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerApiKey"
          type="password"
          placeholder="api key"
          size="sm"
          @update:model-value="updateField('smsBowerApiKey', String($event))"
        />
      </div>
    </div>
    <div class="min-w-0 lg:col-span-2">
      <label class="text-xs text-(--ui-text-muted)">SMSBower API URL</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerBaseUrl"
          placeholder="https://smsbower.page/stubs/handler_api.php"
          size="sm"
          @update:model-value="updateField('smsBowerBaseUrl', String($event))"
        />
      </div>
    </div>
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">服务代码</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerService"
          placeholder="dr"
          size="sm"
          @update:model-value="updateField('smsBowerService', String($event))"
        />
      </div>
    </div>
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">国家代码</label>
      <div class="mt-2">
        <BaseSelect
          :model-value="String(props.modelValue.smsBowerCountry || 1)"
          :options="countrySelectOptions"
          searchable
          search-placeholder="搜索国家、英文、区号或编号"
          size="sm"
          :disabled="props.countriesLoading || countryOptions.length === 0"
          @update:modelValue="updateField('smsBowerCountry', Number($event))"
        />
      </div>
    </div>
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">指定号码</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerPreferredPhoneNumber"
          placeholder="留空自动取号"
          size="sm"
          @update:model-value="updateField('smsBowerPreferredPhoneNumber', String($event))"
        />
      </div>
    </div>
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">最低单价</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerMinPrice"
          type="number"
          placeholder="0"
          size="sm"
          @update:model-value="updateField('smsBowerMinPrice', Number($event))"
        />
      </div>
    </div>
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">最高单价</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerMaxPrice"
          type="number"
          placeholder="0.3"
          size="sm"
          @update:model-value="updateField('smsBowerMaxPrice', Number($event))"
        />
      </div>
    </div>
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">验证码轮询次数</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerPollAttempts"
          type="number"
          placeholder="48"
          size="sm"
          @update:model-value="updateField('smsBowerPollAttempts', Number($event))"
        />
      </div>
    </div>
    <div class="min-w-0">
      <label class="text-xs text-(--ui-text-muted)">验证码轮询间隔 ms</label>
      <div class="mt-2">
        <BaseInput
          :model-value="props.modelValue.smsBowerPollIntervalMs"
          type="number"
          placeholder="5000"
          size="sm"
          @update:model-value="updateField('smsBowerPollIntervalMs', Number($event))"
        />
      </div>
    </div>
    <div class="text-xs leading-relaxed text-(--ui-text-muted) lg:col-span-4">
      系统会先读取 SMSBower getPricesV3 供应商价格，在单价区间内选择最低可用 provider 后调用 getNumber；指定号码会优先复用本地未耗尽激活，找不到则自动取新号。
    </div>
  </div>
</template>
