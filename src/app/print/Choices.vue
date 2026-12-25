<script setup lang="ts">
// What can be chosen before printing: blank or filled in, for which robots and matches, how the pages are used, and the paper.
import { computed } from "vue";
import { matchName, seatName, SEATS } from "../../shared/schedule.ts";
import type { EventInfo } from "../../shared/types.ts";
import { isKnown, type Choice, type Job } from "./job.ts";
import { PAPERS } from "./paper.ts";
import Pick from "./Pick.vue";

const { job, event } = defineProps<{ job: Job; event: EventInfo | null }>();
const choice = defineModel<Choice>({ required: true });
const change = (part: Partial<Choice>) => { choice.value = { ...choice.value, ...part }; };

const about = computed(() => job.form.doc.about);
const known = computed(() => isKnown(job.form.doc, event));
const matches = computed(() => event?.matches ?? []);
/** Without a choice, or when the schedule does not have the match any more, it is the first and the last one. */
const from = computed(() => matches.value.find(match => match.key === choice.value.from) ?? matches.value[0]);
const to = computed(() => matches.value.find(match => match.key === choice.value.to) ?? matches.value.at(-1));

const BLANK = [false, "Blank"] as const;
const FILLED = { robot: "From the schedule", team: "One for each team", match: "One for each match" };
const ROBOTS = [[null, "All six"] as const, ...SEATS.map(seat => [seat, seatName(seat)] as const)];
const CUTTING = [[false, "Pages stay whole"] as const, [true, "Pages are cut"] as const];
const SIZES = [["letter", PAPERS.letter.name] as const, ["a4", PAPERS.a4.name] as const];

const helpFilled = computed(() => {
  const missing = about.value === "team" ? "teams" : "schedule";
  if (!known.value) return "This phone has no " + missing + " yet, so the sheets cannot be filled in.";
  if (!job.isFilled || about.value !== "robot") return "";
  return "Match, team and seat are printed. The sheets of each scout are sorted by match.";
});
const helpCutting = computed(() => {
  if (!choice.value.forCutting) return "The sheets follow each other on every page.";
  const pages = about.value === "robot" ? "Take the pages of one scout and cut them all at once." : "Cut all pages at once.";
  const quarters = "top left on top, then top right, bottom left and bottom right", halves = "the upper halves on top of the lower halves";
  return pages + " Then lay the small piles on each other: " + (job.plan.perPage === 4 ? quarters : halves) + ".";
});
</script>

<template>
  <div class="choices">
    <Pick
      label="Sheets" :options="known ? [BLANK, [true, FILLED[about]]] : [BLANK]" :help="helpFilled"
      :model-value="job.isFilled" @update:model-value="change({ isFilled: $event })"
    />

    <template v-if="job.isFilled">
      <Pick
        v-if="about === 'robot'" label="Robots" :options="ROBOTS"
        :model-value="choice.seat" @update:model-value="change({ seat: $event })"
      />

      <section v-if="about !== 'team'" class="card matches">
        <h2>Matches</h2>
        <label class="field">From
          <select :value="from?.key" @change="change({ from: ($event.target as HTMLSelectElement).value })">
            <option v-for="{ key } in matches" :key="key" :value="key">{{ matchName(key) }}</option>
          </select>
        </label>
        <label class="field">To
          <select :value="to?.key" @change="change({ to: ($event.target as HTMLSelectElement).value })">
            <option v-for="{ key } in matches" :key="key" :value="key">{{ matchName(key) }}</option>
          </select>
        </label>
      </section>

      <Pick
        v-if="job.plan.perPage > 1" label="After printing" :options="CUTTING" :help="helpCutting"
        :model-value="choice.forCutting" @update:model-value="change({ forCutting: $event })"
      />
    </template>

    <Pick label="Paper" :options="SIZES" :model-value="choice.size" @update:model-value="change({ size: $event })" />
  </div>
</template>

<style scoped>
.choices { display: grid; align-content: start; gap: 8px; }
h2 { flex-basis: 100%; font: 650 1em/1.35 var(--words); }
.matches { display: flex; flex-wrap: wrap; gap: 6px; }
.field { flex: 1 1 170px; }
</style>
