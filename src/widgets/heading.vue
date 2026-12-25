<script setup lang="ts">
// A title above the questions that follow.
import type { Item } from "../shared/types.ts";

defineProps<{ item: Item }>();
</script>

<template>
  <div class="heading">
    <h3>{{ item.label }}</h3>
    <small v-if="item.help">{{ item.help }}</small>
  </div>
</template>

<style scoped>
.heading { padding: 6px 2px 0; overflow-wrap: anywhere; }
</style>
