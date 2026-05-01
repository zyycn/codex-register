<script setup lang="ts">
import { computed } from "vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings, SmsCountry, SmsOperator } from "@/api/settings/type";
import { smsOptions } from "../constants";

const props = defineProps<{
  modelValue: IntegrationSettings;
  countries: SmsCountry[];
  operators: SmsOperator[];
  countriesLoading: boolean;
  operatorsLoading: boolean;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [IntegrationSettings];
  save: [];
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
  label: `${operator.localName || operator.name} (${operator.name})${operator.disabled ? " 不可用" : ""}`,
  value: operator.name,
  disabled: operator.disabled,
})));

const countrySelectPlaceholder = computed(() => {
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
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4" padding="md">
    <section class="space-y-3">
      <div class="space-y-1">
        <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
          <span class="h-2 w-2 rounded-full bg-(--ui-warning)"></span>
          <span>短信接码</span>
        </div>
        <div class="text-xs text-(--ui-text-muted)">
          配置手机号接码供应商和轮询策略。
        </div>
      </div>

      <div class="max-w-xl space-y-2">
        <div class="max-w-sm">
          <label class="text-xs text-(--ui-text-muted)">短信供应商</label>
          <div class="mt-2">
            <BaseSelect
              :model-value="props.modelValue.smsProvider"
              :options="smsOptions"
              size="sm"
              @update:modelValue="updateField('smsProvider', String($event))"
            />
          </div>
        </div>

        <div v-if="props.modelValue.smsProvider === 'herosms'" class="grid max-w-xl gap-3">
          <div>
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
          <div>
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
          <div class="grid gap-3 sm:grid-cols-3">
            <div>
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
            <div>
              <label class="text-xs text-(--ui-text-muted)">接码国家</label>
              <div class="mt-2">
                <BaseSelect
                  :model-value="String(props.modelValue.heroSmsCountry || 182)"
                  :options="countrySelectPlaceholder"
                  searchable
                  search-placeholder="搜索国家、英文或编号"
                  size="sm"
                  :disabled="props.countriesLoading || countryOptions.length === 0"
                  @update:modelValue="updateField('heroSmsCountry', Number($event))"
                />
              </div>
            </div>
            <div>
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
          </div>
          <div class="grid gap-3 sm:grid-cols-4">
            <div>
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
            <div>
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
            <div>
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
            <div>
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
          </div>
          <div class="text-xs leading-relaxed text-(--ui-text-muted)">
            系统会先读取 HeroSMS 当前价格，在单价区间内选择最低可用价格并按固定价格购买；选择运营商后会在购买请求里携带 operator，不可用运营商会禁用。
          </div>
        </div>

        <div v-if="props.modelValue.smsProvider === 'none'" class="text-xs text-(--ui-text-muted)">
          不启用短信接码时，注册流程会继续使用现有邮箱验证路径。
        </div>
      </div>
    </section>

    <div class="shrink-0 pt-2 pb-4">
      <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
        保存短信配置
      </BaseButton>
    </div>
  </BaseCard>
</template>
