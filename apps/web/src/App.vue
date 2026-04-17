<template>
  <div class="min-h-screen">
    <router-view />
  </div>
</template>

<script setup lang="ts">
import { applyStoredThemeToDocument } from "@/stores/theme";

applyStoredThemeToDocument();
</script>
