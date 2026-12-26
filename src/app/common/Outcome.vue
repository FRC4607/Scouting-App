<script setup lang="ts">
// What came of a tap: a sentence with a check or a warning sign. A screen reader says it at once.
import { onUnmounted, ref, watch } from "vue";
import { Icon } from "../style/icons.ts";
import type { Feedback } from "./work.ts";

const { outcome } = defineProps<{ outcome: Feedback | null }>();

const LASTS = 60_000; // ms; good news goes away by itself, before it is no longer true
const isOver = ref(false);
let clock: ReturnType<typeof setTimeout>;
watch(() => outcome, now => {
  clearTimeout(clock);
  isOver.value = false;
  if (now?.good) clock = setTimeout(() => { isOver.value = true; }, LASTS);
}, { immediate: true });
onUnmounted(() => clearTimeout(clock));
</script>

<template>
  <p class="outcome" :class="{ bad: outcome && !outcome.good }" role="status">
    <template v-if="outcome && !isOver"><Icon :name="outcome.good ? 'check' : 'alert'" :size="18" /><span>{{ outcome.text }}</span></template>
  </p>
</template>

<style scoped>
.outcome { display: flex; gap: 6px; font-weight: 600; overflow-wrap: anywhere; }
.outcome:empty { position: absolute; } /* it takes no room, but a screen reader only speaks from a place it knew before */
.outcome .icon { flex: none; margin-top: .1em; }
.bad { color: var(--wrong); }
</style>
