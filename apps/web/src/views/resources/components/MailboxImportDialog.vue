<script setup lang="ts">
import { computed, ref, watch } from "vue";

import BaseButton from "@/components/ui/BaseButton.vue";
import BaseCard from "@/components/ui/BaseCard.vue";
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
    title="智能识别导入"
    description="直接粘贴原始文本，只提取邮箱，其他内容全部忽略。"
    max-width-class="max-w-6xl"
    @close="close"
  >
    <div class="grid h-[min(72vh,42rem)] items-stretch gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(22rem,0.85fr)]">
      <BaseCard class="flex h-full min-h-0 flex-col gap-4 overflow-hidden" padding="lg">
        <div class="space-y-1">
          <div class="text-xs uppercase tracking-[0.18em] text-(--ui-text-faint)">
            原始文本
          </div>
          <div class="text-sm text-(--ui-text-muted)">
            支持整段粘贴。系统会自动提取所有邮箱并去重。
          </div>
        </div>

        <div class="rounded-(--ui-radius-md) bg-(--ui-control) p-3 text-xs leading-6 text-(--ui-text-muted)">
          <div class="font-medium text-(--ui-text)">支持像下面这种格式：</div>
          <div class="mt-2 whitespace-pre-wrap font-mono text-[11px] text-(--ui-text-soft)">ooo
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
          <span class="inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--ui-primary-start)_16%,transparent)] px-3 py-1 text-xs font-medium text-(--ui-text)">
            识别 {{ parsedItems.length }} 个邮箱
          </span>
          <span class="inline-flex items-center rounded-full bg-(--ui-control) px-3 py-1 text-xs text-(--ui-text-muted)">
            忽略约 {{ ignoredLineCount }} 行噪音
          </span>
        </div>
      </BaseCard>

      <BaseCard class="flex h-full min-h-0 flex-col gap-4 overflow-hidden" padding="lg">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="text-xs uppercase tracking-[0.18em] text-(--ui-text-faint)">
              识别结果
            </div>
            <div class="mt-1 text-sm text-(--ui-text-muted)">
              只保留邮箱，重复项会自动去重，其余文本全部忽略。
            </div>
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
          class="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto rounded-(--ui-radius-md) bg-(--ui-control) p-3"
        >
          <div
            v-for="item in parsedItems"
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
          粘贴文本后，这里会显示识别出的邮箱列表。
        </div>
      </BaseCard>
    </div>
  </BaseDialog>
</template>
