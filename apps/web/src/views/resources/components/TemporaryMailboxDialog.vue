<script setup lang="ts">
import { computed, ref, watch } from "vue";

import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import {
  generatePrivacyPortalMailboxEntries,
  importMailboxEntries,
} from "@/api/resources";
import type { MailboxImportInput } from "@/api/resources/type";

const PRIVACY_PORTAL_AUTHORIZATION_STORAGE_KEY = "privacy_portal_authorization";
const PRIVACY_PORTAL_REFRESH_TOKEN_STORAGE_KEY = "privacy_portal_refresh_token";

const props = defineProps<{
  open: boolean;
  providerId?: "openai" | "grok";
}>();

const emit = defineEmits<{
  close: [];
  imported: [{ count: number }];
}>();

const authorization = ref("");
const refreshToken = ref("");
const count = ref<number>(10);
const generatedItems = ref<MailboxImportInput[]>([]);
const generating = ref(false);
const importing = ref(false);
const errorMessage = ref("");

const normalizedCount = computed(() => {
  const parsed = Math.round(Number(count.value || 0));
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.max(0, parsed);
});

const canGenerate = computed(() => (
  Boolean(String(authorization.value || "").trim())
  && normalizedCount.value > 0
  && normalizedCount.value <= 200
  && !generating.value
  && !importing.value
));

const canImport = computed(() => generatedItems.value.length > 0 && !generating.value && !importing.value);

watch(
  () => props.open,
  (open) => {
    if (open) {
      loadStoredPrivacyPortalCredentials();
      return;
    }
    if (!open) {
      resetDialog();
    }
  },
);

watch(authorization, value => {
  writeStorageValue(PRIVACY_PORTAL_AUTHORIZATION_STORAGE_KEY, String(value || ""));
});

watch(refreshToken, value => {
  writeStorageValue(PRIVACY_PORTAL_REFRESH_TOKEN_STORAGE_KEY, String(value || ""));
});

function close(): void {
  emit("close");
}

async function generateMailboxes(): Promise<void> {
  if (!canGenerate.value) {
    return;
  }
  generating.value = true;
  errorMessage.value = "";
  generatedItems.value = [];
  try {
    const result = await generatePrivacyPortalMailboxEntries({
      authorization: authorization.value,
      refreshToken: refreshToken.value,
      count: normalizedCount.value,
    }, props.providerId);
    generatedItems.value = Array.isArray(result.items) ? result.items : [];
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error || "临时邮箱生成失败");
  } finally {
    generating.value = false;
  }
}

async function submitImport(): Promise<void> {
  if (!canImport.value) {
    return;
  }
  importing.value = true;
  errorMessage.value = "";
  try {
    const result = await importMailboxEntries(generatedItems.value, props.providerId);
    emit("imported", { count: Array.isArray(result.items) ? result.items.length : 0 });
    close();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error || "临时邮箱入库失败");
  } finally {
    importing.value = false;
  }
}

function resetDialog(): void {
  count.value = 10;
  generatedItems.value = [];
  generating.value = false;
  importing.value = false;
  errorMessage.value = "";
}

function loadStoredPrivacyPortalCredentials(): void {
  authorization.value = readStorageValue(PRIVACY_PORTAL_AUTHORIZATION_STORAGE_KEY);
  refreshToken.value = readStorageValue(PRIVACY_PORTAL_REFRESH_TOKEN_STORAGE_KEY);
}

function readStorageValue(key: string): string {
  if (typeof window === "undefined") {
    return "";
  }
  return window.localStorage.getItem(key) || "";
}

function writeStorageValue(key: string, value: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const normalized = value.trim();
  if (normalized) {
    window.localStorage.setItem(key, normalized);
    return;
  }
  window.localStorage.removeItem(key);
}
</script>

<template>
  <BaseDialog
    :open="props.open"
    title="临时邮箱"
    description="从 Privacy Portal 生成邮箱，确认后批量入库邮箱池。"
    max-width-class="max-w-5xl"
    @close="close"
  >
    <div class="grid h-[min(72vh,40rem)] items-stretch gap-4 lg:grid-cols-[minmax(20rem,0.8fr)_minmax(0,1.2fr)]">
      <section class="flex h-full min-h-0 flex-col gap-4 overflow-hidden rounded-(--ui-radius-lg) bg-surface p-4.5 shadow-ui-raised">
        <div class="grid gap-3">
          <AppFormField label="Authorization" help="Privacy Portal 请求使用的授权值。">
            <BaseInput
              v-model="authorization"
              type="password"
              placeholder="Bearer eyJ…"
              :disabled="generating || importing"
            />
          </AppFormField>
          <AppFormField label="X-PP-RT" help="可选的刷新凭据。">
            <BaseInput
              v-model="refreshToken"
              type="password"
              placeholder="refresh token"
              :disabled="generating || importing"
            />
          </AppFormField>
          <AppFormField label="生成数量" help="单次最多生成 200 个邮箱。">
            <BaseInput
              v-model="count"
              type="number"
              placeholder="10"
              :disabled="generating || importing"
            />
          </AppFormField>
        </div>

        <AppInlineAlert v-if="errorMessage" tone="danger">{{ errorMessage }}</AppInlineAlert>

        <div class="mt-auto flex flex-wrap gap-2">
          <BaseButton
            variant="primary"
            size="sm"
            :loading="generating"
            :disabled="!canGenerate"
            @click="generateMailboxes"
          >
            生成邮箱
          </BaseButton>
          <BaseButton
            variant="ghost"
            size="sm"
            :disabled="generating || importing"
            @click="close"
          >
            取消
          </BaseButton>
        </div>
      </section>

      <section class="flex h-full min-h-0 flex-col gap-4 overflow-hidden rounded-(--ui-radius-lg) bg-surface p-4.5 shadow-ui-raised">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="text-sm font-bold text-foreground">
              生成结果
            </h3>
            <p class="mt-1 text-[13px] leading-5 text-foreground-muted">
              当前生成 {{ generatedItems.length }} 个邮箱。
            </p>
          </div>
          <BaseButton
            variant="primary"
            size="sm"
            class="shrink-0"
            :loading="importing"
            :disabled="!canImport"
            @click="submitImport"
          >
            确认入库 {{ generatedItems.length }} 个
          </BaseButton>
        </div>

        <div
          v-if="generatedItems.length"
          class="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto rounded-(--ui-radius-md) bg-control p-3 shadow-ui-inset"
        >
          <div
            v-for="item in generatedItems"
            :key="item.email"
            class="rounded-(--ui-radius-sm) bg-surface px-3 py-2 font-mono text-xs leading-5 text-foreground shadow-ui-soft"
          >
            {{ item.email }}
          </div>
        </div>

        <div
          v-else
          class="min-h-0 flex-1 rounded-(--ui-radius-md) bg-control shadow-ui-inset"
        >
          <AppEmptyState
            title="尚未生成邮箱"
            description="填写左侧凭据并开始生成。"
            compact
          />
        </div>
      </section>
    </div>
  </BaseDialog>
</template>
