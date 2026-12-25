<script setup lang="ts">
// One question about one team as a big number, and below it on how much that number stands.
import { computed, inject } from "vue";
import { ON_PAGE } from "../../app/results/onPage.ts";
import { NO_QUESTION } from "../../shared/results.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const sum = computed(() => {
  const { results, team } = onPage, question = results.question(item.set.question);
  return question && team ? results.sum(team, question, item.set.how) : null;
});
</script>

<template>
  <div class="stat">
    <b v-if="sum" :style="{ '--letters': sum.text.length }">{{ sum.text }}</b>
    <small>{{ sum?.from ?? NO_QUESTION }}</small>
  </div>
</template>

<style scoped>
.stat { display: grid; gap: 4px; margin: 0; container-type: inline-size; } /* the numbers of two tiles side by side stand on one line */
/* As large as the tile is wide enough for, because "Level 3" and "12 of 14" need more room than "7.0". */
b { font: 700 clamp(1.3em, calc(165cqi / var(--letters)), 2.9em)/1.05 var(--display); overflow-wrap: anywhere; }
</style>
