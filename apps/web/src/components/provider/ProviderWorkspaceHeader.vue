<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";
import AppWorkspaceNav from "@/components/page/AppWorkspaceNav.vue";

const props = defineProps<{
  label: string;
  icon: string;
  navigation: readonly {
    label: string;
    to: string;
    icon: string;
    description?: string;
  }[];
}>();
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <div class="flex shrink-0 items-center gap-2 px-1 text-foreground-soft">
      <AppIcon :name="props.icon" :size="16" aria-hidden="true" />
      <span class="hidden text-sm font-semibold sm:inline">{{ props.label }}</span>
    </div>
    <AppWorkspaceNav
      class="min-w-0 flex-1"
      :items="props.navigation"
      :aria-label="`${props.label} 工作区`"
    />
  </div>
</template>
