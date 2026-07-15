<script setup lang="ts">
import { RouterLink } from "vue-router";

import AppIcon from "@/components/AppIcon.vue";
import AppSection from "@/components/page/AppSection.vue";

const links = [
  { to: "/resources", icon: "icon-[mdi--email-multiple-outline]", title: "邮箱资源", detail: "注册邮箱、OAuth 邮箱和恢复队列" },
  { to: "/settings?section=mail", icon: "icon-[mdi--email-fast-outline]", title: "邮件设置", detail: "验证码邮箱接口与域名" },
  { to: "/settings?section=sms", icon: "icon-[mdi--message-processing-outline]", title: "短信设置", detail: "接码供应商、国家与服务" },
  { to: "/settings?section=delivery", icon: "icon-[mdi--tray-arrow-up]", title: "交付设置", detail: "Sub2API 与 CPR 连接" },
  { to: "/settings?section=nodeProxy", icon: "icon-[mdi--transit-connection-variant]", title: "节点代理", detail: "Clash 策略组与可用节点" },
  { to: "/runs", icon: "icon-[mdi--history]", title: "运行档案", detail: "按账号、运行 ID 或错误查找" },
] as const;
</script>

<template>
  <AppSection
    title="资源与排查"
    description="启动前检查资源，运行后查看档案。"
    icon="icon-[mdi--toolbox-outline]"
    padding="compact"
  >
    <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      <RouterLink
        v-for="link in links"
        :key="link.to"
        :to="link.to"
        class="flex items-center gap-3 rounded-(--ui-radius-sm) bg-surface px-2.5 py-2 text-foreground-soft shadow-ui-soft transition-[color,background-color,box-shadow] duration-150 hover:bg-control-hover hover:text-primary hover:shadow-ui-raised active:shadow-ui-pressed"
      >
        <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-(--ui-radius-xs) bg-surface shadow-ui-inset">
          <AppIcon :name="link.icon" :size="15" aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1">
          <strong class="block text-[13px] text-foreground">{{ link.title }}</strong>
          <span class="block truncate text-xs text-foreground-muted">{{ link.detail }}</span>
        </span>
        <AppIcon name="icon-[mdi--chevron-right]" :size="15" class="text-foreground-faint" aria-hidden="true" />
      </RouterLink>
    </div>
  </AppSection>
</template>
