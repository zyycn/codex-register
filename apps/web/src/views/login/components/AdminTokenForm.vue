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
    <header class="ui-groove-bottom flex items-start justify-between gap-4 px-5 py-5 sm:px-6">
      <div class="min-w-0">
        <div class="text-xs font-semibold text-primary">管理端入口</div>
        <h2 class="mt-1.5 text-xl font-bold tracking-[-0.025em] text-foreground">验证管理令牌</h2>
        <p class="mt-1.5 text-[13px] leading-5 text-foreground-muted">令牌只保存在当前浏览器，用于访问本部署的管理接口。</p>
      </div>
      <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft text-primary shadow-ui-soft">
        <AppIcon name="icon-[mdi--shield-key-outline]" :size="19" aria-hidden="true" />
      </span>
    </header>

    <div class="grid gap-4 px-5 py-5 sm:px-6 sm:py-6">
      <AppFormField
        label="管理令牌"
        for="admin-token"
        help="对应服务端 ADMIN_TOKEN 配置。"
        :error="props.error"
        required
      >
        <template #default="{ helpId, errorId }">
          <BaseInput
            id="admin-token"
            v-model="token"
            name="admin-token"
            type="password"
            size="md"
            autocomplete="current-password"
            autocapitalize="off"
            spellcheck="false"
            :aria-describedby="props.error ? errorId : helpId"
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
        验证并进入
        <AppIcon name="icon-[mdi--arrow-right]" :size="17" aria-hidden="true" />
      </BaseButton>
    </div>

    <footer class="ui-groove-top flex items-center gap-2 px-5 py-3 text-xs text-foreground-muted sm:px-6">
      <AppIcon name="icon-[mdi--lock-outline]" :size="14" aria-hidden="true" />
      <span>验证成功后进入当前部署环境</span>
    </footer>
  </form>
</template>
