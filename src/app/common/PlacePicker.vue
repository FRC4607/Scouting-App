<script setup lang="ts">
// Says what a report is about: pick a match and one of its six robots, or type them.
// A team number that is typed always counts, and the number from the schedule stands beside it.
import { computed, ref, watch } from "vue";
import { matchName, seatOf, SEATS, teamIn } from "../../shared/schedule.ts";
import type { About, Seat } from "../../shared/types.ts";
import { bundle } from "../phone/bundle.ts";
import type { Place } from "../phone/queue.ts";
import { matchesOf, matchOf, placeName, timeOf } from "./lookup.ts";
import SixRobots from "./SixRobots.vue";
import { matchKey, teamFrom } from "./typed.ts";
import { focusOn } from "./work.ts";

const { about, place, event, action, events } = defineProps<{
  about: About;
  place: Place; // what stands there at first
  event: string; // key of the event it belongs to
  action: "Start" | "Change to"; // what the button does
  events?: { key: string; name: string }[]; // where an admin can move it
}>();
const emit = defineEmits<{ pick: [place: Place & { event: string }] }>();

/* ---------- event ---------- */

const inEvent = ref(event);
/** A phone that missed the switch to the active event has put its first reports under the one before. */
const choices = computed(() => {
  const active = bundle.value?.event;
  return events ?? (active && active.key !== event ? [{ key: event, name: event }, active] : []);
});

/* ---------- match ---------- */

const matches = computed(() => matchesOf(inEvent.value));
const isListed = ref(false);
watch(inEvent, key => {
  isListed.value = matches.value.length > 0 && (!place.match || !!matchOf(place.match, key));
}, { immediate: true });
const listed = ref(place.match ?? ""); // empty until the scout picks, because a guess would put the report under the wrong match
const typedMatch = ref(place.match && !isListed.value ? matchName(place.match, true) : "");
const match = computed(() => (isListed.value ? listed.value : matchKey(typedMatch.value)));

const matchField = ref<HTMLElement>();
function swap() {
  isListed.value = !isListed.value;
  void focusOn(() => matchField.value);
}

/* ---------- robot ---------- */

const scheduled = computed(() => {
  const found = matchOf(match.value, inEvent.value);
  return Object.fromEntries(SEATS.map(seat => [seat, found && teamIn(found, seat)])) as Record<Seat, string | null>;
});
const seat = ref(place.seat);
let tapped = place.seat; // the robot somebody has said it is, before a number was typed
const planned = computed(() => (seat.value ? scheduled.value[seat.value] : null));
const typedTeam = ref(place.team && place.team !== planned.value ? place.team : "");
const team = computed(() => teamFrom(typedTeam.value) || planned.value);
// The schedule of another event is not on this device. Most likely only the event was wrong, so the match and the team stay as they were.
watch([inEvent, match, team], ([event], [before, match, team]) => {
  if (event === before || isListed.value) return;
  typedMatch.value ||= match ? matchName(match, true) : "";
  typedTeam.value ||= team ?? "";
});

/** Another robot has another number, so the typed one goes. */
function pickSeat(next: Seat) {
  seat.value = tapped = next;
  typedTeam.value = "";
}
/** A number that plays in this match says which robot it is. On its way to 9980B it is 9980 for a moment, so the seat can also go back. */
function typeTeam() {
  const found = matchOf(match.value, inEvent.value), its = found && seatOf(found, teamFrom(typedTeam.value));
  if (about === "robot") seat.value = its || tapped;
}

/* ---------- done ---------- */

/** What is still missing, as a sentence. */
function lacks(): string {
  if (about !== "team" && !match.value) return isListed.value ? "Pick a match." : "Type the match, for example Q14, SF3 or F2.";
  if (about === "robot" && !seat.value) return "Pick one of the six robots.";
  return about !== "match" && !team.value ? "Type the team number." : "";
}
const picked = computed((): Place => ({
  match: about === "team" ? null : match.value,
  seat: about === "robot" ? seat.value : null,
  team: about === "match" ? null : team.value,
}));
/** "Start Q14, Red 2, 9974": as soon as everything is there, the button says what it will do. */
const words = computed(() => (lacks() ? (action === "Start" ? "Start" : "Change") : action + " " + placeName(picked.value)));

const problem = ref("");
function done() {
  problem.value = lacks();
  if (!problem.value) emit("pick", { ...picked.value, event: inEvent.value });
}
</script>

<template>
  <form @submit.prevent="done">
    <label v-if="choices.length" class="labeled">
      Event
      <span class="field">
        <select v-model="inEvent" name="event">
          <option v-for="{ key, name } in choices" :key="key" :value="key">{{ name }}</option>
        </select>
      </span>
    </label>
    <template v-if="about !== 'team'">
      <label v-if="isListed" class="labeled">
        Match
        <span class="field">
          <select ref="matchField" v-model="listed" name="match">
            <option value="" disabled>Pick a match</option>
            <option v-for="one in matches" :key="one.key" :value="one.key">
              {{ [matchName(one.key), timeOf(one)].filter(Boolean).join(", ") }}
            </option>
          </select>
        </span>
      </label>
      <label v-else class="labeled">
        Match
        <span class="field">
          <input
            ref="matchField" v-model="typedMatch" name="match" type="text" placeholder="Q14, SF3 or F2"
            autocomplete="off" autocapitalize="characters" enterkeyhint="done"
          >
        </span>
      </label>
      <button v-if="matches.length" type="button" class="link" @click="swap">
        {{ isListed ? "Type another match" : "Pick from the schedule" }}
      </button>
    </template>

    <SixRobots v-if="about === 'robot'" label="Robot" :words="scheduled" :picked="seat" @pick="pickSeat" />

    <label v-if="about !== 'match'" class="labeled">
      Team number
      <span class="field">
        <input
          v-model="typedTeam" name="team" type="text" :placeholder="planned ?? ''" maxlength="10" autocomplete="off" autocapitalize="characters"
          enterkeyhint="go" @input="typeTeam"
        >
        <small v-if="planned && planned !== team">Schedule says {{ planned }}</small>
      </span>
      <small v-if="planned">Only if the robot has another number on its bumper</small>
    </label>

    <p class="wrong" role="alert">{{ problem }}</p>
    <button type="submit" class="main">{{ words }}</button>
  </form>
</template>

<style scoped>
form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.field { margin-bottom: 3px; }
.link { justify-self: start; margin-top: -6px; }
</style>
