<script setup lang="ts">
import { computed, ref, watch } from "vue";

import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import BaseTextarea from "@/components/ui/BaseTextarea.vue";
import type { MailboxImportInput } from "@/api/resources/type";

const props = defineProps<{
  open: boolean;
  importer: (items: MailboxImportInput[]) => Promise<{ items?: unknown[] }>;
  allowDuplicates?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  imported: [{ count: number }];
}>();

const rawText = ref("");
const importing = ref(false);

const parsedItems = computed<MailboxImportInput[]>(() => parseMailboxImportText(rawText.value));
const ignoredLineCount = computed(() => {
  const lines = splitImportLines(rawText.value);
  return Math.max(0, lines.length - parsedItems.value.length);
});

watch(
  () => props.open,
  (open) => {
    if (!open) {
      rawText.value = "";
      importing.value = false;
    }
  },
);

const close = () => {
  emit("close");
};

const submitImport = async () => {
  if (!parsedItems.value.length || importing.value) {
    return;
  }
  importing.value = true;
  try {
    const result = await props.importer(parsedItems.value);
    emit("imported", { count: Array.isArray(result.items) ? result.items.length : 0 });
    close();
  } finally {
    importing.value = false;
  }
};

function splitImportLines(input: string): string[] {
  return String(input || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function parseMailboxImportText(input: string): MailboxImportInput[] {
  const lines = splitImportLines(input);
  const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig;
  const items: MailboxImportInput[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const matches = Array.from(line.matchAll(emailPattern)).map((match) => String(match[0] || "").trim().toLowerCase());
    if (matches.length) {
      for (const email of matches) {
        if (!email || (!props.allowDuplicates && seen.has(email))) {
          continue;
        }
        seen.add(email);
        items.push({ email });
      }
    }
  }

  return items;
}
</script>

<template>
  <BaseDialog
    :open="props.open"
    title="批量导入邮箱"
    description="粘贴原始文本，系统只提取其中的邮箱地址。"
    max-width-class="max-w-6xl"
    @close="close"
  >
    <div class="grid h-[min(72vh,42rem)] items-stretch gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(22rem,0.85fr)]">
      <section class="flex h-full min-h-0 flex-col gap-4 overflow-hidden rounded-(--ui-radius-lg) bg-surface p-4.5 shadow-ui-raised">
        <div class="space-y-1">
          <h3 class="text-sm font-bold text-foreground">
            原始文本
          </h3>
          <p class="text-[13px] leading-5 text-foreground-muted">支持整段粘贴；默认去除重复邮箱。</p>
        </div>

        <div class="rounded-(--ui-radius-md) bg-control p-3 text-xs leading-6 text-foreground-muted shadow-ui-inset">
          <div class="font-semibold text-foreground">示例格式</div>
          <div class="mt-2 whitespace-pre-wrap font-mono text-xs text-foreground-soft">ooo
alpha.one@example.com
alias
bbq
beta.two@example.com</div>
        </div>

        <div class="min-h-0 flex-1 overflow-hidden">
          <BaseTextarea
            v-model="rawText"
            class="h-full min-h-full resize-none"
            placeholder="把原始文本粘贴到这里"
            size="sm"
            :rows="18"
            :auto-grow="false"
          />
        </div>

        <div class="flex flex-wrap gap-2">
          <AppStatusBadge tone="info" mono>
            识别 {{ parsedItems.length }} 个邮箱
          </AppStatusBadge>
          <AppStatusBadge mono>
            忽略约 {{ ignoredLineCount }} 行噪音
          </AppStatusBadge>
        </div>
      </section>

      <section class="flex h-full min-h-0 flex-col gap-4 overflow-hidden rounded-(--ui-radius-lg) bg-surface p-4.5 shadow-ui-raised">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="text-sm font-bold text-foreground">
              识别结果
            </h3>
            <p class="mt-1 text-[13px] leading-5 text-foreground-muted">
              只保留邮箱，重复项会自动去重，其余文本全部忽略。
            </p>
          </div>
          <BaseButton
            variant="primary"
            size="sm"
            class="shrink-0"
            :disabled="!parsedItems.length || importing"
            @click="submitImport"
          >
            确认入库 {{ parsedItems.length }} 个
          </BaseButton>
        </div>

        <div
          v-if="parsedItems.length"
          class="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto rounded-(--ui-radius-md) bg-control p-3 shadow-ui-inset"
        >
          <div
            v-for="item in parsedItems"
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
            title="等待粘贴邮箱"
            description="识别出的邮箱会显示在这里。"
            compact
          />
        </div>
      </section>
    </div>
  </BaseDialog>
</template>
