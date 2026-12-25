<script setup lang="ts">
// The ways to all other forms: a card for the pits with how many are done, and one for every other form about a match, such as the ranking.
import { computed } from "vue";
import type { Design } from "../../shared/api.ts";
import { matchName } from "../../shared/schedule.ts";
import type { Match } from "../../shared/types.ts";
import { aboutOf, matchOf, otherForms, pitForms, titleOf } from "../common/lookup.ts";
import { pitsOf, progressOf } from "../common/pits.ts";
import { reportFor } from "../common/reports.ts";
import { lastMatch, type Place } from "../phone/queue.ts";
import { go } from "../route.ts";
import { Icon } from "../style/icons.ts";
import { next, placeIn, seat } from "./next.ts";

const emit = defineEmits<{ start: [form: Design, place: Place]; choose: [form: Design, place: Place] }>();

/** The last match and the next one, because both are likely. */
const near = computed(() => [...new Set([matchOf(lastMatch.value), next.value.match, ...next.value.likely])].filter(match => match !== null));

const others = computed(() => otherForms.value.map(form => {
  const isWhole = aboutOf(form) === "match"; // and not about one robot in it
  const placeOf = (match: Match): Place => (isWhole ? { match: match.key, team: null, seat: null } : placeIn(match));
  const offers = near.value.map(match => ({ match, place: placeOf(match), found: reportFor(form, placeOf(match)) }));
  /** What stands in the sheet at first when the scout wants another match. */
  const other: Place = { match: next.value.match?.key ?? null, team: null, seat: isWhole ? null : seat.value };
  return { form, isWhole, offers, other };
}));
</script>

<template>
  <a v-for="(form, n) in pitForms" :key="form.id" class="card" :href="n ? '/pits/' + form.slug : '/pits'">
    <Icon name="camera" :size="22" />
    <span class="words">
      <b>{{ n ? titleOf(form) : "Pit scouting" }}</b>
      <small>{{ progressOf(pitsOf(form)) }}</small>
    </span>
    <Icon name="right" />
  </a>

  <section v-for="{ form, isWhole, offers, other } in others" :key="form.id" class="card" :aria-label="titleOf(form)">
    <h2>{{ titleOf(form) }}</h2>
    <small>{{ isWhole ? "One report for the whole match" : "One report for one robot" }}</small>
    <div class="matches">
      <button
        v-for="{ match, place, found } in offers" :key="match.key" type="button" class="key"
        :aria-label="matchName(match.key, true) + (found ? (found.draft ? ', not finished' : ', done') : '')"
        @click="found ? go('/fill/' + found.id) : emit('start', form, place)"
      >
        <Icon v-if="found" :name="found.draft ? 'pencil' : 'check'" :size="16" />{{ matchName(match.key, true) }}
      </button>
      <button type="button" class="key" @click="emit('choose', form, other)">Another match</button>
    </div>
  </section>
</template>

<style scoped>
a { display: flex; align-items: center; gap: 12px; min-height: 60px; text-decoration: none; }
.words { flex: 1; min-width: 0; }
b, small { display: block; }

section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.matches { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.key { flex: 1 1 auto; }
</style>
