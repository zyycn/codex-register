<script setup lang="ts">
import { onUnmounted, shallowRef, watch } from "vue";

const props = defineProps<{
  src: string;
  alt: string;
  imageClass: string;
}>();

const previewSlots = [0, 1] as const;
const sources = shallowRef<[string, string]>(["", ""]);
const activeSlot = shallowRef<0 | 1>(0);

let disposed = false;
let pendingSource = "";

function queueFrame(source: string): void {
  const nextSource = String(source || "").trim();
  if (!nextSource) {
    return;
  }
  if (nextSource === pendingSource || nextSource === sources.value[activeSlot.value]) {
    return;
  }

  const pendingSlot: 0 | 1 = activeSlot.value === 0 ? 1 : 0;
  const nextSources: [string, string] = [...sources.value];
  nextSources[pendingSlot] = nextSource;
  pendingSource = nextSource;
  sources.value = nextSources;
}

async function activateLoadedFrame(slot: 0 | 1, event: Event): Promise<void> {
  const image = event.currentTarget as HTMLImageElement;
  const source = sources.value[slot];
  if (!isPendingFrame(slot, image, source)) {
    return;
  }

  await image.decode().catch(() => undefined);
  if (!isPendingFrame(slot, image, source)) {
    return;
  }
  activeSlot.value = slot;
}

function isPendingFrame(slot: 0 | 1, image: HTMLImageElement, source: string): boolean {
  return !disposed
    && slot !== activeSlot.value
    && Boolean(source)
    && source === pendingSource
    && resolveImageUrl(image.currentSrc) === resolveImageUrl(source);
}

function resolveImageUrl(value: string): string {
  try {
    return new URL(value, window.location.href).href;
  }
  catch {
    return value;
  }
}

watch(
  () => props.src,
  (source) => queueFrame(source),
  { immediate: true },
);

onUnmounted(() => {
  disposed = true;
  pendingSource = "";
  sources.value = ["", ""];
});
</script>

<template>
  <div class="relative h-full w-full overflow-hidden bg-[#0a0d12]">
    <img
      v-for="slot in previewSlots"
      :key="slot"
      :src="sources[slot] || undefined"
      width="1280"
      height="720"
      decoding="async"
      :class="[
        props.imageClass,
        'absolute inset-0 transition-opacity duration-150 ease-out',
        slot === activeSlot ? 'opacity-100' : 'opacity-0',
      ]"
      :alt="slot === activeSlot ? props.alt : ''"
      :aria-hidden="slot === activeSlot ? undefined : 'true'"
      @load="activateLoadedFrame(slot, $event)"
    />
  </div>
</template>
