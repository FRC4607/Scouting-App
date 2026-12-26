<script setup lang="ts">
// The top of a screen about one team. Its number stays in sight, and below it stands what all the rest is built on: in how many matches
// somebody has watched it, for which it did not turn up, and which of its reports are not in yet. The way back goes into the slot.
import { computed } from "vue";
import type { Coverage } from "../../shared/coverage.ts";
import type { Results } from "../../shared/results.ts";
import { matchName } from "../../shared/schedule.ts";
import { list } from "../../shared/text.ts";
import Bumper from "../form/Bumper.vue";

const { team, results, coverage } = defineProps<{ team: string; results: Results; coverage: Coverage | null }>();

const name = computed(() => results.teams.find(({ number }) => number === team)?.name ?? "");
const watched = computed(() => results.watched(team));
const notIn = computed(() => (coverage?.notIn ?? []).filter(cell => cell.team === team).map(({ match }) => match).toReversed());
/** ": Q5 and Q9" */
const named = (matches: string[]) => (matches.length ? ": " + list(matches.map(match => matchName(match, true))) : "");
/** Nothing about a team that nobody has watched, because what stands below says that. */
const facts = computed(() => {
  const { played, missed, text } = watched.value, isKnown = played.length + missed.length > 0;
  return [
    isKnown && (played.length ? "Watched in " : "") + text + named(missed) + ".",
    notIn.value.length && "Not in yet" + named(notIn.value) + ".",
  ].filter(Boolean).join(" ");
});
</script>

<template>
  <Bumper class="bumper" :team="team" :name="name" :match="null" :seat="null" title=""><slot /></Bumper>
  <p v-if="facts" class="facts">{{ facts }}</p>
</template>

<style scoped>
.bumper { position: sticky; top: 0; z-index: 3; flex: none; } /* above the numbers of a table, which stay in sight too */
.facts {
  width: 100%; max-width: var(--wide, var(--form)); margin-inline: auto; padding: 8px 12px; font-weight: 600; overflow-wrap: anywhere;
}
</style>
