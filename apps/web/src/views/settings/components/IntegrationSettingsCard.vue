<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings } from "@/api/settings/type";
import { mailOptions } from "../constants";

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
      <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
        <span class="h-2 w-2 rounded-full bg-(--ui-info)"></span>
        <span>邮件配置</span>
      </div>
      <div class="max-w-xl space-y-2">
        <div class="max-w-sm">
          <label class="text-xs text-(--ui-text-muted)">邮件供应商</label>
          <div class="mt-2">
            <BaseSelect
              :model-value="props.modelValue.mailProvider"
              :options="mailOptions"
              size="sm"
              @update:model-value="updateField('mailProvider', String($event))"
            />
          </div>
        </div>

        <div v-if="props.modelValue.mailProvider === 'cfworker'" class="grid max-w-xl gap-3">
          <div>
            <label class="text-xs text-(--ui-text-muted)">服务地址 / API URL</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.mailApiBase"
                placeholder="https://mail.example.com"
                size="sm"
                @update:model-value="updateField('mailApiBase', String($event))"
              />
            </div>
          </div>
          <div>
            <label class="text-xs text-(--ui-text-muted)">管理员邮箱</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.mailAdminEmail"
                placeholder="admin@example.com"
                size="sm"
                @update:model-value="updateField('mailAdminEmail', String($event))"
              />
            </div>
          </div>
          <div>
            <label class="text-xs text-(--ui-text-muted)">管理员密码/Token</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.mailAdminPassword"
                type="password"
                placeholder="********"
                size="sm"
                @update:model-value="updateField('mailAdminPassword', String($event))"
              />
            </div>
          </div>
          <div>
            <label class="text-xs text-(--ui-text-muted)">主域名</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.mailDomain"
                placeholder="example.com"
                size="sm"
                @update:model-value="updateField('mailDomain', String($event))"
              />
            </div>
          </div>
        </div>

        <div v-if="props.modelValue.mailProvider === 'mailpool'" class="text-xs text-(--ui-text-muted)">
          邮箱池资源已独立，去
          <router-link class="text-(--ui-info)" to="/resources">资源页</router-link>
          管理。
        </div>
      </div>
    </section>

    <section class="space-y-3 border-t border-(--ui-border) pt-3">
      <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
        <span class="h-2 w-2 rounded-full bg-(--ui-success)"></span>
        <span>Sub2API</span>
      </div>
      <div class="max-w-xl space-y-2">
        <div>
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
        <div>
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
        <div>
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

    <div class="shrink-0 pt-2 pb-4">
      <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
        {{ props.saving ? "保存中..." : "保存配置" }}
      </BaseButton>
    </div>
  </BaseCard>
</template>
