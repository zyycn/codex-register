<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "../AppIcon.vue";
import { useThemeStore } from "@/stores/theme";

const theme = useThemeStore();

const iconName = computed(() =>
  theme.mode === "dark" ? "icon-[mdi--white-balance-sunny]" : "icon-[mdi--weather-night]",
);

const title = computed(() =>
  theme.mode === "dark" ? "切换到浅色" : "切换到深色",
);

const toggle = () => {
  theme.setMode(theme.mode === "dark" ? "light" : "dark");
};
</script>

<template>
  <button
    type="button"
    :class="[
      'inline-flex h-9 w-9 items-center justify-center rounded-[12px] bg-(--ui-control) text-(--ui-text) shadow-(--ui-shadow-soft) transition duration-200 hover:bg-(--ui-control-hover) hover:text-(--ui-text) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ui-control-active)',
      theme.mode === 'dark' ? 'ui-control-pressed' : '',
    ]"
    :title="title"
    :aria-label="title"
    @click="toggle"
  >
    <AppIcon :name="iconName" :size="16" />
  </button>
</template>
