<script setup lang="ts">
import AppIcon from "@/components/AppIcon.vue";
import AppSegmentedControl from "@/components/page/AppSegmentedControl.vue";

const model = defineModel<string>({ required: true });

const props = defineProps<{
  items: readonly {
    label: string;
    value: string;
    icon: string;
    description: string;
  }[];
}>();
</script>

<template>
  <div class="min-w-0">
    <AppSegmentedControl
      v-model="model"
      class="lg:hidden"
      :items="props.items"
      aria-label="配置类别"
      show-icons
      fluid
    />

    <nav
      class="hidden gap-2 rounded-(--ui-radius-md) bg-surface-soft p-3 shadow-ui-inset lg:grid"
      aria-label="配置类别"
    >
      <button
        v-for="item in props.items"
        :key="item.value"
        type="button"
        class="flex min-h-14 min-w-0 items-center gap-3 rounded-(--ui-radius-sm) px-3 py-2.5 text-left transition-[color,box-shadow,background-color] duration-150"
        :class="model === item.value
          ? 'bg-surface text-foreground shadow-ui-raised'
          : 'text-foreground-muted shadow-none hover:bg-control-hover hover:text-foreground'"
        :aria-current="model === item.value ? 'page' : undefined"
        @click="model = item.value"
      >
        <span
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-(--ui-radius-xs)"
          :class="model === item.value ? 'bg-primary-soft text-primary shadow-ui-soft' : 'text-foreground-faint'"
        >
          <AppIcon :name="item.icon" :size="15" aria-hidden="true" />
        </span>
        <span class="min-w-0">
          <span class="block text-[13px] font-semibold">{{ item.label }}</span>
          <span class="mt-0.5 block truncate text-[11px] text-foreground-faint">{{ item.description }}</span>
        </span>
      </button>
    </nav>
  </div>
</template>
