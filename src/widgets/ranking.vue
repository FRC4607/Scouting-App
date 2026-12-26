<script setup lang="ts">
// First, second and third robot of an alliance. Two robots may share a place, and each has a switch for "it broke down for good".
import { computed, inject } from "vue";
import { AROUND } from "../app/form/around.ts";
import type { Item, Rank, Ranking } from "../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const answer = defineModel<Ranking | null>({ required: true });
const around = inject(AROUND)!;

const PLACES = [[1, "1st"], [2, "2nd"], [3, "3rd"]] as const;

/** Only what can be a place counts, because a damaged report can hold anything here. */
const ranked = computed<Ranking>(() => {
  const isPlace = (x: unknown) => typeof x === "object" && x !== null && "place" in x;
  return Object.fromEntries(Object.entries(answer.value ?? {}).filter(([, place]) => isPlace(place)));
});
const side = computed(() => (item.set.side === "blue" ? "blue" : "red"));
/** Without the schedule of that event only the ranked ones are known. They stay, or a second tap on a place would take one off the list. */
const known = Object.keys(ranked.value);
// A robot that was ranked stays on the list when the schedule changes, so nothing is saved that nobody sees.
const robots = computed(() => [...new Set([...(around[side.value].length ? around[side.value] : known), ...Object.keys(ranked.value)])]);
const rankOf = (team: string): Rank => ranked.value[team] ?? { place: null };

/** A robot without a place and without the switch is left out, so an untouched question stays empty. */
function change(team: string, place: Rank["place"], out: boolean) {
  const next: Ranking = { ...ranked.value };
  if (out) next[team] = { place, out: true };
  else if (place) next[team] = { place };
  else delete next[team];
  answer.value = Object.keys(next).length ? next : null;
}
function setPlace(team: string, place: 1 | 2 | 3) {
  const was = rankOf(team);
  change(team, was.place === place ? null : place, !!was.out);
}
function setOut(team: string) {
  const was = rankOf(team);
  change(team, was.place, !was.out);
}
</script>

<template>
  <p v-if="!robots.length" class="empty">No robots are known for this match. <span class="to-do">Pick a match from the schedule.</span></p>
  <ul v-else role="list">
    <li v-for="team in robots" :key="team">
      <span class="robot">
        <b class="plate" :class="side">{{ team }}</b>
        <span class="name">{{ around.teamName(team) }}</span>
      </span>
      <span class="places">
        <button
          v-for="[place, word] in PLACES" :key="place" type="button" class="key" :aria-label="word + ', ' + team"
          :aria-pressed="rankOf(team).place === place" @click="setPlace(team, place)"
        >
          {{ word }}
        </button>
      </span>
      <button
        type="button" class="switch" role="switch" :aria-checked="!!rankOf(team).out" :aria-label="'Incapacitated, ' + team"
        @click="setOut(team)"
      >
        <span class="track" />Incapacitated
      </button>
    </li>
  </ul>
</template>

<style scoped>
.empty { color: var(--soft); }
li {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 8px 0; border-top: 1px solid var(--line);
}
li:first-child { border-top: 0; padding-top: 0; }
li:last-child { padding-bottom: 0; }

.robot { flex: 1 1 108px; display: grid; justify-items: start; gap: 3px; }
.plate {
  padding: 3px 8px; border-radius: 4px; color: #fff; font: 700 1.4em/1 var(--display); font-variant-numeric: tabular-nums;
}
.plate.red { background: var(--red); }
.plate.blue { background: var(--blue); }
/* A long name never makes the robot wider. */
.name { width: 100%; contain: inline-size; font-size: .9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.places { display: flex; gap: 6px; }
.places .key { min-width: 46px; padding: 0 4px; overflow-wrap: normal; }

.switch {
  display: inline-flex; align-items: center; gap: 8px; min-height: 44px; margin-inline-start: auto; padding: 0; border: 0;
  background: none; font-size: .9em; font-weight: 600; cursor: pointer; touch-action: manipulation;
}
.track { width: 40px; height: 24px; border: 2px solid var(--soft); border-radius: 99px; background: var(--ground); }
.track::before { content: ""; display: block; width: 14px; height: 14px; margin: 3px; border-radius: 99px; background: var(--soft); }
[aria-checked="true"] .track { background: var(--ink); border-color: var(--ink); }
[aria-checked="true"] .track::before { margin-inline-start: 19px; background: var(--panel); }
</style>
