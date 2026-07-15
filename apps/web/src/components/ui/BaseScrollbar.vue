<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from "vue";

const props = withDefaults(
  defineProps<{
    viewClass?: string;
    maxHeight?: string;
    height?: string;
    horizontal?: boolean;
    vertical?: boolean;
    verticalTrackStart?: number;
    /**
     * none: 贴内容边缘
     * default: 内侧 4px，适合面板内列表
     * gutter: 右侧/底侧留空白槽，滑块落在空白中间（适合页面主滚动）
     */
    trackInset?: "default" | "none" | "gutter";
  }>(),
  {
    viewClass: "",
    maxHeight: undefined,
    height: undefined,
    horizontal: false,
    vertical: true,
    verticalTrackStart: 4,
    trackInset: "default",
  },
);

const emit = defineEmits<{
  scroll: [payload: { scrollTop: number; scrollLeft: number }];
}>();

const wrapRef = useTemplateRef<HTMLDivElement>("wrap");
const viewRef = useTemplateRef<HTMLElement>("view");
const thumbHeight = shallowRef(0);
const thumbTop = shallowRef(0);
const horizontalThumbWidth = shallowRef(0);
const horizontalThumbLeft = shallowRef(0);
const visible = shallowRef(false);
const verticalTrackHovering = shallowRef(false);
const horizontalTrackHovering = shallowRef(false);
const dragging = shallowRef(false);
const horizontalDragging = shallowRef(false);

let dragStartY = 0;
let dragStartScrollTop = 0;
let horizontalDragStartX = 0;
let horizontalDragStartScrollLeft = 0;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let resizeObserver: ResizeObserver | null = null;

const canScrollY = computed(() => thumbHeight.value > 0);
const canScrollX = computed(() => horizontalThumbWidth.value > 0);
const verticalScrollbarVisible = computed(
  () => dragging.value || verticalTrackHovering.value || visible.value,
);
const horizontalScrollbarVisible = computed(
  () => horizontalDragging.value || horizontalTrackHovering.value || visible.value,
);
const thumbStyle = computed(() => ({
  height: `${thumbHeight.value}px`,
  transform: `translateY(${thumbTop.value}px)`,
}));
const horizontalThumbStyle = computed(() => ({
  width: `${horizontalThumbWidth.value}px`,
  transform: `translateX(${horizontalThumbLeft.value}px)`,
}));
const rootClasses = computed(() => [
  "relative grid min-h-0 overflow-hidden",
  props.maxHeight || props.height ? undefined : "h-full",
  // gutter：右侧/底部空白槽（16px），滑块 6px 宽居中于槽内
  props.trackInset === "gutter" && props.vertical ? "pr-4" : undefined,
  props.trackInset === "gutter" && props.horizontal ? "pb-4" : undefined,
]);
const wrapClasses = computed(() => [
  "base-scrollbar-wrap min-h-0 max-h-[inherit] overflow-auto",
  props.maxHeight ? undefined : "h-full",
]);
const verticalTrackClass = computed(() =>
  props.horizontal && canScrollX.value ? "bottom-3" : "bottom-2",
);
const horizontalTrackClass = computed(() =>
  props.vertical && canScrollY.value ? "right-3" : "right-2",
);
const verticalTrackInsetClass = computed(() => {
  if (props.trackInset === "none") {
    return "right-0";
  }
  // gutter pr-4 = 16px 槽，thumb w-1.5 = 6px，right-[5px] ≈ 5px → 槽中心
  if (props.trackInset === "gutter") {
    return "right-[5px]";
  }
  return "right-1";
});
const horizontalTrackInsetClass = computed(() => {
  if (props.trackInset === "none") {
    return "bottom-0 left-0";
  }
  if (props.trackInset === "gutter") {
    return "bottom-[5px] left-0";
  }
  return "bottom-1 left-1";
});

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function trackHeight(wrap: HTMLElement): number {
  const bottom = props.horizontal && canScrollX.value ? 12 : 8;
  return clamp(wrap.clientHeight - props.verticalTrackStart - bottom, 0, Number.POSITIVE_INFINITY);
}

function maxScrollTop(wrap: HTMLElement): number {
  return clamp(wrap.scrollHeight - wrap.clientHeight, 0, Number.POSITIVE_INFINITY);
}

function trackWidth(wrap: HTMLElement): number {
  return clamp(wrap.clientWidth - 8, 0, Number.POSITIVE_INFINITY);
}

function maxScrollLeft(wrap: HTMLElement): number {
  return clamp(wrap.scrollWidth - wrap.clientWidth, 0, Number.POSITIVE_INFINITY);
}

function maxThumbTop(wrap: HTMLElement): number {
  return clamp(trackHeight(wrap) - thumbHeight.value, 0, Number.POSITIVE_INFINITY);
}

function maxHorizontalThumbLeft(wrap: HTMLElement): number {
  return clamp(trackWidth(wrap) - horizontalThumbWidth.value, 0, Number.POSITIVE_INFINITY);
}

