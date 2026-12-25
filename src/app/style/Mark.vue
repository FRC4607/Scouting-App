<script setup lang="ts">
// The logo from the look, or a plain hexagon while there is none.
import { look } from "../common/lookup.ts";

const { size = 34 } = defineProps<{ size?: number }>();
</script>

<template>
  <img v-if="look?.logo" :src="look.logo" :width="size" :height="size" alt="">
  <svg v-else class="icon" viewBox="0 0 48 48" :width="size" :height="size" aria-hidden="true">
    <path d="M15 4L41 1l6 20-7 18L13 43 1 26z" fill="currentColor" />
    <path d="M18 12l16-2 7 12-5 11-17 2-9-11z" fill="none" stroke="var(--ground)" stroke-width="3" />
  </svg>
</template>

<style scoped>
img { flex: none; object-fit: contain; }
svg { flex: none; }
</style>
