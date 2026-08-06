<script setup lang="ts">
import { computed } from "vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type {
  IntegrationSettings,
  SmsCodeGgCountry,
  SmsCodeGgOperator,
  SmsCodeGgProduct,
  SmsCodeGgService,
} from "@/api/settings/type";

const props = withDefaults(defineProps<{
  modelValue: IntegrationSettings;
  countries?: SmsCodeGgCountry[];
  services?: SmsCodeGgService[];
  products?: SmsCodeGgProduct[];
  operators?: SmsCodeGgOperator[];
  countriesLoading?: boolean;
  servicesLoading?: boolean;
  productsLoading?: boolean;
  operatorsLoading?: boolean;
}>(), {
  countries: () => [],
  services: () => [],
  products: () => [],
  operators: () => [],
  countriesLoading: false,
  servicesLoading: false,
  productsLoading: false,
  operatorsLoading: false,
});

const emit = defineEmits<{
  "update:modelValue": [IntegrationSettings];
}>();

const policyOptions = [
  { label: "最低价格", value: "cheapest" },
  { label: "最高成功率", value: "best_success" },
];

const hasApiKey = computed(() => Boolean(String(props.modelValue.smsCodeGgApiKey || "").trim()));
const hasCountry = computed(() => Number(props.modelValue.smsCodeGgCountryId || 0) > 0);
const hasPlatform = computed(() => Number(props.modelValue.smsCodeGgPlatformId || 0) > 0);
const usesCatalogProduct = computed(() => Number(props.modelValue.smsCodeGgCatalogProductId || 0) > 0);

const countryOptions = computed(() => [
  { label: "请选择国家", value: "" },
  ...props.countries.map(country => ({
    label: `${country.emoji ? `${country.emoji} ` : ""}${country.name}${country.code ? ` (${country.code.toUpperCase()})` : ""}`,
    value: String(country.id),
  })),
]);

const serviceOptions = computed(() => [
  { label: "请选择服务", value: "" },
  ...props.services.map(service => ({
    label: `${service.name}${service.code ? ` (${service.code})` : ""}`,
    value: String(service.id),
  })),
]);

const exactProductOptions = computed(() => {
  const selectedId = Number(props.modelValue.smsCodeGgProductId || 0);
  const options = props.products.map(product => ({
    label: productLabel(product),
    value: String(product.id),
  }));
  if (selectedId > 0 && !options.some(option => option.value === String(selectedId))) {
    options.unshift({ label: `已保存的精确产品 #${selectedId}`, value: String(selectedId) });
  }
  return [{ label: "请选择精确产品", value: "" }, ...options];
});

const catalogProductOptions = computed(() => {
  const selectedId = Number(props.modelValue.smsCodeGgCatalogProductId || 0);
  const seen = new Set<number>();
  const options = props.products
    .filter(product => product.catalogProductId > 0)
    .filter((product) => {
      if (seen.has(product.catalogProductId)) {
        return false;
      }
      seen.add(product.catalogProductId);
      return true;
    })
    .map(product => ({
      label: `目录产品 #${product.catalogProductId} · 当前约 $${product.priceUsd} · 可用 ${product.available}`,
      value: String(product.catalogProductId),
    }));
  if (selectedId > 0 && !options.some(option => option.value === String(selectedId))) {
    options.unshift({ label: `已保存的目录产品 #${selectedId}`, value: String(selectedId) });
  }
  return [{ label: "请选择目录产品", value: "" }, ...options];
});

const operatorOptions = computed(() => [
  { label: "自动选择运营商", value: "0" },
  ...props.operators
    .filter(operator => operator.id > 0)
    .map(operator => ({
      label: `${operator.name}${operator.code ? ` (${operator.code})` : ""}`,
      value: String(operator.id),
    })),
]);

function productLabel(product: SmsCodeGgProduct): string {
  const operator = product.operatorName ? ` · ${product.operatorName}` : "";
  return `$${product.priceUsd} · 可用 ${product.available}${operator} · #${product.id}`;
}

