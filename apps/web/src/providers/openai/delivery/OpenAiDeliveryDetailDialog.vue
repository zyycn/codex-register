<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import { formatChinaTime } from "@/lib/datetime";

import type { OpenAiDeliveryDetail } from "./delivery.types";

const props = defineProps<{
  open: boolean;
  detail: OpenAiDeliveryDetail | null;
  loading: boolean;
}>();

const emit = defineEmits<{
  close: [];
}>();

const revealed = shallowRef(false);
const copied = shallowRef(false);
const credentialLabel = computed(() => props.detail?.credentialType === "agent_identity"
  ? "Agent Identity"
  : "Codex OAuth");
const visibleAccountPassword = computed(() => revealed.value
  ? props.detail?.account.password || ""
  : maskSecret(props.detail?.account.password));
const visibleJson = computed(() => {
  if (!props.detail) {
    return "";
  }
  if (revealed.value) {
    return props.detail.rawJson;
  }
  return `${JSON.stringify(redactSecrets(props.detail.credential), null, 2)}\n`;
});

watch(
  () => props.open,
  (open) => {
    if (open) {
      revealed.value = false;
      copied.value = false;
    }
  },
);

async function copyCredential(): Promise<void> {
  if (!props.detail) {
    return;
  }
  await navigator.clipboard.writeText(props.detail.rawJson);
  copied.value = true;
}

function downloadCredential(): void {
  if (!props.detail) {
    return;
  }
  const blob = new Blob([props.detail.rawJson], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `openai-${props.detail.credentialType}-${props.detail.runId}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSecrets);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
    key,
    isSecretKey(key) ? maskSecret(entry) : redactSecrets(entry),
  ]));
}

function isSecretKey(key: string): boolean {
  return /(?:^|_)(?:access_token|refresh_token|id_token|private_key|password|secret|cookie)(?:$|_)/i.test(key);
}

function maskSecret(value: unknown): string {
  const text = String(value || "");
  if (!text) {
    return "";
  }
  return text.length <= 8 ? "********" : `${text.slice(0, 4)}${"*".repeat(12)}${text.slice(-4)}`;
}
</script>

<template>
  <BaseDialog
    :open="props.open"
    :title="props.detail?.account.email || '交付详情'"
    :description="props.detail ? `${props.detail.runId} · ${credentialLabel}` : '正在读取完整交付数据'"
    max-width-class="max-w-5xl"
    @close="emit('close')"
  >
    <template #actions>
      <AppStatusBadge v-if="props.detail" :tone="props.detail.credentialType === 'agent_identity' ? 'info' : 'success'">
        {{ credentialLabel }}
      </AppStatusBadge>
    </template>

    <div v-if="props.loading" class="grid gap-3" aria-label="正在读取交付详情">
      <div v-for="index in 4" :key="index" class="h-14 animate-pulse rounded-(--ui-radius-sm) bg-control-active shadow-ui-inset" />
    </div>

    <div v-else-if="props.detail" class="grid gap-4">
      <section class="grid gap-2" aria-labelledby="openai-account-data-title">
        <div class="flex items-center justify-between gap-3">
          <h3 id="openai-account-data-title" class="text-sm font-bold text-foreground">账号数据</h3>
          <span class="font-mono text-xs text-foreground-faint">{{ formatChinaTime(props.detail.account.createdAt) }}</span>
        </div>
        <dl class="grid gap-x-4 gap-y-3 rounded-(--ui-radius-sm) bg-surface p-3 shadow-ui-inset sm:grid-cols-2 lg:grid-cols-3">
          <div class="min-w-0"><dt class="text-xs text-foreground-faint">邮箱</dt><dd class="mt-1 truncate font-mono text-xs text-foreground" :title="props.detail.account.email">{{ props.detail.account.email }}</dd></div>
          <div class="min-w-0"><dt class="text-xs text-foreground-faint">密码</dt><dd class="mt-1 truncate font-mono text-xs text-foreground" :title="revealed ? props.detail.account.password : ''">{{ visibleAccountPassword }}</dd></div>
          <div class="min-w-0"><dt class="text-xs text-foreground-faint">姓名</dt><dd class="mt-1 truncate text-[13px] text-foreground">{{ props.detail.account.name }}</dd></div>
          <div class="min-w-0"><dt class="text-xs text-foreground-faint">生日</dt><dd class="mt-1 font-mono text-xs text-foreground">{{ props.detail.account.birthdate }}</dd></div>
          <div class="min-w-0"><dt class="text-xs text-foreground-faint">状态</dt><dd class="mt-1 text-[13px] text-foreground">{{ props.detail.account.status }}</dd></div>
          <div class="min-w-0"><dt class="text-xs text-foreground-faint">Sub2API</dt><dd class="mt-1 text-[13px] text-foreground">{{ props.detail.account.sub2apiStatus || "未交付" }}</dd></div>
        </dl>
      </section>

      <section class="grid min-h-0 gap-2" aria-labelledby="openai-credential-data-title">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="openai-credential-data-title" class="text-sm font-bold text-foreground">凭据 JSON</h3>
            <p class="mt-0.5 text-xs text-foreground-muted">Agent Identity 保持 probe 导出格式。</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <BaseButton variant="outline" size="sm" @click="revealed = !revealed">
              <AppIcon :name="revealed ? 'icon-[mdi--eye-off-outline]' : 'icon-[mdi--eye-outline]'" :size="15" />
              {{ revealed ? "隐藏敏感值" : "显示敏感值" }}
            </BaseButton>
            <BaseButton variant="outline" size="sm" @click="copyCredential">
              <AppIcon name="icon-[mdi--content-copy]" :size="15" />
              {{ copied ? "已复制" : "复制 JSON" }}
            </BaseButton>
            <BaseButton variant="primary" size="sm" @click="downloadCredential">
              <AppIcon name="icon-[mdi--download-outline]" :size="15" />
              下载 JSON
            </BaseButton>
          </div>
        </div>
        <pre class="max-h-[26rem] overflow-auto rounded-(--ui-radius-sm) bg-control-active p-3 font-mono text-[11px] leading-5 whitespace-pre-wrap wrap-break-word text-foreground shadow-ui-inset">{{ visibleJson }}</pre>
      </section>
    </div>
  </BaseDialog>
</template>
