<script setup lang="ts">
// The logo from the look, and before somebody has joined the one of the team. A plain hexagon when there is none or this browser cannot draw it.
import { computed, ref } from "vue";
import { look } from "../common/lookup.ts";
import { isOneColor } from "./logo.ts";

const { size = 34, logo } = defineProps<{
  size?: number;
  logo?: string; // in the editor: of a look that is not live yet
}>();
const broken = ref(""), turns = ref(false), shown = computed(() => {
  const picture = logo ?? (look.value ? look.value.logo : "/icons/logo.png");
  return picture === broken.value ? "" : picture;
});
</script>

<template>
  <img
    v-if="shown" :src="shown" :width="size" :height="size" alt="" :class="{ turns }"
    @load="turns = isOneColor($event.target as HTMLImageElement)" @error="broken = shown"
  >
  <svg v-else class="icon" viewBox="0 0 48 48" :width="size" :height="size" aria-hidden="true">
    <path d="M15 4L41 1l6 20-7 18L13 43 1 26z" fill="currentColor" />
    <path d="M18 12l16-2 7 12-5 11-17 2-9-11z" fill="none" stroke="var(--ground)" stroke-width="3" />
  </svg>
</template>

<style scoped>
img { flex: none; object-fit: contain; }
.turns { filter: brightness(0) invert(var(--dark)); } /* black on a light look, white on a dark one */
@media (forced-colors: active) { .turns { filter: brightness(0); } }
@media (forced-colors: active) and (prefers-color-scheme: dark) { .turns { filter: brightness(0) invert(1); } }
svg { flex: none; }
</style>
