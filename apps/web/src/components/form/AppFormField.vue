<script setup lang="ts">
import { useId } from "vue";

const props = withDefaults(defineProps<{
  label: string;
  for?: string;
  help?: string;
  error?: string;
  required?: boolean;
}>(), {
  for: "",
  help: "",
  error: "",
  required: false,
});

const generatedId = useId();
const helpId = `${generatedId}-help`;
const errorId = `${generatedId}-error`;
</script>

<template>
  <div class="grid min-w-0 gap-1.5">
    <label class="text-xs leading-4 font-semibold text-foreground-soft" :for="props.for || undefined">
      {{ props.label }}
      <span v-if="props.required" class="text-danger" aria-hidden="true">*</span>
    </label>
    <div class="min-w-0">
      <slot :help-id="props.help ? helpId : undefined" :error-id="props.error ? errorId : undefined" />
    </div>
    <p v-if="props.error" :id="errorId" class="m-0 text-xs leading-[1.45] text-danger">
      {{ props.error }}
    </p>
    <p v-else-if="props.help" :id="helpId" class="m-0 text-xs leading-[1.45] text-foreground-muted">
      {{ props.help }}
    </p>
  </div>
</template>
