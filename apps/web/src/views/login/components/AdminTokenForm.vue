<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";
import AppFormField from "@/components/form/AppFormField.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";

const token = defineModel<string>({ default: "" });

const props = withDefaults(defineProps<{
  error?: string;
  loading?: boolean;
}>(), {
  error: "",
  loading: false,
});

const emit = defineEmits<{
  submit: [];
}>();
</script>

<template>
  <form
    class="min-w-0 overflow-hidden rounded-(--ui-radius-lg) bg-surface-raised shadow-ui-float"
    novalidate
    @submit.prevent="emit('submit')"
  >
    <header class="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6">
      <div class="min-w-0">
        <div class="text-xs font-semibold text-primary">登录</div>
        <h2 class="mt-1.5 text-xl font-bold tracking-[-0.025em] text-foreground">管理令牌</h2>
        <p class="mt-1.5 text-[13px] leading-5 text-foreground-muted">进入工作区，继续管理任务、资源与凭据。</p>
      </div>
      <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft text-primary shadow-ui-soft">
        <AppIcon name="icon-[mdi--view-dashboard-variant-outline]" :size="19" aria-hidden="true" />
      </span>
    </header>

    <div class="grid gap-4 px-5 py-5 sm:px-6 sm:py-6">
      <AppFormField
        label="管理令牌"
        for="admin-token"
        :error="props.error"
        required
      >
        <template #default="{ errorId }">
          <BaseInput
            id="admin-token"
            v-model="token"
            name="admin-token"
            type="password"
            size="md"
            autocomplete="current-password"
            autocapitalize="off"
            spellcheck="false"
            :aria-describedby="props.error ? errorId : undefined"
            placeholder="输入 ADMIN_TOKEN"
            :disabled="props.loading"
          />
        </template>
      </AppFormField>

      <BaseButton
        type="submit"
        variant="primary"
        size="lg"
        :full="true"
        :loading="props.loading"
        :disabled="!token.trim()"
      >
        进入工作区
        <AppIcon name="icon-[mdi--arrow-right]" :size="17" aria-hidden="true" />
      </BaseButton>

      <p class="mx-auto max-w-sm text-center text-xs leading-5 text-foreground-faint">
        统一查看任务进度、资源状态与凭据交付，随时掌握当前运行情况。
      </p>
    </div>

  </form>
</template>
