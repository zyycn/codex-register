<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(defineProps<{
  name: string;
  size?: number | string;
}>(), {
  size: 16,
});

const iconSize = computed(() =>
  typeof props.size === "number" ? `${props.size}px` : props.size,
);

const iconStyle = computed(() => ({
  width: iconSize.value,
  height: iconSize.value,
}));
</script>

<template>
  <span
    :class="['inline-block shrink-0 align-middle', props.name]"
    :style="iconStyle"
    aria-hidden="true"
  />
</template>
