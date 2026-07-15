<script setup lang="ts">
import AppProcessTrack from "@/components/process/AppProcessTrack.vue";

const steps = [
  { label: "邮箱资源", detail: "申请注册邮箱", icon: "icon-[mdi--email-plus-outline]" },
  { label: "注册账号", detail: "完成 OpenAI 账号注册", icon: "icon-[mdi--account-plus-outline]" },
  { label: "Codex OAuth", detail: "完成授权回调", icon: "icon-[mdi--shield-key-outline]" },
  { label: "凭据处理", detail: "保存并按配置导入 CPR", icon: "icon-[mdi--database-arrow-up-outline]" },
];
</script>

<template>
  <AppProcessTrack
    :steps="steps"
    title="执行链路"
    description="从账号注册到 Codex 凭据保存。"
  />
</template>
