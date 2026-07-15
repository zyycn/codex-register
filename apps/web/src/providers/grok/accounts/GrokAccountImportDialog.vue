<script setup lang="ts">
import { computed, useTemplateRef, watch } from "vue";

import AppIcon from "@/components/AppIcon.vue";
import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";

import type { GrokImportResult } from "../shared/grok.types";

const props = defineProps<{
  open: boolean;
  file: File | null;
  loading: boolean;
  error: string;
  result: GrokImportResult | null;
}>();

const emit = defineEmits<{
  close: [];
  selectFile: [file: File | null];
  submit: [];
}>();

const fileInput = useTemplateRef<HTMLInputElement>("fileInput");
const resultMetrics = computed(() => props.result
  ? [
      { label: "新增", value: props.result.imported },
      { label: "更新", value: props.result.updated },
      { label: "跳过", value: props.result.skipped },
      { label: "总计", value: props.result.total },
    ]
  : []);

watch(
  () => props.open,
  (open) => {
    if (!open && fileInput.value) {
      fileInput.value.value = "";
    }
  },
);

function chooseFile(): void {
  fileInput.value?.click();
}

function handleFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  emit("selectFile", input.files?.[0] || null);
}
</script>

<template>
  <BaseDialog
    :open="props.open"
    title="导入 Grok 账号池"
    description="读取 accounts_cli.txt，服务端会校验格式并保存凭据；接口只返回状态，不回显密码或令牌。"
    max-width-class="max-w-2xl"
    @close="emit('close')"
  >
    <div class="grid gap-3">
      <input ref="fileInput" class="sr-only" type="file" accept=".txt,text/plain" @change="handleFileChange" />

      <button
        type="button"
        class="flex min-h-36 w-full cursor-pointer flex-col items-center justify-center rounded-(--ui-radius-lg) bg-surface px-6 py-5 text-center shadow-ui-inset transition-[background-color,box-shadow] duration-150 hover:bg-control-hover hover:shadow-ui-raised active:shadow-ui-pressed focus-visible:outline-2 focus-visible:outline-(--ui-primary-end)"
        @click="chooseFile"
      >
        <AppIcon name="icon-[mdi--file-delimited-outline]" class="text-primary" :size="24" />
        <span class="mt-2 text-sm font-semibold text-foreground">{{ props.file?.name || "选择 accounts_cli.txt" }}</span>
        <span class="mt-1 text-xs text-foreground-muted">格式：email----password----sso，文件上限 2 MiB</span>
      </button>

      <AppInlineAlert v-if="props.error" tone="danger">{{ props.error }}</AppInlineAlert>

      <div v-if="props.result" class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div v-for="item in resultMetrics" :key="item.label" class="grid gap-1 rounded-(--ui-radius-sm) bg-surface px-3 py-2 shadow-ui-inset">
          <span class="text-xs text-foreground-muted">{{ item.label }}</span>
          <strong class="font-mono text-lg tabular-nums text-foreground">{{ item.value.toLocaleString() }}</strong>
        </div>
      </div>

      <div class="flex items-center justify-end gap-2 pt-1">
        <BaseButton variant="outline" :disabled="props.loading" @click="emit('close')">
          {{ props.result ? "完成" : "取消" }}
        </BaseButton>
        <BaseButton
          v-if="!props.result"
          variant="primary"
          :disabled="!props.file"
          :loading="props.loading"
          @click="emit('submit')"
        >确认导入</BaseButton>
      </div>
    </div>
  </BaseDialog>
</template>
