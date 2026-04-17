<script setup lang="ts">
import { computed } from "vue";
import { RouterLink, useRoute } from "vue-router";
import BaseButton from "./BaseButton.vue";

type SegmentedItem = {
  label: string;
  value: string;
  to?: string;
  exact?: boolean;
  disabled?: boolean;
};

const props = withDefaults(
  defineProps<{
    items: SegmentedItem[];
    size?: "sm" | "md";
    activeValue?: string;
  }>(),
  {
    size: "sm",
  },
);

const route = useRoute();

const shellClass = computed(
  () =>
    "inline-flex items-center gap-1 rounded-(--ui-radius-lg) ui-surface-inset p-1",
);

const isActive = (item: SegmentedItem) => {
  if (props.activeValue) {
    return props.activeValue === item.value;
  }
  if (!item.to) {
    return false;
  }
  if (item.exact === false) {
    return route.path === item.to || route.path.startsWith(`${item.to}/`);
  }
  return route.path === item.to;
};
</script>

<template>
  <div :class="shellClass">
    <BaseButton
      v-for="item in props.items"
      :key="item.value"
      variant="outline"
      :size="props.size"
      :as="item.to ? RouterLink : 'button'"
      :to="item.to"
      :disabled="item.disabled"
      :active="isActive(item)"
      :aria-current="isActive(item) ? 'page' : undefined"
      :aria-pressed="isActive(item) ? 'true' : undefined"
      class="min-w-0 rounded-[12px] font-medium"
    >
      <span class="relative z-10">{{ item.label }}</span>
    </BaseButton>
  </div>
</template>
