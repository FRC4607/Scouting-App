<script setup lang="ts">
// The bar on top of a form. People know a robot by the color and the number on its bumper, so the form wears the same.
// It is fixed code and not part of a form, so no edit can hide which robot a report is about.
import { computed } from "vue";
import { matchName, seatName, sideOf } from "../../shared/schedule.ts";
import type { Seat } from "../../shared/types.ts";

const { team, seat, planned } = defineProps<{
  team: string | null;
  name: string; // of the team
  match: string | null; // "qm14"
  seat: Seat | null;
  title: string; // of the form; it fills the place of a team or a match the form does not have
  planned?: string | null; // the team that the schedule has for this seat
}>();

const side = computed(() => (seat ? sideOf(seat) : "neutral"));
/** A number that was typed always wins, and the number from the schedule stands beside it. */
const hint = computed(() => (planned && planned !== team ? "Schedule says " + planned : ""));
</script>

<template>
  <header class="bumper" :class="side">
    <slot />
    <div class="robot">
      <h2 v-if="team" class="big"><span class="hidden-text">Team </span>{{ team }}</h2>
      <h2 v-else class="big title">{{ title }}</h2>
      <span v-if="hint" class="hint">{{ hint }}</span>
      <span v-if="name" class="name">{{ name }}</span>
    </div>
    <div class="match">
      <b v-if="match" class="big">{{ matchName(match, true) }}</b>
      <b v-else-if="team" class="big title">{{ title }}</b>
      <span v-if="seat">{{ seatName(seat) }}</span>
    </div>
  </header>
</template>

<style scoped>
.bumper {
  display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; padding: 9px 12px 10px;
  color: #fff; box-shadow: inset 0 -5px 0 rgb(0 0 0 / .24); font-size: clamp(16px, 4vh, 1em); font-weight: 600; /* as .tabs in base.css */
}
.red { background: var(--red); }
.blue { background: var(--blue); }
.neutral { background: var(--ink); color: var(--panel); }
.bumper :focus-visible, :slotted(:focus-visible) { outline-color: currentColor; }

/* When the numbers or the longest words of both sides do not fit beside each other, the match goes below the robot. */
.robot, .match { flex: 1 1 min-content; max-width: 100%; display: flex; }
.robot { flex-wrap: wrap; align-items: center; gap: 0 10px; }
.match { flex-direction: column; align-items: flex-end; margin-inline-start: auto; font-size: .9em; text-align: end; white-space: nowrap; }
.match:not(:has(.title)) { flex-grow: 0; }

.big { font: 800 2.75em/.86 var(--display); letter-spacing: .01em; font-variant-numeric: tabular-nums; }
.match .big { font-size: 2.1em; line-height: 1; }
.big.title { max-width: 100%; font-size: 1.9em; line-height: 1; white-space: normal; overflow-wrap: break-word; }
.name { flex-basis: 100%; contain: inline-size; font-size: .9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hint { flex: 1 1 min-content; font-size: max(13px, .82em); line-height: 1.15; }

/* The back button. It lies over the empty space above the number, which is high with large letters and would take the taps. */
:slotted(button), :slotted(a) {
  position: relative; display: grid; place-items: center; flex: none; width: 44px; height: 44px; margin-inline-start: -10px; padding: 0;
  border: 0; background: none; color: inherit; cursor: pointer;
}

/* A phone that lies on its side: everything on one line. */
@media (max-height: 430px) {
  .bumper { padding-block: 2px 7px; }
  .big { font-size: 1.9em; line-height: 1; }
  .name { flex: 1 1 0; }
  .match { flex-direction: row; align-items: center; justify-content: flex-end; gap: 8px; }
  .match .big { font-size: 1.6em; }
}
</style>
