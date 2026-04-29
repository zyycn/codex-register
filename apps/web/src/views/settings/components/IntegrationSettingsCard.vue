<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import type { IntegrationSettings } from "@/api/settings/type";
import { mailOptions, smsOptions } from "../constants";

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
        <span class="h-2 w-2 rounded-full bg-(--ui-warning)"></span>
        <span>短信接码</span>
      </div>
      <div class="max-w-xl space-y-2">
        <div class="max-w-sm">
          <label class="text-xs text-(--ui-text-muted)">短信供应商</label>
          <div class="mt-2">
            <BaseSelect
              :model-value="props.modelValue.smsProvider"
              :options="smsOptions"
              size="sm"
              @update:model-value="updateField('smsProvider', String($event))"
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
          <div>
            <label class="text-xs text-(--ui-text-muted)">代理地址</label>
            <div class="mt-2">
              <BaseInput
                :model-value="props.modelValue.heroSmsProxyUrl"
                placeholder="http://127.0.0.1:7890"
                size="sm"
                @update:model-value="updateField('heroSmsProxyUrl', String($event))"
              />
            </div>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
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
              <label class="text-xs text-(--ui-text-muted)">国家代码</label>
              <div class="mt-2">
                <BaseInput
                  :model-value="props.modelValue.heroSmsCountry"
                  type="number"
                  placeholder="182"
                  size="sm"
                  @update:model-value="updateField('heroSmsCountry', Number($event))"
                />
              </div>
            </div>
          </div>
          <div class="grid gap-3 sm:grid-cols-3">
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
              <label class="text-xs text-(--ui-text-muted)">轮询次数</label>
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
              <label class="text-xs text-(--ui-text-muted)">轮询间隔 ms</label>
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
        </div>

        <div v-if="props.modelValue.smsProvider === 'none'" class="text-xs text-(--ui-text-muted)">
          不启用短信接码时，注册流程会继续使用现有邮箱验证路径。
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