function updateField<K extends keyof IntegrationSettings>(key: K, value: IntegrationSettings[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}

function selectCountry(value: unknown): void {
  emit("update:modelValue", {
    ...props.modelValue,
    smsCodeGgCountryId: Number(value || 0),
    smsCodeGgPlatformId: 0,
    smsCodeGgProductId: 0,
    smsCodeGgCatalogProductId: 0,
    smsCodeGgOperatorId: 0,
  });
}

function selectService(value: unknown): void {
  emit("update:modelValue", {
    ...props.modelValue,
    smsCodeGgPlatformId: Number(value || 0),
    smsCodeGgProductId: 0,
    smsCodeGgCatalogProductId: 0,
    smsCodeGgOperatorId: 0,
  });
}

function selectExactProduct(value: unknown): void {
  const productId = Number(value || 0);
  emit("update:modelValue", {
    ...props.modelValue,
    smsCodeGgProductId: productId,
    smsCodeGgCatalogProductId: 0,
    smsCodeGgOperatorId: 0,
    smsCodeGgMinPrice: "",
    smsCodeGgMaxPrice: "",
    smsCodeGgPreferProvider: "",
    smsCodeGgPolicy: "cheapest",
  });
}

function selectCatalogProduct(value: unknown): void {
  emit("update:modelValue", {
    ...props.modelValue,
    smsCodeGgProductId: 0,
    smsCodeGgCatalogProductId: Number(value || 0),
  });
}
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-4">
    <AppFormField label="SMSCode API Token" class="lg:col-span-2">
      <BaseInput :model-value="props.modelValue.smsCodeGgApiKey" type="password" placeholder="sc_live_..." @update:model-value="updateField('smsCodeGgApiKey', String($event))" />
    </AppFormField>
    <AppFormField label="API Origin" class="lg:col-span-2" help="SDK 会自行使用 v2；此处不要填写 /v2。">
      <BaseInput :model-value="props.modelValue.smsCodeGgBaseUrl" placeholder="https://api.smscode.gg" @update:model-value="updateField('smsCodeGgBaseUrl', String($event))" />
    </AppFormField>
    <AppFormField label="国家">
      <BaseSelect :model-value="String(props.modelValue.smsCodeGgCountryId || '')" :options="countryOptions" searchable search-placeholder="搜索国家" :disabled="!hasApiKey || props.countriesLoading" @update:model-value="selectCountry" />
    </AppFormField>
    <AppFormField label="服务">
      <BaseSelect :model-value="String(props.modelValue.smsCodeGgPlatformId || '')" :options="serviceOptions" searchable search-placeholder="搜索服务" :disabled="!hasCountry || props.servicesLoading" @update:model-value="selectService" />
    </AppFormField>
    <AppFormField label="精确产品" help="固定当前价格层级；与目录产品二选一。" class="lg:col-span-2">
      <BaseSelect :model-value="String(props.modelValue.smsCodeGgProductId || '')" :options="exactProductOptions" searchable search-placeholder="搜索价格、运营商或 ID" :disabled="!hasPlatform || props.productsLoading" @update:model-value="selectExactProduct" />
    </AppFormField>
    <AppFormField label="目录产品" help="按策略和价格范围自动路由；与精确产品二选一。" class="lg:col-span-2">
      <BaseSelect :model-value="String(props.modelValue.smsCodeGgCatalogProductId || '')" :options="catalogProductOptions" :disabled="!hasPlatform || props.productsLoading" @update:model-value="selectCatalogProduct" />
    </AppFormField>
    <template v-if="usesCatalogProduct">
      <AppFormField label="运营商">
        <BaseSelect :model-value="String(props.modelValue.smsCodeGgOperatorId || 0)" :options="operatorOptions" searchable search-placeholder="搜索运营商" :disabled="props.operatorsLoading" @update:model-value="updateField('smsCodeGgOperatorId', Number($event))" />
      </AppFormField>
      <AppFormField label="偏好供应商代码" help="官方 catalog 不提供供应商枚举，可留空。">
        <BaseInput :model-value="props.modelValue.smsCodeGgPreferProvider" placeholder="留空" @update:model-value="updateField('smsCodeGgPreferProvider', String($event))" />
      </AppFormField>
      <AppFormField label="最低单价（USD）">
        <BaseInput :model-value="props.modelValue.smsCodeGgMinPrice" inputmode="decimal" placeholder="留空" @update:model-value="updateField('smsCodeGgMinPrice', String($event))" />
      </AppFormField>
      <AppFormField label="最高单价（USD）">
        <BaseInput :model-value="props.modelValue.smsCodeGgMaxPrice" inputmode="decimal" placeholder="留空" @update:model-value="updateField('smsCodeGgMaxPrice', String($event))" />
      </AppFormField>
      <AppFormField label="选择策略">
        <BaseSelect :model-value="props.modelValue.smsCodeGgPolicy" :options="policyOptions" @update:model-value="updateField('smsCodeGgPolicy', $event === 'best_success' ? 'best_success' : 'cheapest')" />
      </AppFormField>
    </template>
    <AppFormField label="验证码轮询次数">
      <BaseInput :model-value="props.modelValue.smsCodeGgPollAttempts" type="number" placeholder="48" @update:model-value="updateField('smsCodeGgPollAttempts', Number($event))" />
    </AppFormField>
    <AppFormField label="轮询间隔（毫秒）">
      <BaseInput :model-value="props.modelValue.smsCodeGgPollIntervalMs" type="number" placeholder="5000" @update:model-value="updateField('smsCodeGgPollIntervalMs', Number($event))" />
    </AppFormField>
    <div class="rounded-(--ui-radius-sm) bg-control px-3 py-2.5 text-xs leading-5 text-foreground-muted shadow-ui-inset lg:col-span-4">
      首次填写 Token 后先保存一次，系统会通过官方 SDK 读取可用国家、服务、产品和运营商。选择 Colombia → OpenAI (ChatGPT) 后，价格层级会直接显示在精确产品下拉中。
    </div>
  </div>
</template>
