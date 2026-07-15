<script setup lang="ts">
import { computed } from "vue";

import AppProcessTrack from "@/components/process/AppProcessTrack.vue";

import type { GrokFlow } from "./grok.types";

const props = defineProps<{
  flow: GrokFlow;
}>();

const steps = computed(() => props.flow === "oauth-only"
  ? [
      { label: "账号池", detail: "领取邮箱密码", icon: "icon-[mdi--account-key-outline]" },
      { label: "指纹登录", detail: "浏览器登录 x.ai", icon: "icon-[mdi--fingerprint]" },
      { label: "PKCE OAuth", detail: "Sub2API 授权码链", icon: "icon-[mdi--shield-key-outline]" },
      { label: "凭据入库", detail: "保存凭据", icon: "icon-[mdi--database-outline]" },
      { label: "Sub2API", detail: "按策略交付", icon: "icon-[mdi--tray-arrow-up]" },
    ]
  : [
      { label: "邮箱资源", detail: "申请注册邮箱", icon: "icon-[mdi--email-plus-outline]" },
      { label: "注册 Grok", detail: "验证并创建账号", icon: "icon-[mdi--account-plus-outline]" },
      { label: "保存 SSO", detail: "记录登录凭据", icon: "icon-[mdi--cookie-lock-outline]" },
      { label: "PKCE OAuth", detail: "完成授权", icon: "icon-[mdi--shield-key-outline]" },
      { label: "凭据与交付", detail: "入库并交付", icon: "icon-[mdi--database-arrow-up-outline]" },
    ]);
</script>

<template>
  <AppProcessTrack
    :steps="steps"
    title="执行链路"
    :description="props.flow === 'oauth-only'
      ? '从账号领取到 OAuth 凭据交付。'
      : '从邮箱申请到新账号凭据交付。'"
  />
</template>
