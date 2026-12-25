<script setup lang="ts">
// The event at a glance: a square for every report, above them how many are missing and why, and below them what is known about one.
import { computed, inject, nextTick, useTemplateRef, watch } from "vue";
import { placeOf, STATES } from "../../app/results/board.ts";
import { ON_PAGE, stays } from "../../app/results/onPage.ts";
import Squares from "../../app/results/Squares.vue";
import Where from "../../app/results/Where.vue";
import { Icon } from "../../app/style/icons.ts";
import type { State } from "../../shared/coverage.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const all = computed(() => onPage.coverage?.matches.flatMap(({ cells }) => cells) ?? []);
/** How many reports are in each state, with those first that somebody has to look for. It explains the marks, too. */
const counts = computed(() => (Object.keys(STATES) as State[]).filter(state => state !== "not played")
  .map(state => ({ ...STATES[state], n: all.value.filter(cell => cell.state === state).length })).filter(({ n }) => n));

const picked = stays(item.id, ""), shown = computed(() => all.value.find(cell => placeOf(cell) === picked.value));
/** On a phone it can lie below the edge of the screen. */
const said = useTemplateRef("said");
watch(picked, async () => {
  await nextTick();
  said.value?.scrollIntoView({ block: "nearest" });
});
</script>

<template>
  <div class="stack">
    <p v-if="!onPage.results.event?.matches.length">
      There is no schedule yet.
      {{ onPage.isAdmin ? "Load it or type it in Setup." : "It comes by itself as soon as an admin has loaded it." }}
    </p>
    <template v-if="all.length">
      <ul v-if="counts.length" class="counts" role="list">
        <li v-for="{ icon, mark, words, n } in counts" :key="words">
          <span class="mark" :class="mark"><Icon v-if="icon" :name="icon" :size="16" /></span>{{ n }} {{ words }}
        </li>
      </ul>
      <Squares v-model="picked" :coverage="onPage.coverage!" />
      <div ref="said" role="status">
        <Where v-if="shown" :cells="[shown]" />
        <small v-else>Tap a square to see who has the report, and swipe for other matches.</small>
      </div>
    </template>
  </div>
</template>

<style scoped>
.stack { gap: 8px; margin-top: 0; }
.counts { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 0; padding: 0; list-style: none; font-size: .92em; font-weight: 600; }
.counts li { display: flex; align-items: center; gap: 5px; }
.counts .mark { width: 24px; height: 24px; }
</style>
