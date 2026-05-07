<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import type { IntegrationSettings } from "@/api/settings/type";

const props = defineProps<{
  modelValue: IntegrationSettings;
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
</script>

<template>
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4" padding="md">
    <section class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
            <span class="h-2 w-2 rounded-full bg-(--ui-success)"></span>
            <span>Sub2API</span>
          </div>
          <div class="text-xs text-(--ui-text-muted)">
            配置 refresh token 上传和分组同步。
          </div>
        </div>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存 Sub2API
        </BaseButton>
      </div>

      <div class="grid gap-3 border-t border-(--ui-border) pt-3 lg:grid-cols-3">
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">Sub2API URL</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.sub2apiApiUrl"
              placeholder="https://relay.example.com"
              size="sm"
              @update:model-value="updateField('sub2apiApiUrl', String($event))"
            />
          </div>
        </div>
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">Sub2API Key</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.sub2apiApiKey"
              type="password"
              placeholder="admin-..."
              size="sm"
              @update:model-value="updateField('sub2apiApiKey', String($event))"
            />
          </div>
        </div>
        <div class="min-w-0 lg:col-span-3">
          <label class="text-xs text-(--ui-text-muted)">Sub2API 分组 ID</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.sub2apiGroupIds"
              placeholder="8,9"
              size="sm"
              @update:model-value="updateField('sub2apiGroupIds', String($event))"
            />
          </div>
        </div>
      </div>
    </section>

  </BaseCard>
</template>
