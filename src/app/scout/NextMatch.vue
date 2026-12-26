<script setup lang="ts">
// The next match with the robot this phone watches, the ways around it, and the two matches after it, so that nobody is surprised.
import { computed, ref } from "vue";
import type { Design } from "../../shared/api.ts";
import { matchName, seatName, sideOf, teamIn } from "../../shared/schedule.ts";
import type { Seat } from "../../shared/types.ts";
import { noSchedule, teamName, timeOf, titleOf } from "../common/lookup.ts";
import { rest } from "../common/rest.ts";
import { attempt } from "../common/said.ts";
import Sheet from "../common/Sheet.vue";
import SixRobots from "../common/SixRobots.vue";
import Bumper from "../form/Bumper.vue";
import { bundle, online, rename } from "../phone/bundle.ts";
import { lastMatch, send, skip, type Place } from "../phone/queue.ts";
import { Icon } from "../style/icons.ts";
import { isMe, next, nextDraft, pickSeat, placeIn, placeNow, plannedInstead, seat } from "./next.ts";

defineProps<{ form: Design }>();
const emit = defineEmits<{ start: [place: Place]; choose: [place: Place] }>();

const planned = computed(() => next.value.match && placeIn(next.value.match));
const place = computed(() => next.value.match && placeNow(next.value.match));
const likely = computed(() => next.value.likely.map(match => ({ match, place: placeNow(match) })));

/* ---------- which robot ---------- */

const isPicking = ref(false);
const other = ref<{ name: string; robot: Seat } | null>(null); // the plan has somebody else for the robot that was tapped

function pick(robot: Seat) {
  isPicking.value = false;
  const name = bundle.value?.seats[robot];
  if (name && !isMe(name)) other.value = { name, robot };
  else void attempt(() => pickSeat(robot));
}
/** Phones change hands. Without the question the reports of the next scout would go on under the name of the last one. */
function answer(isOther: boolean) {
  const { name, robot } = other.value!;
  other.value = null;
  void attempt(async () => {
    if (isOther) await rename(name);
    await pickSeat(robot);
    if (isOther) send(); // so that the server hears of it soon
  });
}

/* ---------- skipping ---------- */

const skipped = ref<{ match: string; before: string | null } | null>(null);

/** Goes on from another match. A second tap must not go one further, so the buttons rest as after a change of screen. */
async function goOnFrom(match: string | null, note: typeof skipped.value) {
  await attempt(async () => {
    await skip(match);
    skipped.value = note;
  });
  void rest();
}
const skipMatch = (match: string) => goOnFrom(match, { match, before: lastMatch.value });
const unskip = () => goOnFrom(skipped.value!.before, null);
</script>

<template>
  <section class="card" aria-label="Next match">
    <div v-if="!seat" class="first">
      <h2>Which robot do you watch?</h2>
      <SixRobots label="Robot" :words="bundle?.seats ?? {}" :picked="null" @pick="pick" />
    </div>
    <template v-else>
      <p class="line">
        <span>You watch <span class="pill" :class="sideOf(seat)">{{ seatName(seat) }}</span></span>
        <button type="button" class="link" @click="isPicking = true">Change<span class="hidden-text"> the robot you watch</span></button>
      </p>
      <small v-if="plannedInstead">The plan has {{ plannedInstead }} for this robot.</small>

      <template v-if="next.match && place">
        <small>Next up{{ timeOf(next.match) && ", planned for " + timeOf(next.match) }}</small>
        <Bumper
          class="bumper" :team="place.team" :name="place.team ? teamName(place.team) : 'No team yet'" :match="place.match" :seat="place.seat"
          :title="titleOf(form)" :planned="planned?.team"
        />
        <button type="button" class="main" @click="emit('start', place)">
          {{ nextDraft ? "Continue " + matchName(next.match.key, true) : "Start scouting" }}
        </button>
      </template>
      <!-- A phone that joins during the event or comes back after a break cannot know which match is next. The scout picks it from a few. -->
      <template v-else-if="likely.length">
        <h2>Which match is next?</h2>
        <button v-for="{ match, place: its } in likely" :key="match.key" type="button" class="key likely" @click="emit('start', its)">
          <b>{{ matchName(match.key, true) }}</b>
          <span>{{ its.team ?? "No team yet" }}</span>
          <span class="name">{{ teamName(its.team) }}</span>
          <small>{{ timeOf(match) }}</small>
          <Icon name="right" />
        </button>
      </template>
      <p v-else-if="!lastMatch">{{ noSchedule }} Until then, type the match and the team.</p>
      <p v-else>
        That was the last match on the schedule.
        {{ online ? "" : "Take this device to a signal once, in case there are playoffs." }}
      </p>
    </template>

    <p v-if="skipped" class="line" role="status">
      <span>{{ matchName(skipped.match) }} is skipped.</span>
      <button type="button" class="link" @click="unskip">Go back to it</button>
    </p>
    <div class="more">
      <button v-if="next.match && seat" type="button" class="key" @click="skipMatch(next.match.key)">
        Skip {{ matchName(next.match.key, true) }}
      </button>
      <button type="button" class="key" @click="emit('choose', planned ?? { match: null, team: null, seat })">
        Different match or robot
      </button>
    </div>
  </section>

  <section v-if="seat && next.after.length" class="card" aria-label="After that">
    <small>After that</small>
    <p v-for="match in next.after" :key="match.key" class="after">
      <b>{{ matchName(match.key, true) }}</b>
      <span class="pill" :class="sideOf(seat)">{{ seatName(seat) }}</span>
      <span>{{ teamIn(match, seat) ?? "No team yet" }}</span>
      <span class="name">{{ teamName(teamIn(match, seat)) }}</span>
    </p>
  </section>

  <Sheet v-if="other" :title="'Are you ' + other.name + '?'" @close="other = null">
    <p>The plan says that {{ other.name }} watches {{ seatName(other.robot) }}.</p>
    <button type="button" class="key" @click="answer(true)">Yes, I am {{ other.name }}</button>
    <button type="button" class="key" @click="answer(false)">No, I am {{ bundle!.me.name }}</button>
  </Sheet>
  <Sheet v-if="isPicking && seat" title="Which robot do you watch?" @close="isPicking = false">
    <SixRobots label="Robot" :words="bundle?.seats ?? {}" :picked="seat" @pick="pick" />
    <button type="button" class="link" @click="isPicking = false">Keep {{ seatName(seat) }}</button>
  </Sheet>
</template>

<style scoped>
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.first { display: grid; gap: 8px; }
.line { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-block: -4px; }
.line .link { min-width: min-content; } /* or a word sticks out of it with very large letters */
.bumper { margin-inline: -12px; } /* from one edge of the card to the other */
.more { display: flex; gap: 8px; }
.more .key { flex: 1 1 0; }

.likely { flex-wrap: wrap; justify-content: start; text-align: start; white-space: nowrap; } /* very large letters take a second line */
.likely b { font: 700 1.2em/1 var(--display); }
.after { display: flex; align-items: center; gap: 7px; min-height: 36px; white-space: nowrap; }
.likely > *, .after > * { flex: none; }
.likely > .name, .after > .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; } /* only the name may be cut */
</style>
