<script setup lang="ts">
// One report of this phone in a list. A tap opens it.
import { computed } from "vue";
import { matchName, seatName, sideOf } from "../../shared/schedule.ts";
import { count } from "../../shared/text.ts";
import { bundle, matchForm } from "../phone/bundle.ts";
import type { Kept } from "../phone/queue.ts";
import { formOf, teamName, titleOf } from "./lookup.ts";
import StateWord from "./StateWord.vue";

const { report } = defineProps<{ report: Kept }>();

const about = computed(() => (report.draft ?? report.report)!);
const form = computed(() => formOf(about.value));
const first = computed(() => (about.value.match ? matchName(about.value.match, true) : titleOf(form.value)));
/** Nearly all reports are of the match form, so only the others name their form. */
const isOther = computed(() => about.value.match !== null && form.value !== matchForm.value);
const event = computed(() => (about.value.event === bundle.value?.event?.key ? "" : about.value.event));

/** What is not saved yet is not to be sent either, so nothing is said about that. */
const photos = computed(() => {
  const all = report.photos.length, waiting = report.draft ? 0 : report.photos.filter(p => p.state === "waiting").length;
  if (!all) return "";
  return (waiting ? waiting + " of " : "") + count(all, "photo") + (waiting ? " not sent yet" : "");
});
const more = computed(() => [
  about.value.takenBack && "Does not count",
  about.value.outcome === "no_show" && "Did not play",
  photos.value,
  event.value && "Event " + event.value,
].filter(Boolean).join(", "));
</script>

<template>
  <a :href="'/fill/' + report.id">
    <span class="what">
      <b>{{ first }}</b>
      <span v-if="about.seat" class="pill" :class="sideOf(about.seat)">{{ seatName(about.seat) }}</span>
      <template v-if="about.team">
        <span>{{ about.team }}</span>
        <span v-if="teamName(about.team)" class="name">{{ teamName(about.team) }}</span>
      </template>
      <span v-if="isOther">{{ titleOf(form) }}</span>
    </span>
    <StateWord :report="report" />
    <small v-if="more">{{ more }}</small>
  </a>
</template>

<style scoped>
a { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; min-height: 44px; text-decoration: none; container-type: inline-size; }
/* Only the name of a team may be cut. When not even a part of it fits, the state goes to the next line. */
.what { flex: 1 1 auto; min-width: min-content; display: flex; align-items: center; gap: 7px; white-space: nowrap; }
.what b { min-width: 2.2em; } /* so that the robots stand below each other */
.name { flex: 1 1 60px; min-width: 0; contain: inline-size; overflow: hidden; text-overflow: ellipsis; }
@container (max-width: 15em) { .what { flex-wrap: wrap; min-width: 0; } } /* on a small phone with very large letters */
small { flex-basis: 100%; }
</style>
