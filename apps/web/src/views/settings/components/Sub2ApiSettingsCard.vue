<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
import BaseCheckbox from "@/components/ui/BaseCheckbox.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import type { IntegrationSettings, Sub2ApiGroup } from "@/api/settings/type";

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
      </div>
    </section>

  </BaseCard>
</template>
