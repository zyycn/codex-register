<script setup lang="ts">
import { computed, onMounted, shallowRef } from "vue";
import { useRouter } from "vue-router";

import BaseThemeToggle from "@/components/ui/BaseThemeToggle.vue";
import {
  fetchDockerBuildTime,
  isDevBuild,
} from "@/lib/build-info";
import { formatChinaTime } from "@/lib/datetime";
import request from "@/lib/request";
import { useAuthStore } from "@/stores/auth";
import AdminTokenForm from "./components/AdminTokenForm.vue";
import LoginOverview from "./components/LoginOverview.vue";

const token = shallowRef("");
const errorMessage = shallowRef("");
const isSubmitting = shallowRef(false);
const auth = useAuthStore();
const router = useRouter();
const dockerBuildTime = shallowRef("");

const displayBuildTime = computed(() => dockerBuildTime.value);
const showBuildInfo = computed(() => isDevBuild() || Boolean(displayBuildTime.value));
const formattedChinaBuildTime = computed(() => formatChinaTime(displayBuildTime.value) || displayBuildTime.value);

const buildInfoTitle = computed(() => {
  if (isDevBuild()) {
    return "开发模式";
  }
  return `Docker 构建时间 ${formattedChinaBuildTime.value} CST`;
});

const buildInfoLabel = computed(() => {
  if (isDevBuild()) {
    return "Build dev";
  }
  return `Build ${formattedChinaBuildTime.value} CST`;
});

async function submit(): Promise<void> {
  const nextToken = token.value.trim();
  if (!nextToken || isSubmitting.value) {
    return;
  }
  errorMessage.value = "";
  isSubmitting.value = true;
  auth.setToken(nextToken);
  try {
    await request<{ ok: true }>({
      method: "GET",
      url: "/auth/verify",
    });
    await router.push("/");
  }
  catch {
    auth.clearToken();
    errorMessage.value = "管理令牌无效，请检查 ADMIN_TOKEN 配置后重试。";
  }
  finally {
    isSubmitting.value = false;
  }
}

onMounted(async () => {
  if (isDevBuild()) {
    return;
  }
  try {
    dockerBuildTime.value = await fetchDockerBuildTime();
  }
  catch {
    dockerBuildTime.value = "";
  }
});
</script>

<template>
  <main class="min-h-svh bg-canvas text-foreground">
    <div class="mx-auto flex min-h-svh w-full max-w-[72rem] flex-col px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
      <header class="flex shrink-0 items-center justify-between gap-4">
        <div class="text-sm font-bold tracking-[-0.015em]">注册控制台</div>
        <div class="flex items-center gap-2">
          <span
            v-if="showBuildInfo"
            class="hidden rounded-(--ui-radius-sm) bg-surface px-3 py-2 font-mono text-xs text-foreground-muted shadow-ui-soft sm:block"
            :title="buildInfoTitle"
          >
            {{ buildInfoLabel }}
          </span>
          <BaseThemeToggle />
        </div>
      </header>

      <section class="grid flex-1 items-center gap-10 py-10 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,0.72fr)] lg:gap-16 lg:py-14">
        <LoginOverview />
        <AdminTokenForm
          v-model="token"
          :error="errorMessage"
          :loading="isSubmitting"
          @submit="submit"
        />
      </section>

      <footer class="flex shrink-0 items-center justify-between gap-4 py-3 text-xs text-foreground-muted">
        <span>注册控制台</span>
        <span>Grok · OpenAI</span>
      </footer>
    </div>
  </main>
</template>
