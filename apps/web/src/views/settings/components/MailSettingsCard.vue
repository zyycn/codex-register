<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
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
  <AppSection
    class="w-full"
    title="邮件通道"
    description="选择注册流程获取验证码邮件的方式。"
    icon="icon-[mdi--email-fast-outline]"
  >
      <template #actions>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          保存邮件设置
        </BaseButton>
      </template>

      <div class="grid gap-4 lg:grid-cols-3">
        <AppFormField label="邮件供应商">
            <BaseSelect
              :model-value="props.modelValue.mailProvider"
              :options="mailOptions"
              @update:modelValue="updateField('mailProvider', String($event))"
            />
        </AppFormField>

        <template v-if="props.modelValue.mailProvider === 'cfworker'">
          <AppFormField label="服务地址" class="lg:col-span-2">
              <BaseInput
                :model-value="props.modelValue.mailApiBase"
                placeholder="https://mail.example.com"
                @update:model-value="updateField('mailApiBase', String($event))"
              />
          </AppFormField>
          <AppFormField label="管理员邮箱">
              <BaseInput
                :model-value="props.modelValue.mailAdminEmail"
                placeholder="admin@example.com"
                @update:model-value="updateField('mailAdminEmail', String($event))"
              />
          </AppFormField>
          <AppFormField label="管理员令牌">
              <BaseInput
                :model-value="props.modelValue.mailAdminPassword"
                type="password"
                placeholder="********"
                @update:model-value="updateField('mailAdminPassword', String($event))"
              />
          </AppFormField>
          <AppFormField label="邮箱域名">
              <BaseInput
                :model-value="props.modelValue.mailDomain"
                placeholder="example.com"
                @update:model-value="updateField('mailDomain', String($event))"
              />
          </AppFormField>
        </template>

        <div
          v-if="props.modelValue.mailProvider === 'mailpool' || props.modelValue.mailProvider === 'oauth-mailpool' || props.modelValue.mailProvider === 'sub2api-error-mailpool'"
          class="rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 text-xs leading-5 text-foreground-muted shadow-ui-inset lg:col-span-3"
        >
          <template v-if="props.modelValue.mailProvider === 'sub2api-error-mailpool'">
            从 Sub2API 异常邮箱池自动拉取错误账号，使用自建邮箱恢复 OAuth token，去
          </template>
          <template v-else>
            {{ props.modelValue.mailProvider === "oauth-mailpool" ? "OAuth 邮箱池资源已独立，去" : "邮箱池资源已独立，去" }}
          </template>
          <router-link class="font-semibold text-primary hover:underline" to="/resources">邮箱资源</router-link>
          管理。
        </div>
      </div>
  </AppSection>
</template>
