<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";

import AppIcon from "@/components/AppIcon.vue";
import AppInlineAlert from "@/components/feedback/AppInlineAlert.vue";
import AppStatusBadge from "@/components/feedback/AppStatusBadge.vue";
import AppSection from "@/components/page/AppSection.vue";
import BaseButton from "@/components/ui/BaseButton.vue";

import type {
  GrokReadinessCheck,
  GrokReadinessSnapshot,
} from "./grok.types";

const props = defineProps<{
  snapshot: GrokReadinessSnapshot | null;
  loading: boolean;
  error: string;
}>();

const emit = defineEmits<{
  refresh: [];
}>();

const readyCount = computed(() =>
  props.snapshot?.checks.filter(check => check.ready).length ?? 0,
);

const totalCount = computed(() => props.snapshot?.checks.length ?? 0);

function checkLink(check: GrokReadinessCheck): string | null {
  if (check.id === "accounts") {
    return "/providers/grok/accounts";
  }
  if (check.id === "mail") {
    return "/providers/grok/settings?section=mail";
  }
  if (check.id === "proxy") {
    return "/providers/grok/settings?section=nodeProxy";
  }
  if (check.id === "sub2api") {
    return "/providers/grok/settings?section=delivery";
  }
  return null;
}
</script>

<template>
  <AppSection
    title="启动检查"
    icon="icon-[mdi--clipboard-check-outline]"
    padding="compact"
    :busy="props.loading"
  >
    <template #actions>
      <BaseButton
        size="sm"
        variant="outline"
        icon-only
        :loading="props.loading"
        aria-label="刷新启动检查"
        title="刷新启动检查"
        @click="emit('refresh')"
      >
        <AppIcon name="icon-[mdi--refresh]" :size="15" aria-hidden="true" />
      </BaseButton>
    </template>

    <AppInlineAlert v-if="props.error" tone="danger" class="mb-3">
      {{ props.error }}
    </AppInlineAlert>

    <div v-if="props.snapshot" class="grid gap-2.5">
      <div class="flex min-w-0 items-center gap-3 rounded-(--ui-radius-sm) bg-surface px-3 py-2.5 shadow-ui-soft">
        <span
          class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft shadow-ui-soft"
          :class="props.snapshot.ready ? 'text-success' : 'text-danger'"
          aria-hidden="true"
        >
          <AppIcon :name="props.snapshot.ready ? 'icon-[mdi--check-decagram-outline]' : 'icon-[mdi--alert-decagram-outline]'" :size="17" />
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex min-w-0 items-center justify-between gap-2">
            <strong class="truncate text-[13px] text-foreground">
              {{ readyCount }} / {{ totalCount }} 项已就绪
            </strong>
            <AppStatusBadge :tone="props.snapshot.ready ? 'success' : 'danger'" dot>
              {{ props.snapshot.ready ? "可以启动" : "需要处理" }}
            </AppStatusBadge>
          </div>
          <p class="mt-0.5 truncate text-xs text-foreground-muted">
            {{ props.snapshot.ready ? "启动条件完整，可以创建任务。" : "处理阻断项后再创建任务。" }}
          </p>
        </div>
      </div>

      <div class="grid gap-1 rounded-(--ui-radius-sm) bg-surface p-1.5 shadow-ui-inset">
        <component
          :is="!check.ready && checkLink(check) ? RouterLink : 'div'"
          v-for="check in props.snapshot.checks"
          :key="check.id"
          :to="!check.ready && checkLink(check) ? checkLink(check) : undefined"
          class="flex min-w-0 items-center gap-2.5 rounded-(--ui-radius-xs) px-2 py-1.5 transition-[background-color,color,box-shadow] duration-150"
          :class="!check.ready && checkLink(check)
            ? 'cursor-pointer hover:bg-control-hover hover:shadow-ui-soft'
            : ''"
        >
          <span
            class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-(--ui-radius-xs) bg-surface shadow-ui-soft"
            :class="check.ready ? 'text-success' : check.blocking ? 'text-danger' : 'text-warning'"
            aria-hidden="true"
          >
            <AppIcon :name="check.ready ? 'icon-[mdi--check]' : 'icon-[mdi--alert-outline]'" :size="14" />
          </span>
          <span class="min-w-0 flex-1">
            <strong class="block truncate text-xs text-foreground">{{ check.label }}</strong>
            <span class="mt-0.5 block truncate text-[11px] text-foreground-muted" :title="check.detail">{{ check.detail }}</span>
          </span>
          <AppIcon
            v-if="!check.ready && checkLink(check)"
            name="icon-[mdi--chevron-right]"
            class="shrink-0 text-primary"
            :size="16"
            aria-hidden="true"
          />
        </component>
      </div>
    </div>

    <div v-else-if="props.loading" class="grid gap-2.5" aria-label="正在检查">
      <div class="h-14 animate-pulse rounded-(--ui-radius-sm) bg-control-active shadow-ui-inset" />
      <div class="grid gap-1 rounded-(--ui-radius-sm) bg-surface p-1.5 shadow-ui-inset">
        <div v-for="index in 5" :key="index" class="h-10 animate-pulse rounded-(--ui-radius-xs) bg-control-active" />
      </div>
    </div>
  </AppSection>
</template>
