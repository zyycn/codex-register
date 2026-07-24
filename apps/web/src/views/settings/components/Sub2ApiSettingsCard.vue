<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import AppSection from "@/components/page/AppSection.vue";
import AppSubsection from "@/components/page/AppSubsection.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import type { IntegrationSettings, Sub2ApiGroup } from "@/api/settings/type";

const props = defineProps<{
  providerId?: "openai" | "grok";
  modelValue: IntegrationSettings;
  saving: boolean;
  groups: Sub2ApiGroup[];
  loadingGroups: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [IntegrationSettings];
  save: [];
  loadGroups: [];
}>();

function updateField<K extends keyof IntegrationSettings>(key: K, value: IntegrationSettings[K]): void {
  emit("update:modelValue", {
    ...props.modelValue,
    [key]: value,
  });
}

function selectedGroupIds(): string[] {
  return props.modelValue.sub2apiGroupIds
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);
}

function updateGroup(id: number, enabled: boolean): void {
  const idText = String(id);
  const current = selectedGroupIds();
  const next = enabled
    ? [...current, idText]
    : current.filter(item => item !== idText);
  updateField("sub2apiGroupIds", Array.from(new Set(next)).join(","));
}
</script>

<template>
  <AppSection
    class="w-full"
    title="凭据交付"
    :description="props.providerId === 'openai'
      ? '配置 OpenAI 的 Sub2API 与 CPR 交付目标，启用后任务完成即自动推送。'
      : '维护 Sub2API 与 CPR 的连接信息；任务是否交付由创建任务时选择。'"
    icon="icon-[mdi--tray-arrow-up]"
    padding="spacious"
  >
    <template #actions>
      <BaseButton variant="primary" :loading="props.saving" @click="emit('save')">保存交付配置</BaseButton>
    </template>

    <div
      class="grid items-stretch gap-4"
      :class="props.providerId ? 'grid-cols-1' : 'xl:grid-cols-[minmax(0,1.35fr)_minmax(22rem,0.65fr)]'"
    >
      <AppSubsection
        class="h-full"
        title="Sub2API"
        :description="props.providerId === 'openai'
          ? '接收 Codex OAuth 与 Agent Identity，重复账号自动更新。'
          : '接收 Grok OAuth 凭据，并为直接交付提供目标分组。'"
        icon="icon-[mdi--database-arrow-up-outline]"
        tone="raised"
        body-class="grid gap-5"
      >
        <template #actions>
          <BaseCheckbox
            :model-value="props.modelValue.sub2apiEnabled"
            @update:model-value="updateField('sub2apiEnabled', Boolean($event))"
          >启用 Sub2API</BaseCheckbox>
        </template>

        <div class="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(15rem,0.72fr)_9rem]">
          <AppFormField label="服务地址">
            <BaseInput
              :model-value="props.modelValue.sub2apiApiUrl"
              placeholder="https://sub2api.example.com"
              @update:model-value="updateField('sub2apiApiUrl', String($event))"
            />
          </AppFormField>
          <AppFormField label="管理密钥">
            <BaseInput
              type="password"
              :model-value="props.modelValue.sub2apiApiKey"
              placeholder="admin key"
              @update:model-value="updateField('sub2apiApiKey', String($event))"
            />
          </AppFormField>
          <AppFormField label="账号优先级">
            <BaseInput
              type="number"
              :model-value="props.modelValue.sub2apiAccountPriority"
              @update:model-value="updateField('sub2apiAccountPriority', Math.max(0, Math.round(Number($event) || 0)))"
            />
          </AppFormField>
        </div>

        <div class="min-w-0">
          <div class="mb-2.5 flex min-w-0 flex-wrap items-end justify-between gap-3">
            <div class="min-w-0">
              <div class="text-xs font-semibold text-foreground-soft">默认分组</div>
              <div class="mt-0.5 text-[11px] leading-4 text-foreground-muted">
                {{ props.providerId === "openai" ? "OAuth 与 Agent Identity 共用，创建任务时可调整。" : "创建任务时仍可改选交付目标。" }}
              </div>
            </div>
            <BaseButton size="sm" variant="outline" :loading="props.loadingGroups" @click="emit('loadGroups')">
              拉取分组
            </BaseButton>
          </div>
          <div class="min-w-0 rounded-(--ui-radius-sm) bg-surface p-2.5 shadow-ui-inset">
            <div v-if="props.groups.length" class="flex min-w-0 flex-wrap gap-2">
              <BaseCheckbox
                v-for="group in props.groups"
                :key="group.id"
                class="w-full sm:w-56"
                :model-value="selectedGroupIds().includes(String(group.id))"
                @update:model-value="updateGroup(group.id, Boolean($event))"
              >
                <span class="min-w-0 text-xs">
                  <span class="block truncate text-foreground" :title="group.name">{{ group.name }}</span>
                  <span class="font-mono tabular-nums text-foreground-faint">#{{ group.id }} · {{ group.activeAccountCount }}/{{ group.accountCount }}</span>
                </span>
              </BaseCheckbox>
            </div>
            <div v-else class="flex min-h-15 items-center justify-center text-xs text-foreground-faint">
              {{ props.loadingGroups ? "正在读取分组…" : "保存地址和密钥后拉取分组" }}
            </div>
          </div>
        </div>
      </AppSubsection>

      <AppSubsection
        class="h-full"
        title="CPR 导入"
        :description="props.providerId === 'grok'
          ? '导入 xAI OAuth 凭据，使用 Grok Provider 的独立连接。'
          : '按凭据类型导入 OpenAI OAuth 或 Agent Identity。'"
        icon="icon-[mdi--api]"
        tone="raised"
        body-class="grid gap-4"
      >
        <template #actions>
          <BaseCheckbox
            :model-value="props.modelValue.cprImportEnabled"
            @update:model-value="updateField('cprImportEnabled', Boolean($event))"
          >启用 CPR</BaseCheckbox>
        </template>

        <div class="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(15rem,0.72fr)]">
          <AppFormField label="导入地址">
            <BaseInput
              :model-value="props.modelValue.cprImportApiUrl"
              placeholder="https://cpr.example.com"
              @update:model-value="updateField('cprImportApiUrl', String($event))"
            />
          </AppFormField>
          <AppFormField label="管理密钥">
            <BaseInput
              type="password"
              :model-value="props.modelValue.cprImportAdminKey"
              @update:model-value="updateField('cprImportAdminKey', String($event))"
            />
          </AppFormField>
        </div>
      </AppSubsection>
    </div>
  </AppSection>
</template>
