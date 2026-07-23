<script setup lang="ts">
import { computed } from "vue";

import AppProcessTrack from "@/components/process/AppProcessTrack.vue";

const props = defineProps<{
  agentIdentityEnabled: boolean;
}>();

const steps = computed(() => [
  { label: "邮箱资源", detail: "申请注册邮箱", icon: "icon-[mdi--email-plus-outline]" },
  { label: "注册账号", detail: "完成 OpenAI 账号注册", icon: "icon-[mdi--account-plus-outline]" },
  props.agentIdentityEnabled
    ? { label: "Agent Identity", detail: "交换 Agent 与任务身份", icon: "icon-[mdi--account-key-outline]" }
    : { label: "Codex OAuth", detail: "完成授权回调", icon: "icon-[mdi--shield-key-outline]" },
  {
    label: "凭据处理",
    detail: props.agentIdentityEnabled ? "保存 Agent Identity" : "保存并按配置导入 CPR",
    icon: "icon-[mdi--database-arrow-up-outline]",
  },
]);
</script>

<template>
  <AppProcessTrack
    :steps="steps"
    title="执行链路"
    :description="props.agentIdentityEnabled
      ? '从账号注册到 Agent Identity 保存。'
      : '从账号注册到 Codex 凭据保存。'"
  />
</template>