function showScrollbar(): void {
  visible.value = true;
}

function clearHideTimer(): void {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function scheduleHideScrollbar(): void {
  clearHideTimer();
  hideTimer = setTimeout(() => {
    hideTimer = null;
    visible.value = false;
  }, 1600);
}

function hideScrollbar(): void {
  clearHideTimer();
  visible.value = false;
}

function activateScrollbar(): void {
  showScrollbar();
  scheduleHideScrollbar();
}

type ScrollbarAxis = "vertical" | "horizontal";

function setTrackHovering(axis: ScrollbarAxis, hovering: boolean): void {
  if (axis === "vertical") {
    verticalTrackHovering.value = hovering;
    return;
  }
  horizontalTrackHovering.value = hovering;
}

function handleTrackMouseEnter(axis: ScrollbarAxis): void {
  setTrackHovering(axis, true);
  showScrollbar();
  scheduleHideScrollbar();
}

function handleTrackMouseLeave(axis: ScrollbarAxis): void {
  setTrackHovering(axis, false);
  scheduleHideScrollbar();
}

function update(): void {
  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }
  updateVerticalScrollbar(wrap);
  updateHorizontalScrollbar(wrap);
}

function updateVerticalScrollbar(wrap: HTMLElement): void {
  if (!props.vertical) {
    thumbHeight.value = 0;
    thumbTop.value = 0;
    return;
  }

  const scrollRange = maxScrollTop(wrap);
  const availableTrackHeight = trackHeight(wrap);
  if (scrollRange <= 0 || availableTrackHeight <= 0) {
    thumbHeight.value = 0;
    thumbTop.value = 0;
    return;
  }
  const ratio = wrap.clientHeight / wrap.scrollHeight;
  thumbHeight.value = clamp(availableTrackHeight * ratio, 32, availableTrackHeight);
  thumbTop.value = (wrap.scrollTop / scrollRange) * maxThumbTop(wrap);
}

function updateHorizontalScrollbar(wrap: HTMLElement): void {
  if (!props.horizontal) {
    horizontalThumbWidth.value = 0;
    horizontalThumbLeft.value = 0;
    return;
  }

  const scrollRange = maxScrollLeft(wrap);
  const availableTrackWidth = trackWidth(wrap);
  if (scrollRange <= 0 || availableTrackWidth <= 0) {
    horizontalThumbWidth.value = 0;
    horizontalThumbLeft.value = 0;
    return;
  }
  const ratio = wrap.clientWidth / wrap.scrollWidth;
  horizontalThumbWidth.value = clamp(availableTrackWidth * ratio, 32, availableTrackWidth);
  horizontalThumbLeft.value = (wrap.scrollLeft / scrollRange) * maxHorizontalThumbLeft(wrap);
}

async function scrollToTop(): Promise<void> {
  const wrap = wrapRef.value;
  if (wrap) {
    wrap.scrollTop = 0;
    wrap.scrollLeft = 0;
  }
  dragging.value = false;
  horizontalDragging.value = false;
  visible.value = false;
  clearHideTimer();
  await nextTick();
  update();
}

async function scrollToBottom(): Promise<void> {
  const wrap = wrapRef.value;
  if (wrap) {
    wrap.scrollTop = wrap.scrollHeight;
  }
  await nextTick();
  update();
}

function handleScroll(): void {
  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  update();
  activateScrollbar();
  emit("scroll", {
    scrollTop: wrap.scrollTop,
    scrollLeft: wrap.scrollLeft,
  });
}

function handleTrackPointerDown(event: PointerEvent): void {
  if (event.target !== event.currentTarget) {
    return;
  }

  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  activateScrollbar();
  const nextThumbTop = event.clientY - rect.top - thumbHeight.value / 2;
  const scrollRange = maxScrollTop(wrap);
  const thumbRange = maxThumbTop(wrap);
  wrap.scrollTop =
    thumbRange > 0 ? (clamp(nextThumbTop, 0, thumbRange) / thumbRange) * scrollRange : 0;
}

function handleHorizontalTrackPointerDown(event: PointerEvent): void {
  if (event.target !== event.currentTarget) {
    return;
  }

  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  activateScrollbar();
  const nextThumbLeft = event.clientX - rect.left - horizontalThumbWidth.value / 2;
  const scrollRange = maxScrollLeft(wrap);
  const thumbRange = maxHorizontalThumbLeft(wrap);
  wrap.scrollLeft =
    thumbRange > 0 ? (clamp(nextThumbLeft, 0, thumbRange) / thumbRange) * scrollRange : 0;
}

function handleThumbPointerDown(event: PointerEvent): void {
  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  event.preventDefault();
  dragging.value = true;
  visible.value = true;
  clearHideTimer();
  dragStartY = event.clientY;
  dragStartScrollTop = wrap.scrollTop;
}

