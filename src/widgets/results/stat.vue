<script setup lang="ts">
// One question about one team as a big number. Below it stands what that number is made of, and which place it is among all teams.
import { computed, inject } from "vue";
import { ON_PAGE } from "../../app/results/onPage.ts";
import { NO_QUESTION } from "../../shared/results.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const question = computed(() => onPage.results.question(item.set.question));
const sum = computed(() => (question.value && onPage.team ? onPage.results.sum(onPage.team, question.value, item.set.how) : null));
const place = computed(() => (question.value && onPage.team ? onPage.results.place(onPage.team, question.value, item.set.how) : ""));
</script>

<template>
  <div class="stat">
    <b v-if="sum" :style="{ '--letters': sum.text.length }">{{ sum.text }}</b>
    <small>{{ sum?.from ?? NO_QUESTION }}</small>
    <small v-if="place" class="place">{{ place }}</small>
  </div>
</template>

<style scoped>
/* The numbers of two tiles side by side stand on one line, and so do the words below them, also when one of the two is smaller. */
.stat { display: grid; grid-template-rows: minmax(3.05em, auto); align-items: end; gap: 0; margin: 0; container-type: inline-size; }
/* As large as the tile is wide enough for, because "Level 3" and "12 of 14" need more room than "7.0". */
b { font: 700 clamp(1.3em, calc(165cqi / var(--letters)), 2.9em)/1.05 var(--display); overflow-wrap: anywhere; }
.place { color: var(--ink); font-weight: 600; }
.place::first-letter { text-transform: uppercase; }
/* In contrast themes the browser paints a ground behind words, and here it would cover the title above. */
@media (forced-colors: active) { b { forced-color-adjust: none; color: CanvasText; } }
</style>
