<script setup lang="ts">
import { RouterLink, useRoute, useRouter } from "vue-router";

import { listProviderNavigation } from "@/app/providers/provider-registry";
import AppIcon from "@/components/AppIcon.vue";
import BaseScrollbar from "@/components/ui/BaseScrollbar.vue";
import BaseThemeToggle from "@/components/ui/BaseThemeToggle.vue";
import { useAuthStore } from "@/stores/auth";

interface NavigationItem {
  label: string;
  to: string;
  icon: string;
  exact?: boolean;
}

interface NavigationGroup {
  label: string;
  items: NavigationItem[];
}

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const navigationGroups: NavigationGroup[] = [
  {
    label: "日常",
    items: [
      { label: "工作台", to: "/", exact: true, icon: "icon-[mdi--view-dashboard-outline]" },
    ],
  },
  {
    label: "启动任务",
    items: listProviderNavigation(),
  },
  {
    label: "准备资源",
    items: [
      { label: "邮箱库存", to: "/resources", exact: true, icon: "icon-[mdi--email-multiple-outline]" },
    ],
  },
  {
    label: "事后排查",
    items: [
      { label: "运行档案", to: "/runs", exact: true, icon: "icon-[mdi--history]" },
    ],
  },
  {
    label: "配置",
    items: [
      { label: "通道与调度", to: "/settings", exact: true, icon: "icon-[mdi--tune-variant]" },
    ],
  },
];

const mobileNavigation = navigationGroups.flatMap(group => group.items);

function isActive(item: NavigationItem): boolean {
  return item.exact
    ? route.path === item.to
    : route.path === item.to || route.path.startsWith(`${item.to}/`);
}

function logout(): void {
  auth.clearToken();
  void router.push("/login");
}

function navButtonStyle(active: boolean): Record<string, string> {
  return {
    backgroundColor: "var(--ui-surface-soft)",
    color: active ? "var(--ui-primary-end)" : "var(--ui-text-soft)",
    boxShadow: active ? "var(--ui-shadow-inset)" : "var(--ui-shadow-raised)",
  };
}

</script>

<template>
  <div class="h-svh overflow-hidden bg-canvas text-foreground">
    <a
      href="#main-content"
      class="fixed left-3 top-3 z-80 -translate-y-20 rounded-[14px] bg-foreground px-3 py-2 text-sm font-semibold text-canvas transition-transform focus:translate-y-0"
    >
      跳到主要内容
    </a>

    <!-- 桌面侧栏：始终折叠为图标轨 -->
    <aside
      class="sidebar-panel fixed inset-y-0 left-0 z-(--ui-z-top-nav) hidden w-[var(--ui-sidebar-collapsed)] flex-col bg-surface-soft shadow-ui-header lg:flex"
      aria-label="主导航"
    >
      <div class="flex h-16 shrink-0 items-center justify-center px-1.5">
        <span
          class="relative flex h-10 w-10 items-center justify-center rounded-[14px] bg-surface-soft text-foreground shadow-ui-raised"
          title="注册控制台"
        >
          <AppIcon name="icon-[mdi--orbit-variant]" :size="20" aria-hidden="true" />
        </span>
      </div>

      <div class="min-h-0 flex-1">
        <BaseScrollbar
          ref="sidebarScrollbar"
          track-inset="none"
          view-class="px-1.5 py-2"
        >
          <nav aria-label="主导航菜单">
            <section
              v-for="(group, groupIndex) in navigationGroups"
              :key="group.label"
              class="mb-3 last:mb-0"
            >
              <div
                v-if="groupIndex > 0"
                class="mx-auto mb-2 h-1 w-6 rounded-full bg-surface-soft shadow-ui-inset"
                aria-hidden="true"
              />
              <div class="grid justify-items-center gap-1.5">
                <RouterLink
                  v-for="item in group.items"
                  :key="item.to"
                  :to="item.to"
                  :title="item.label"
                  :aria-label="item.label"
                  :aria-current="isActive(item) ? 'page' : undefined"
                  class="flex h-9 w-9 items-center justify-center rounded-[12px] transition-colors duration-200"
                  :style="navButtonStyle(isActive(item))"
                >
                  <AppIcon :name="item.icon" :size="16" aria-hidden="true" />
                </RouterLink>
              </div>
            </section>
          </nav>
        </BaseScrollbar>
      </div>

      <div class="flex shrink-0 flex-col items-center gap-2 px-1.5 pb-3">
        <BaseThemeToggle />
        <button
          type="button"
          class="flex h-9 w-9 items-center justify-center rounded-[12px] bg-surface-soft text-foreground-muted shadow-ui-soft transition-colors duration-200 hover:text-danger"
          title="退出登录"
          aria-label="退出登录"
          @click="logout"
        >
          <AppIcon name="icon-[mdi--logout]" :size="16" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <header class="sticky top-0 z-(--ui-z-top-nav) flex h-16 items-center justify-between bg-surface-soft/90 px-4 shadow-ui-soft backdrop-blur-xl lg:hidden">
      <div class="flex min-w-0 items-center gap-3">
        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] bg-surface-soft text-foreground shadow-ui-raised">
          <AppIcon name="icon-[mdi--orbit-variant]" :size="17" aria-hidden="true" />
        </span>
        <span class="min-w-0">
          <span class="block truncate text-sm font-semibold text-foreground">注册控制台</span>
          <span class="block truncate text-xs text-foreground-faint">准备 · 启动 · 观察</span>
        </span>
      </div>
      <div class="flex items-center gap-1">
        <BaseThemeToggle />
        <button
          type="button"
          class="inline-flex h-9 w-9 items-center justify-center rounded-[14px] bg-surface-soft text-foreground-muted shadow-ui-soft transition-colors hover:text-danger"
          aria-label="退出登录"
          title="退出登录"
          @click="logout"
        >
          <AppIcon name="icon-[mdi--logout]" :size="17" aria-hidden="true" />
        </button>
      </div>
    </header>

    <main
      id="main-content"
      class="flex h-[calc(100svh-4rem)] min-h-0 w-full flex-col overflow-hidden px-0 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] pt-3 md:pt-4 lg:ml-[var(--ui-sidebar-collapsed)] lg:h-svh lg:w-[calc(100%-var(--ui-sidebar-collapsed))] lg:px-0 lg:pb-0 lg:pt-4"
      tabindex="-1"
    >
      <RouterView />
    </main>

    <nav
      class="fixed inset-x-0 bottom-0 z-(--ui-z-top-nav) bg-surface-soft/95 pb-[env(safe-area-inset-bottom,0px)] shadow-ui-soft backdrop-blur-xl lg:hidden"
      aria-label="移动端主导航"
    >
      <div class="flex min-w-0 items-stretch overflow-x-auto px-2 py-1.5">
        <RouterLink
          v-for="item in mobileNavigation"
          :key="item.to"
          :to="item.to"
          :aria-current="isActive(item) ? 'page' : undefined"
          class="flex min-h-13 min-w-[3.75rem] flex-1 flex-col items-center justify-center gap-1 rounded-[14px] px-1.5 text-xs font-medium transition-colors"
          :style="navButtonStyle(isActive(item))"
        >
          <AppIcon :name="item.icon" :size="17" aria-hidden="true" />
          <span class="max-w-18 truncate">{{ item.label }}</span>
        </RouterLink>
      </div>
    </nav>
  </div>
</template>
