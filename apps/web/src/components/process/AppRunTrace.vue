<script setup lang="ts">
import type { RunLogEntry } from "@/api/runs/type";
import AppEmptyState from "@/components/feedback/AppEmptyState.vue";
import { formatChinaTime } from "@/lib/datetime";

const props = withDefaults(defineProps<{
  entries: RunLogEntry[];
  compact?: boolean;
  loading?: boolean;
  showRawData?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}>(), {
  compact: false,
  loading: false,
  showRawData: true,
  emptyTitle: "暂时没有运行事件",
  emptyDescription: "流程产生新事件后会显示在这里。",
});

const redundantDetails = new Set([
  "当前节点还在推进，日志有新动静会继续往下刷。",
  "这一段已经落稳了，后面的流程会继续自己往前推。",
  "这里冒了点小波动，先盯着下一步反馈，不急着乱动。",
  "这一步已经停住了，去看现场记录会比猜更准。",
]);

function message(entry: RunLogEntry): string {
  return entry.displayMessage || entry.message;
}

function detail(entry: RunLogEntry): string {
  const value = String(entry.displayDetail || "").trim();
  return redundantDetails.has(value) ? "" : value;
}

function fullTime(timestamp: string): string {
  return formatChinaTime(timestamp);
}

function clockTime(timestamp: string): string {
  const formatted = fullTime(timestamp);
  return formatted.includes(" ") ? formatted.slice(formatted.lastIndexOf(" ") + 1) : formatted;
}

function levelClass(entry: RunLogEntry): string {
  const level = entry.displayLevel || entry.level;
  if (level === "success") {
    return "text-success";
  }
  if (level === "warn" || level === "warning") {
    return "text-warning";
  }
  if (level === "error") {
    return "text-danger";
  }
  if (level === "action" || level === "step") {
    return "text-primary";
  }
  return "text-foreground";
}

function hasRawData(entry: RunLogEntry): boolean {
  return Boolean(
    entry.message !== message(entry)
    || Object.keys(entry.meta ?? {}).length > 0,
  );
}

function rawData(entry: RunLogEntry): string {
  return JSON.stringify({
    message: entry.message,
    meta: entry.meta ?? {},
  }, null, 2);
}
</script>

<template>
  <div
    v-if="props.loading"
    class="grid min-h-52 place-items-center content-center gap-3 text-foreground-muted"
    aria-live="polite"
  >
    <span class="icon-[mdi--loading] animate-spin text-2xl text-primary" aria-hidden="true" />
    <strong class="text-[13px] text-foreground">正在读取运行轨迹</strong>
  </div>

  <AppEmptyState
    v-else-if="props.entries.length === 0"
    compact
    class="min-h-52"
    icon="icon-[mdi--timeline-clock-outline]"
    :title="props.emptyTitle"
    :description="props.emptyDescription"
  />

  <ol v-else class="min-w-0" aria-label="运行事件时间线">
    <li
      v-for="(entry, index) in props.entries"
      :key="`${entry.timestamp}-${entry.message}-${index}`"
      class="ui-groove-bottom grid min-w-0 gap-2.5 px-3 py-2.5 last:shadow-none"
      :class="props.compact
        ? 'grid-cols-[4.25rem_minmax(0,1fr)]'
        : 'grid-cols-[9.5rem_minmax(0,1fr)] max-sm:grid-cols-1 max-sm:gap-1'"
    >
      <time
        class="pt-1 font-mono text-[10px] leading-4 tabular-nums text-foreground-faint"
        :datetime="entry.timestamp"
        :title="fullTime(entry.timestamp)"
      >
        {{ props.compact ? clockTime(entry.timestamp) : fullTime(entry.timestamp) }}
      </time>

      <div class="flex min-w-0 items-start gap-2.5">
        <span
          class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-(--ui-radius-xs) bg-surface text-[11px] shadow-ui-soft"
          aria-hidden="true"
        >
          {{ entry.displayEmoji || entry.emoji || "•" }}
        </span>
        <div class="min-w-0 flex-1">
          <div
            class="break-words text-[12px] leading-5 font-semibold"
            :class="levelClass(entry)"
          >
            {{ message(entry) }}
          </div>
          <p
            v-if="detail(entry)"
            class="mt-0.5 break-words text-[11px] leading-4 text-foreground-muted"
            :class="props.compact ? 'line-clamp-2' : ''"
          >
            {{ detail(entry) }}
          </p>
          <details v-if="props.showRawData && hasRawData(entry)" class="group mt-1.5">
            <summary
              class="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-(--ui-radius-xs) bg-surface px-2 py-1 text-[10px] font-semibold text-foreground-muted shadow-ui-soft transition-[color,box-shadow] hover:text-foreground hover:shadow-ui-raised active:shadow-ui-pressed [&::-webkit-details-marker]:hidden"
            >
              <span class="icon-[mdi--code-json] text-xs text-primary" aria-hidden="true" />
              原始数据
              <span class="icon-[mdi--chevron-down] text-xs transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <pre class="mt-2 max-w-full overflow-hidden rounded-(--ui-radius-xs) bg-surface p-2 font-mono text-[10px] leading-4 whitespace-pre-wrap text-foreground-soft shadow-ui-inset break-all">{{ rawData(entry) }}</pre>
          </details>
        </div>
      </div>
    </li>
  </ol>
</template>
