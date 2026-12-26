<script setup lang="ts">
// The logo from the look, or a plain hexagon while there is none and when this browser cannot draw it.
import { computed, ref } from "vue";
import { look } from "../common/lookup.ts";

const { size = 34, logo } = defineProps<{
  size?: number;
  logo?: string; // in the editor: of a look that is not live yet
}>();
const broken = ref(""), shown = computed(() => {
  const picture = logo ?? look.value?.logo;
  return picture === broken.value ? "" : picture;
});
</script>

<template>
  <img v-if="shown" :src="shown" :width="size" :height="size" alt="" @error="broken = shown">
  <svg v-else class="icon" viewBox="0 0 48 48" :width="size" :height="size" aria-hidden="true">
    <path d="M15 4L41 1l6 20-7 18L13 43 1 26z" fill="currentColor" />
    <path d="M18 12l16-2 7 12-5 11-17 2-9-11z" fill="none" stroke="var(--ground)" stroke-width="3" />
  </svg>
</template>

<style scoped>
img { flex: none; object-fit: contain; }
svg { flex: none; }
</style>
