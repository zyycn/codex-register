<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseSelect from "@/components/ui/BaseSelect.vue";
import BaseTextarea from "@/components/ui/BaseTextarea.vue";
import type { AutomationSource, IntegrationSettings, OpenAiWorkspaceAction, Sub2ApiGroup } from "@/api/settings/type";

const props = defineProps<{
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

const sourceOptions: Array<{ label: string; value: AutomationSource }> = [
  { label: "OpenAI / Codex", value: "openai-codex" },
  { label: "OpenAI / ChatGPT Session", value: "openai-chatgpt" },
  { label: "Grok", value: "grok" },
];

const workspaceActionOptions: Array<{ label: string; value: OpenAiWorkspaceAction }> = [
  { label: "Request", value: "request" },
  { label: "Accept", value: "accept" },
];

const sourceCopy: Record<AutomationSource, {
  badge: string;
  title: string;
  detail: string;
  saveLabel: string;
}> = {
  "openai-codex": {
    badge: "OpenAI",
    title: "OpenAI / Codex",
    detail: "注册完成后保存 refresh token，并可导入 CPR。",
    saveLabel: "保存 OpenAI 来源",
  },
  "openai-chatgpt": {
    badge: "OpenAI",
    title: "OpenAI / ChatGPT Session",
    detail: "注册完成后直接读取已登录 session access token，可按配置触发 workspace request/accept。",
    saveLabel: "保存 ChatGPT 来源",
  },
  "grok": {
    badge: "Grok",
    title: "Grok",
    detail: "注册 x.ai 后提取 SSO Cookie；外部发布目标在下方配置。",
    saveLabel: "保存 Grok 来源",
  },
};

function currentSource(): AutomationSource {
  if (props.modelValue.automationSource === "grok") {
    return "grok";
  }
  if (props.modelValue.automationSource === "openai-chatgpt") {
    return "openai-chatgpt";
  }
  return "openai-codex";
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
  updateField("sub2apiGroupIds", normalizeGroupIds(next));
}

function normalizeGroupIds(values: string[]): string {
  const seen = new Set<string>();
  return values
    .map(value => String(value || "").trim())
    .filter((value) => {
      if (!value || seen.has(value)) {
        return false;
      }
      seen.add(value);
      return true;
    })
    .join(",");
}
</script>

<template>
  <BaseCard class="flex w-full break-inside-avoid flex-col gap-4" padding="md">
    <section class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-xs font-semibold text-(--ui-text-soft)">
            <span class="h-2 w-2 rounded-full bg-(--ui-success)"></span>
            <span>{{ sourceCopy[currentSource()].badge }}</span>
          </div>
          <div class="text-sm font-semibold text-(--ui-text)">{{ sourceCopy[currentSource()].title }}</div>
          <div class="text-xs text-(--ui-text-muted)">{{ sourceCopy[currentSource()].detail }}</div>
        </div>
        <BaseButton variant="primary" :disabled="props.saving" @click="emit('save')">
          {{ sourceCopy[currentSource()].saveLabel }}
        </BaseButton>
      </div>

      <div class="grid gap-3 border-t border-(--ui-border) pt-3 lg:grid-cols-3">
        <div class="min-w-0 lg:col-span-3">
          <label class="text-xs text-(--ui-text-muted)">账号来源</label>
          <div class="mt-2 max-w-md">
            <BaseSelect
              :model-value="currentSource()"
              :options="sourceOptions"
              size="sm"
              @update:model-value="updateField('automationSource', $event as AutomationSource)"
            />
          </div>
        </div>
      </div>

      <div v-if="currentSource() !== 'grok'" class="grid gap-3 border-t border-(--ui-border) pt-3 lg:grid-cols-3">
        <div class="min-w-0 lg:col-span-3">
          <div class="text-xs font-semibold text-(--ui-text-muted)">CPR 导入</div>
        </div>
        <div class="min-w-0 lg:col-span-2">
          <label class="text-xs text-(--ui-text-muted)">CPR Import URL</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.cprImportApiUrl"
              placeholder="https://relay.example.com/api/admin/accounts/import"
              size="sm"
              @update:model-value="updateField('cprImportApiUrl', String($event))"
            />
          </div>
        </div>
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">CPR Admin Key</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.cprImportAdminKey"
              type="password"
              placeholder="admin-..."
              size="sm"
              @update:model-value="updateField('cprImportAdminKey', String($event))"
            />
          </div>
        </div>
        <div class="min-w-0 lg:col-span-3 border-t border-(--ui-border) pt-3">
          <div class="text-xs font-semibold text-(--ui-text-muted)">Sub2API</div>
        </div>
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
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">新增账号优先级</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.sub2apiAccountPriority"
              type="number"
              placeholder="1"
              size="sm"
              @update:model-value="updateField('sub2apiAccountPriority', Math.max(0, Math.round(Number($event) || 0)))"
            />
          </div>
        </div>
        <div class="min-w-0 lg:col-span-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label class="text-xs text-(--ui-text-muted)">Sub2API 分组</label>
            <BaseButton size="sm" variant="outline" :loading="props.loadingGroups" @click="emit('loadGroups')">
              拉取分组
            </BaseButton>
          </div>
          <div class="mt-2 min-h-28 rounded-(--ui-radius-sm) border border-(--ui-border) bg-(--ui-surface-muted) p-2">
            <div v-if="props.groups.length" class="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              <BaseCheckbox
                v-for="group in props.groups"
                :key="group.id"
                :model-value="selectedGroupIds().includes(String(group.id))"
                class="w-full"
                @update:model-value="updateGroup(group.id, Boolean($event))"
              >
                <span class="block min-w-0 text-xs leading-snug">
                  <span class="block truncate text-(--ui-text)">{{ group.name }}</span>
                  <span class="block truncate text-(--ui-text-muted)">
                    #{{ group.id }} · {{ group.platform || "any" }} · {{ group.status || "unknown" }} · {{ group.activeAccountCount }}/{{ group.accountCount }}
                  </span>
                </span>
              </BaseCheckbox>
            </div>
            <div v-else class="flex h-24 items-center justify-center text-xs text-(--ui-text-faint)">
              {{ props.loadingGroups ? "正在拉取分组..." : "保存 URL 和 Key 后拉取真实分组" }}
            </div>
          </div>
        </div>
        <template v-if="currentSource() === 'openai-chatgpt'">
          <div class="min-w-0">
            <label class="text-xs text-(--ui-text-muted)">Workspace 动作</label>
            <div class="mt-2">
              <BaseSelect
                :model-value="props.modelValue.openaiChatgptWorkspaceAction"
                :options="workspaceActionOptions"
                size="sm"
                @update:model-value="updateField('openaiChatgptWorkspaceAction', $event as OpenAiWorkspaceAction)"
              />
            </div>
          </div>
          <div class="min-w-0 lg:col-span-2">
            <label class="text-xs text-(--ui-text-muted)">Workspace ID</label>
            <div class="mt-2">
              <BaseTextarea
                :model-value="props.modelValue.openaiChatgptWorkspaceIds"
                placeholder="多个 ID 用英文逗号或换行分隔"
                :rows="4"
                @update:model-value="updateField('openaiChatgptWorkspaceIds', String($event))"
              />
            </div>
            <div class="mt-2 text-xs text-(--ui-text-faint)">
              当前来源会在拿到 ChatGPT 登录态后，按这里的 ID 顺序执行 {{ props.modelValue.openaiChatgptWorkspaceAction }}。
            </div>
          </div>
        </template>
      </div>

      <div v-else class="grid gap-3 border-t border-(--ui-border) pt-3 lg:grid-cols-2">
        <div class="min-w-0 lg:col-span-2">
          <div class="text-xs font-semibold text-(--ui-text-muted)">发布目标：webchat2api</div>
        </div>
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">webchat2api URL</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.grokWebchat2ApiUrl"
              placeholder="https://webchat2api.example.com"
              size="sm"
              @update:model-value="updateField('grokWebchat2ApiUrl', String($event))"
            />
          </div>
        </div>
        <div class="min-w-0">
          <label class="text-xs text-(--ui-text-muted)">webchat2api Admin Key</label>
          <div class="mt-2">
            <BaseInput
              :model-value="props.modelValue.grokWebchat2ApiAdminKey"
              type="password"
              placeholder="admin-..."
              size="sm"
              @update:model-value="updateField('grokWebchat2ApiAdminKey', String($event))"
            />
          </div>
        </div>
      </div>
    </section>

  </BaseCard>
</template>
