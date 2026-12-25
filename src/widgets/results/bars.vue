<script setup lang="ts">
// The first teams for one question, as bars. On a screen about one team that team stands out, and it is there with its place
// also when it is not among the first.
import { computed, inject } from "vue";
import { ON_PAGE } from "../../app/results/onPage.ts";
import TeamLink from "../../app/results/TeamLink.vue";
import { FEWER, NO_QUESTION, wordsAbove, type Ranked } from "../../shared/results.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const question = computed(() => onPage.results.question(item.set.question));
const teams = computed(() => {
  if (!question.value) return [];
  const { results, team: own } = onPage, { how, worst, most } = item.set;
  const all = results.ranked(question.value, how, worst && question.value.kind !== "ranking"); // there the lowest is the best anyway
  // Teams that are equal have the same place. Behind the line for few matches a place would mean nothing.
  const placeOf = ({ value, isFew }: Ranked) => (isFew ? "" : all.findIndex(other => other.value === value) + 1);
  const shown = all.filter(({ number }, n) => n < most || number === own).map(team => ({ ...team, place: placeOf(team) }));
  if (!own || shown.some(({ number }) => number === own)) return shown;
  return [...shown, { ...results.sum(own, question.value, how), number: own, share: 0, isFew: false, place: "" }]; // it has no number yet
});
const few = computed(() => teams.value.findIndex(({ isFew }) => isFew));
</script>

<template>
  <div class="bars">
    <small class="under">{{ question ? wordsAbove(question, item.set.how) : NO_QUESTION }}</small>
    <ol v-if="teams.length" role="list">
      <template v-for="({ number, place, value, share, text, note }, n) in teams" :key="number">
        <li v-if="n === few" class="few"><small>{{ FEWER }}</small></li>
        <li :class="{ own: number === onPage.team }" :aria-current="number === onPage.team || undefined">
          <small class="place">{{ place }}</small>
          <TeamLink :team="number">{{ onPage.results.watched(number).text }}</TeamLink>
          <span class="room">
            <i v-if="value !== null" :style="{ width: 100 * share + '%' }" />
            <small v-if="note" class="under">{{ note }}</small>
          </span>
          <b>{{ text }}</b>
        </li>
      </template>
    </ol>
    <small v-else-if="question">No answers yet</small>
  </div>
</template>

<style scoped>
.bars { margin: 0; }
ol { display: grid; grid-template-columns: auto auto minmax(40px, 1fr) auto; margin: 0 -6px; padding: 0; list-style: none; }
li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; column-gap: 8px; padding: 2px 6px; }
.few { padding-top: 8px; border-bottom: 1px solid var(--soft); }
.few small { grid-column: 1 / -1; }
.place { text-align: end; }
.team { max-width: 6.5em; }
.room { line-height: 1.2; }
i { display: block; min-width: 3px; height: 14px; border-radius: 0 4px 4px 0; background: var(--soft); }
b { text-align: end; font-variant-numeric: tabular-nums; }

/* The team of this screen: a frame, and the color that its own bars have. */
.own { border-radius: calc(var(--radius) * .5); background: var(--ground); box-shadow: inset 0 0 0 2px var(--ink); }
.own i { border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--ink)); background: var(--accent); }
</style>
