<script setup lang="ts">
import { shallowRef, watch } from "vue";

import BaseButton from "@/components/ui/BaseButton.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import BaseTextarea from "@/components/ui/BaseTextarea.vue";
import type { IntegrationSettings } from "@/api/settings/type";
import { mailOptions } from "../constants";

const props = defineProps<{
  modelValue: IntegrationSettings;
  saving: boolean;
  providerId?: "openai" | "grok";
}>();

const emit = defineEmits<{
  "update:modelValue": [IntegrationSettings];
  save: [];
}>();

const catchmailDomainsText = shallowRef("");

watch(
  () => props.modelValue.mailCatchmailDomains,
  (domains) => {
    const normalized = domains.join("\n");
    if (parseCatchmailDomains(catchmailDomainsText.value).join("\n") !== normalized) {
      catchmailDomainsText.value = normalized;
    }
  },
  { immediate: true },
);

function updateField<K extends keyof IntegrationSettings>(key: K, value: IntegrationSettings[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}

function updateCatchmailDomains(value: string): void {
  catchmailDomainsText.value = value;
  updateField("mailCatchmailDomains", parseCatchmailDomains(value));
}

function parseCatchmailDomains(value: string): string[] {
  return value
    .split(/[\s,，]+/)
    .map(domain => domain.trim().replace(/^@/, "").replace(/\.+$/, "").toLowerCase())
    .filter(Boolean);
}
</script>

<template>
  <AppSection
    class="w-full"
    title="邮件通道"
    description="选择注册流程获取验证码邮件的方式。"
    icon="icon-[mdi--email-fast-outline]"
    padding="spacious"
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

        <template v-if="props.modelValue.mailProvider === 'catchmail'">
          <AppFormField label="服务地址" class="lg:col-span-2">
            <BaseInput
              :model-value="props.modelValue.mailCatchmailApiBase"
              placeholder="https://api.catchmail.io"
              @update:model-value="updateField('mailCatchmailApiBase', String($event))"
            />
          </AppFormField>
          <AppFormField label="自定义域名" class="lg:col-span-3">
            <BaseTextarea
              :model-value="catchmailDomainsText"
              :rows="3"
              placeholder="每行一个域名"
              @update:model-value="updateCatchmailDomains(String($event || ''))"
            />
          </AppFormField>
        </template>

        <div
          v-if="props.modelValue.mailProvider === 'mailpool' || props.modelValue.mailProvider === 'oauth-mailpool'"
          class="rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 text-xs leading-5 text-foreground-muted shadow-ui-inset lg:col-span-3"
        >
          {{ props.modelValue.mailProvider === "oauth-mailpool" ? "OAuth 邮箱池资源已独立，去" : "邮箱池资源已独立，去" }}
          <router-link
            class="font-semibold text-primary hover:underline"
            :to="props.providerId ? `/providers/${props.providerId}/mailboxes` : '/providers/openai/mailboxes'"
          >邮箱资源</router-link>
          管理。
        </div>
      </div>
  </AppSection>
</template>
