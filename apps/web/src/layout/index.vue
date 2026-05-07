<template>
  <div class="fixed inset-0 overscroll-none overflow-clip bg-(--ui-page-bg) text-(--ui-text)">
    <div class="flex h-full min-h-0">
      <aside class="flex w-16 shrink-0 flex-col items-center justify-between bg-(--ui-surface-soft) px-2 py-3 shadow-(--ui-header-shadow)">
        <div class="flex flex-col items-center gap-3">
          <div
            class="flex h-10 w-10 items-center justify-center rounded-[14px] bg-(--ui-surface-soft) shadow-(--ui-shadow-raised)"
            title="Codex Register"
            aria-label="Codex Register"
          >
            <AppIcon name="icon-[simple-icons--openai]" :size="18" />
          </div>
          <nav class="flex flex-col items-center gap-2">
            <RouterLink
              v-for="item in primaryNavItems"
              :key="item.value"
              :to="item.to"
              :title="item.label"
              :aria-label="item.label"
              :aria-current="isActive(item) ? 'page' : undefined"
              class="inline-flex h-10 w-10 items-center justify-center rounded-[14px] transition-colors duration-200 hover:text-(--ui-primary-end)"
              :style="navButtonStyle(isActive(item))"
            >
              <AppIcon :name="item.icon" :size="18" />
            </RouterLink>
          </nav>
        </div>
        <div class="flex flex-col items-center gap-2 text-xs text-(--ui-text-muted)">
          <BaseThemeToggle />
          <button
            class="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-[14px] transition-colors duration-200 hover:text-(--ui-primary-end)"
            :style="navButtonStyle(false)"
            title="退出"
            aria-label="退出"
            @click="logout"
          >
            <AppIcon name="icon-[mdi--logout]" :size="16" />
          </button>
        </div>
      </aside>
      <section class="min-w-0 flex-1 overscroll-contain overflow-y-auto p-3 md:h-full md:p-4">
        <router-view />
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { RouterLink, useRoute, useRouter } from "vue-router";
import AppIcon from "@/components/AppIcon.vue";
import BaseThemeToggle from "@/components/ui/BaseThemeToggle.vue";
import { useAuthStore } from "@/stores/auth";

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();

const primaryNavItems = [
  { label: "运行", value: "dashboard", to: "/", exact: true, icon: "icon-[mdi--view-dashboard-outline]" },
  { label: "设置", value: "settings", to: "/settings", exact: true, icon: "icon-[mdi--cog-outline]" },
  { label: "资源", value: "resources", to: "/resources", exact: true, icon: "icon-[mdi--email-multiple-outline]" },
  { label: "帐号管理", value: "accounts", to: "/accounts", exact: true, icon: "icon-[mdi--account-box-outline]" },
  { label: "运行记录", value: "runs", to: "/runs", exact: true, icon: "icon-[mdi--history]" },
];

const isActive = (item: (typeof primaryNavItems)[number]) => {
  if (item.exact === false) {
    return route.path === item.to || route.path.startsWith(`${item.to}/`);
  }
  return route.path === item.to;
};

const navButtonStyle = (active: boolean) => ({
  backgroundColor: "var(--ui-surface-soft)",
  color: active ? "var(--ui-primary-end)" : "var(--ui-text-soft)",
  boxShadow: active ? "var(--ui-shadow-inset)" : "var(--ui-shadow-raised)",
});

const logout = () => {
  auth.clearToken();
  router.push("/login");
};
</script>
