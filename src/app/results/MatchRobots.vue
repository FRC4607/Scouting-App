<script setup lang="ts">
// The six robots of a match, each with the first two big numbers of the screen about one team. It works without signal, and for a match
// that is still to come.
import { computed, inject } from "vue";
import type { Coverage } from "../../shared/coverage.ts";
import { wordsAbove } from "../../shared/results.ts";
import { matchName, seatName, sideOf } from "../../shared/schedule.ts";
import { screensAbout } from "./data.ts";
import { ON_PAGE } from "./onPage.ts";
import TeamLink from "./TeamLink.vue";

const { match } = defineProps<{ match: Coverage["matches"][number] }>();
const onPage = inject(ON_PAGE)!;

/** What an admin has put first on that screen says the most. */
const numbers = computed(() => (screensAbout("team")[0]?.doc.items ?? []).flatMap(({ type, label, set: { question: id, how } }) => {
  const question = type === "stat" ? onPage.results.question(id) : undefined;
  return question ? [{ question, how, title: label || question.label }] : [];
}).slice(0, 2));
const robots = computed(() => match.cells.map(({ seat, team, reports }) => {
  const number = team ?? reports[0]?.team; // the schedule may not know it yet
  return { seat, number, sums: numbers.value.map(({ question, how }) => (number ? onPage.results.sum(number, question, how) : null)) };
}));
</script>

<template>
  <p v-if="!robots.some(({ number }) => number)">The schedule has no robots for {{ matchName(match.key) }} yet.</p>
  <table v-else :aria-label="'The robots of ' + matchName(match.key)">
    <thead>
      <tr>
        <th scope="col" colspan="2">{{ matchName(match.key, true) }}</th>
        <th v-for="({ question, how, title }, n) in numbers" :key="n" scope="col">
          {{ title }}<small class="under">{{ wordsAbove(question, how) }}</small>
        </th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="{ seat, number, sums } in robots" :key="seat">
        <th scope="row"><span class="pill" :class="sideOf(seat)">{{ seatName(seat) }}</span></th>
        <td><TeamLink v-if="number" :team="number">{{ onPage.results.watched(number).text }}</TeamLink></td>
        <td v-for="(sum, n) in sums" :key="n" class="number">
          {{ sum?.text }}<small v-if="sum?.note" class="under">{{ sum.note }}</small>
        </td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
table { width: 100%; max-width: 30em; border-spacing: 0; }
th, td { padding: 4px 8px 4px 0; text-align: start; }
thead th { vertical-align: bottom; font-weight: 650; line-height: 1.2; }
thead th + th { width: 4.5em; } /* the words about a team get what is left */
thead small { font-weight: 400; }
tbody th { width: 1px; } /* as wide as its word, so that the team stands right beside it */
tbody > tr > * { border-top: 1px solid var(--line); }
tbody > tr:nth-child(4) > * { border-top: 2px solid var(--soft); } /* red above it, blue below */
.number { font-size: 1.15em; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.2; }
</style>