function handleHorizontalThumbPointerDown(event: PointerEvent): void {
  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  event.preventDefault();
  horizontalDragging.value = true;
  visible.value = true;
  clearHideTimer();
  horizontalDragStartX = event.clientX;
  horizontalDragStartScrollLeft = wrap.scrollLeft;
}

function handleThumbPointerMove(event: PointerEvent): void {
  if (!dragging.value) {
    return;
  }

  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  const thumbRange = maxThumbTop(wrap);
  if (thumbRange <= 0) {
    return;
  }

  const scrollRange = maxScrollTop(wrap);
  wrap.scrollTop = dragStartScrollTop + ((event.clientY - dragStartY) / thumbRange) * scrollRange;
}

function handleHorizontalThumbPointerMove(event: PointerEvent): void {
  if (!horizontalDragging.value) {
    return;
  }

  const wrap = wrapRef.value;
  if (!wrap) {
    return;
  }

  const thumbRange = maxHorizontalThumbLeft(wrap);
  if (thumbRange <= 0) {
    return;
  }

  const scrollRange = maxScrollLeft(wrap);
  wrap.scrollLeft =
    horizontalDragStartScrollLeft
    + ((event.clientX - horizontalDragStartX) / thumbRange) * scrollRange;
}

function handleThumbPointerUp(): void {
  if (!dragging.value) {
    return;
  }

  dragging.value = false;
  activateScrollbar();
}

function handleHorizontalThumbPointerUp(): void {
  if (!horizontalDragging.value) {
    return;
  }

  horizontalDragging.value = false;
  activateScrollbar();
}

onMounted(async () => {
  await nextTick();
  update();

  const wrap = wrapRef.value;
  const view = viewRef.value;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => update());
    if (wrap) {
      resizeObserver.observe(wrap);
    }
    if (view) {
      resizeObserver.observe(view);
    }
  }

  document.addEventListener("pointermove", handleThumbPointerMove);
  document.addEventListener("pointerup", handleThumbPointerUp);
  document.addEventListener("pointermove", handleHorizontalThumbPointerMove);
  document.addEventListener("pointerup", handleHorizontalThumbPointerUp);
});

onBeforeUnmount(() => {
  clearHideTimer();
  resizeObserver?.disconnect();
  resizeObserver = null;
  document.removeEventListener("pointermove", handleThumbPointerMove);
  document.removeEventListener("pointerup", handleThumbPointerUp);
  document.removeEventListener("pointermove", handleHorizontalThumbPointerMove);
  document.removeEventListener("pointerup", handleHorizontalThumbPointerUp);
});

watch(
  () => [props.vertical, props.horizontal, props.maxHeight, props.height, props.verticalTrackStart],
  () => {
    void nextTick(update);
  },
);

defineExpose({
  update,
  scrollToTop,
  scrollToBottom,
  wrapRef,
});
</script>

<template>
  <div
    :class="rootClasses"
    :style="{ maxHeight, height }"
    @mouseenter="activateScrollbar"
    @mousemove="activateScrollbar"
    @mouseleave="hideScrollbar"
  >
    <div ref="wrap" :class="wrapClasses" @scroll="handleScroll">
      <div ref="view" :class="viewClass">
        <slot />
      </div>
    </div>

    <div
      v-show="canScrollY"
      class="absolute z-40 w-1.5 rounded-full transition-opacity duration-200"
      :class="[
        verticalTrackInsetClass,
        verticalTrackClass,
        verticalScrollbarVisible ? 'opacity-100' : 'opacity-0',
      ]"
      :style="{ top: `${props.verticalTrackStart}px` }"
      @mouseenter="handleTrackMouseEnter('vertical')"
      @mouseleave="handleTrackMouseLeave('vertical')"
      @pointerdown="handleTrackPointerDown"
    >
      <div
        class="w-full rounded-full bg-scroll-thumb transition-colors duration-200 hover:bg-scroll-thumb-hover"
        :class="dragging ? 'bg-scroll-thumb-hover' : ''"
        :style="thumbStyle"
        @pointerdown="handleThumbPointerDown"
      />
    </div>

    <div
      v-show="canScrollX"
      class="absolute z-40 h-1.5 rounded-full transition-opacity duration-200"
      :class="[
        horizontalTrackInsetClass,
        horizontalTrackClass,
        horizontalScrollbarVisible ? 'opacity-100' : 'opacity-0',
      ]"
      @mouseenter="handleTrackMouseEnter('horizontal')"
      @mouseleave="handleTrackMouseLeave('horizontal')"
      @pointerdown="handleHorizontalTrackPointerDown"
    >
      <div
        class="h-full rounded-full bg-scroll-thumb transition-colors duration-200 hover:bg-scroll-thumb-hover"
        :class="horizontalDragging ? 'bg-scroll-thumb-hover' : ''"
        :style="horizontalThumbStyle"
        @pointerdown="handleHorizontalThumbPointerDown"
      />
    </div>
  </div>
</template>

<style scoped>
.base-scrollbar-wrap {
  scrollbar-width: none;
}

.base-scrollbar-wrap::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
</style>
