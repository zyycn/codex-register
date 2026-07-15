<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";

const capabilities = [
  {
    icon: "icon-[mdi--tune-variant]",
    title: "资源配置",
    description: "集中维护邮箱、短信、代理和交付通道。",
  },
  {
    icon: "icon-[mdi--account-key-outline]",
    title: "注册与授权",
    description: "分别运行 Grok 与 OpenAI 的真实浏览器流程。",
  },
  {
    icon: "icon-[mdi--monitor-eye]",
    title: "运行观察",
    description: "查看浏览器画面、执行日志和最终凭据。",
  },
] as const;
</script>

<template>
  <section class="min-w-0">
    <div class="flex items-center gap-3">
      <span class="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-(--ui-radius-md) bg-surface-raised text-primary shadow-ui-raised">
        <AppIcon name="icon-[mdi--orbit-variant]" :size="22" aria-hidden="true" />
      </span>
      <div class="min-w-0">
        <div class="text-xs font-semibold text-primary">注册控制台</div>
        <div class="mt-0.5 text-sm text-foreground-muted">资源、授权与运行记录</div>
      </div>
    </div>

    <h1 class="mt-7 max-w-xl text-[2rem] leading-[1.12] font-bold tracking-[-0.035em] text-foreground sm:text-[2.5rem]">
      从资源准备到凭据交付，保持一条清晰链路。
    </h1>
    <p class="mt-4 max-w-xl text-sm leading-6 text-foreground-muted sm:text-[15px]">
      Grok 与 OpenAI 各自拥有独立工作区，共享运行资源与观察能力。进入后可直接启动流程或检查当前配置。
    </p>

    <ul class="mt-7 grid gap-2 rounded-(--ui-radius-lg) bg-surface-soft p-2 shadow-ui-inset" aria-label="控制台能力">
      <li
        v-for="item in capabilities"
        :key="item.title"
        class="flex items-center gap-3 rounded-(--ui-radius-md) bg-surface px-3 py-2.5 shadow-ui-soft"
      >
        <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-(--ui-radius-sm) bg-primary-soft text-primary shadow-ui-soft">
          <AppIcon :name="item.icon" :size="17" aria-hidden="true" />
        </span>
        <span class="min-w-0">
          <strong class="block text-[13px] leading-5 text-foreground">{{ item.title }}</strong>
          <span class="block text-xs leading-5 text-foreground-muted">{{ item.description }}</span>
        </span>
      </li>
    </ul>
  </section>
</template>
