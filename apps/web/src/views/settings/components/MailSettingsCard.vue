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
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
            <span class="h-2 w-2 rounded-full bg-(--ui-info)"></span>
            <span>邮件配置</span>
          </div>
          <div class="text-xs text-(--ui-text-muted)">
            配置注册流程使用的邮箱来源。
          </div>
        </div>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存邮件配置
        </BaseButton>
      </div>

      <div class="grid gap-3 border-t border-(--ui-border) pt-3 lg:grid-cols-3">
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">邮件供应商</label>
          <div class="mt-2">
            <BaseSelect
              :model-value="props.modelValue.mailProvider"
              :options="mailOptions"
              size="sm"
              @update:modelValue="updateField('mailProvider', String($event))"
            />
          </div>
        </div>

        <template v-if="props.modelValue.mailProvider === 'cfworker'">
          <div class="min-w-0 lg:col-span-2">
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
          <div class="min-w-0">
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
          <div class="min-w-0">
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
          <div class="min-w-0">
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
        </template>

        <div
          v-if="props.modelValue.mailProvider === 'mailpool' || props.modelValue.mailProvider === 'oauth-mailpool' || props.modelValue.mailProvider === 'sub2api-error-mailpool'"
          class="text-xs text-(--ui-text-muted) lg:col-span-3"
        >
          <template v-if="props.modelValue.mailProvider === 'sub2api-error-mailpool'">
            从 Sub2API 异常邮箱池自动拉取错误账号，使用自建邮箱恢复 OAuth token，去
          </template>
          <template v-else>
            {{ props.modelValue.mailProvider === "oauth-mailpool" ? "OAuth 邮箱池资源已独立，去" : "邮箱池资源已独立，去" }}
          </template>
          <router-link class="text-(--ui-info)" to="/resources">资源页</router-link>
          管理。
        </div>
      </div>
    </section>

  </BaseCard>
</template>
