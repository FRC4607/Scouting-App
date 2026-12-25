<script setup lang="ts">
// Instructions a scout reads. It stores nothing.
import type { Item } from "../shared/types.ts";

defineProps<{ item: Item }>();
</script>

<template>
  <p class="note">{{ item.label }} <small v-if="item.help">{{ item.help }}</small></p>
</template>

<style scoped>
.note { padding: 0 2px; color: var(--soft); overflow-wrap: anywhere; }
.note small { display: block; }
</style>
