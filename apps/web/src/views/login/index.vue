<template>
  <main class="min-h-svh px-4 py-4 md:px-8 lg:px-12">
    <section class="flex min-h-[calc(100svh-2rem)] flex-col gap-8">
      <header class="flex flex-wrap items-center justify-between gap-4 px-1 py-1">
        <div class="inline-flex items-center gap-2 rounded-full bg-(--ui-surface) px-4 py-2 text-xs tracking-[0.2em] text-(--ui-text-muted) shadow-(--ui-shadow-soft)">
          <AppIcon name="icon-[simple-icons--openai]" :size="12" class="text-(--ui-primary-end)" />
          CODEX REGISTER
        </div>
        <div class="flex items-center gap-3">
          <div
            v-if="showBuildInfo"
            class="rounded-(--ui-radius-sm) bg-(--ui-surface) px-3 py-2 text-right text-[10px] leading-none text-(--ui-text-faint) shadow-(--ui-shadow-soft)"
            :title="buildInfoTitle"
            aria-label="构建标识"
          >
            <div class="whitespace-nowrap font-medium tracking-[0.08em] uppercase text-(--ui-text-muted)">
              {{ buildInfoLabel }}
            </div>
          </div>
          <BaseThemeToggle />
        </div>
      </header>

      <div class="grid flex-1 place-items-center">
        <div class="relative w-full max-w-md rounded-[20px] bg-(--ui-surface) p-10 pb-16 text-(--ui-text) shadow-(--ui-shadow-raised)">
          <div class="mb-6 flex items-center justify-between gap-4">
            <div>
              <div class="text-[11px] uppercase tracking-[0.22em] text-(--ui-text-faint)">Soft UI</div>
              <h2 class="mt-2 text-2xl font-semibold text-(--ui-primary-end)">管理令牌登录</h2>
            </div>
            <div class="flex h-14 w-14 items-center justify-center rounded-[18px] bg-(--ui-control) text-(--ui-primary-end) shadow-(--ui-shadow-soft)">
              <AppIcon name="icon-[simple-icons--openai]" :size="24" />
            </div>
          </div>
          <p class="text-sm text-(--ui-text-muted)">输入管理令牌即可进入控制台。</p>
          <p class="mt-3 text-xs text-(--ui-text-faint)">
            令牌仅在浏览器本地存储，用于保护管理端 API，不会上传至外部。
          </p>
          <div class="mt-5">
            <BaseInput v-model="token" type="password" placeholder="Bearer Token" size="md" />
          </div>
          <p v-if="errorMessage" class="mt-3 text-xs text-red-500">
            {{ errorMessage }}
          </p>
          <div class="mt-5">
            <BaseButton variant="primary" size="lg" :full="true" :disabled="isSubmitting" @click="submit">
              {{ isSubmitting ? "验证中..." : "进入控制台" }}
            </BaseButton>
          </div>
          <div
            class="pointer-events-none absolute right-6 bottom-5 inline-flex items-center gap-2 text-[11px] text-(--ui-text-faint)"
            title="Powered by Zyy"
            aria-label="Powered by Zyy"
          >
            <AppIcon name="icon-[mdi--lightning-bolt]" :size="14" class="text-(--ui-primary-end)" />
            <span class="tracking-[0.08em]">Powered by Zyy</span>
          </div>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import AppIcon from "@/components/AppIcon.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseInput from "@/components/ui/BaseInput.vue";
import BaseThemeToggle from "@/components/ui/BaseThemeToggle.vue";
import {
  fetchDockerBuildTime,
  isDevBuild,
} from "@/lib/build-info";
import { formatChinaTime } from "@/lib/datetime";
import request from "@/lib/request";
import { useAuthStore } from "@/stores/auth";

const token = ref("");
const errorMessage = ref("");
const isSubmitting = ref(false);
const auth = useAuthStore();
const router = useRouter();
const dockerBuildTime = shallowRef("");

const displayBuildTime = computed(() => dockerBuildTime.value);
const showBuildInfo = computed(() => isDevBuild() || Boolean(displayBuildTime.value));
const formattedChinaBuildTime = computed(() => formatChinaTime(displayBuildTime.value) || displayBuildTime.value);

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

const submit = async () => {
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
    router.push("/");
  }
  catch {
    auth.clearToken();
    errorMessage.value = "管理令牌无效，请检查 ADMIN_TOKEN 配置。";
  }
  finally {
    isSubmitting.value = false;
  }
};
</script>
