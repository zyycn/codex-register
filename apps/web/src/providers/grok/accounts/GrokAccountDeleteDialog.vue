<script setup lang="ts">
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";

import type { GrokAccount } from "../shared/grok.types";

const props = defineProps<{
  account: GrokAccount | null;
  loading: boolean;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [];
}>();
</script>

<template>
  <BaseDialog
    :open="Boolean(props.account)"
    title="删除 Grok 账号"
    description="此操作会删除登录凭据、SSO 和 OAuth 凭据。"
    max-width-class="max-w-lg"
    @close="emit('close')"
  >
    <div class="grid gap-4">
      <div class="rounded-xl bg-surface-muted p-3">
        <div class="text-xs text-foreground-muted">待删除账号</div>
        <div class="mt-1 break-all font-mono text-sm text-foreground">{{ props.account?.email }}</div>
      </div>
      <div class="flex justify-end gap-2">
        <BaseButton variant="outline" :disabled="props.loading" @click="emit('close')">取消</BaseButton>
        <BaseButton variant="danger" :loading="props.loading" @click="emit('confirm')">确认删除</BaseButton>
      </div>
    </div>
  </BaseDialog>
</template>
