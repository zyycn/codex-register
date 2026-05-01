<script setup lang="ts">
import { computed, ref, watch } from "vue";

import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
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
    });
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
    const result = await importMailboxEntries(generatedItems.value);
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
      <BaseCard class="flex h-full min-h-0 flex-col gap-4 overflow-hidden" padding="lg">
        <div class="grid gap-3">
          <div>
            <label class="text-xs text-(--ui-text-muted)">Authorization</label>
            <div class="mt-2">
              <BaseInput
                v-model="authorization"
                type="password"
                placeholder="Bearer eyJ..."
                size="sm"
                :disabled="generating || importing"
              />
            </div>
          </div>
          <div>
            <label class="text-xs text-(--ui-text-muted)">X-PP-RT</label>
            <div class="mt-2">
              <BaseInput
                v-model="refreshToken"
                type="password"
                placeholder="refresh token"
                size="sm"
                :disabled="generating || importing"
              />
            </div>
          </div>
          <div>
            <label class="text-xs text-(--ui-text-muted)">生成数量</label>
            <div class="mt-2">
              <BaseInput
                v-model="count"
                type="number"
                placeholder="10"
                size="sm"
                :disabled="generating || importing"
              />
            </div>
          </div>
        </div>

        <div v-if="errorMessage" class="rounded-(--ui-radius-sm) bg-[color-mix(in_srgb,var(--ui-danger)_12%,transparent)] px-3 py-2 text-xs leading-5 text-(--ui-danger)">
          {{ errorMessage }}
        </div>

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
      </BaseCard>

      <BaseCard class="flex h-full min-h-0 flex-col gap-4 overflow-hidden" padding="lg">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="text-xs uppercase tracking-[0.18em] text-(--ui-text-faint)">
              生成结果
            </div>
            <div class="mt-1 text-sm text-(--ui-text-muted)">
              当前生成 {{ generatedItems.length }} 个邮箱。
            </div>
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
          class="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto rounded-(--ui-radius-md) bg-(--ui-control) p-3"
        >
          <div
            v-for="item in generatedItems"
            :key="item.email"
            class="rounded-(--ui-radius-sm) bg-(--ui-control-hover) px-3 py-2 font-mono text-xs leading-5 text-(--ui-text) shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
          >
            {{ item.email }}
          </div>
        </div>

        <div
          v-else
          class="flex min-h-0 flex-1 items-center justify-center rounded-(--ui-radius-md) bg-(--ui-control) px-6 text-center text-sm text-(--ui-text-muted)"
        >
          点击生成后，这里会显示待入库的临时邮箱。
        </div>
      </BaseCard>
    </div>
  </BaseDialog>
</template>
