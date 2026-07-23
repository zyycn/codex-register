<script setup lang="ts">
import { computed, onMounted, shallowRef } from "vue";
import { useRouter } from "vue-router";

import BaseThemeToggle from "@/components/ui/BaseThemeToggle.vue";
import { fetchDockerBuildTime, isDevBuild } from "@/lib/build-info";
import { formatChinaTime } from "@/lib/datetime";
import request from "@/lib/request";
import { useAuthStore } from "@/stores/auth";
import AdminTokenForm from "./components/AdminTokenForm.vue";

const token = shallowRef("");
const errorMessage = shallowRef("");
const isSubmitting = shallowRef(false);
const auth = useAuthStore();
const router = useRouter();
const dockerBuildTime = shallowRef("");

const displayBuildTime = computed(() => dockerBuildTime.value);
const showBuildInfo = computed(() => isDevBuild() || Boolean(displayBuildTime.value));
const formattedChinaBuildTime = computed(() => formatChinaTime(displayBuildTime.value) || displayBuildTime.value);
const buildInfoTitle = computed(() => isDevBuild()
  ? "开发模式"
  : `Docker 构建时间 ${formattedChinaBuildTime.value} CST`);
const buildInfoLabel = computed(() => isDevBuild()
  ? "Build dev"
  : `Build ${formattedChinaBuildTime.value} CST`);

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
  <main class="relative grid min-h-svh place-items-center bg-canvas px-4 py-8 text-foreground sm:px-6">
    <div class="absolute top-4 right-4 flex items-center gap-2 sm:top-6 sm:right-6">
      <span
        v-if="showBuildInfo"
        class="hidden rounded-(--ui-radius-sm) bg-surface px-3 py-2 font-mono text-xs text-foreground-muted shadow-ui-soft sm:block"
        :title="buildInfoTitle"
      >
        {{ buildInfoLabel }}
      </span>
      <BaseThemeToggle />
    </div>
    <section class="w-full max-w-md">
        <AdminTokenForm
          v-model="token"
          :error="errorMessage"
          :loading="isSubmitting"
          @submit="submit"
        />
    </section>
  </main>
</template>
