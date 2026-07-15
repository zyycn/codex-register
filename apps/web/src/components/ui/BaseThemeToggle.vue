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
      'inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-(--ui-radius-sm) bg-control text-foreground shadow-ui-soft transition-[color,background-color,box-shadow] duration-150 hover:bg-control-hover hover:shadow-ui-raised active:shadow-ui-pressed',
      theme.mode === 'dark' ? 'shadow-ui-inset' : '',
    ]"
    :title="title"
    :aria-label="title"
    @click="toggle"
  >
    <AppIcon :name="iconName" :size="16" />
  </button>
</template>
