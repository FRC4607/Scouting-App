<script setup lang="ts">
// The first screen: what comes next, what is not finished yet, and the ways to everything else.
import { computed, ref } from "vue";
import type { Design } from "../../shared/api.ts";
import { beganAt, DAY, isOver } from "../../shared/schedule.ts";
import { list } from "../../shared/text.ts";
import { aboutOf, noEvent, titleOf } from "../common/lookup.ts";
import PlacePicker from "../common/PlacePicker.vue";
import { hasLooked, points } from "../common/readiness.ts";
import ReadyList from "../common/ReadyList.vue";
import ReportRow from "../common/ReportRow.vue";
import { startReport } from "../common/reports.ts";
import { attempt } from "../common/said.ts";
import ScreenHead from "../common/ScreenHead.vue";
import Sheet from "../common/Sheet.vue";
import { dateOf } from "../common/times.ts";
import { bundle, gotAt, matchForm, online, outdated, phoneTime } from "../phone/bundle.ts";
import { kept, type Place } from "../phone/queue.ts";
import { updateNow, updateReady, updating } from "../phone/update.ts";
import { nextDraft } from "./next.ts";
import NextMatch from "./NextMatch.vue";
import OtherForms from "./OtherForms.vue";

const event = computed(() => bundle.value?.event);
const isPast = computed(() => !!event.value && isOver(event.value, phoneTime.value));
const unfinished = computed(() => kept.value.filter(k => k.draft && k !== nextDraft.value));
const missing = computed(() => points.value.filter(point => point.matters && !point.isDone));

/**
 * "Saturday, March 13", as long as the event has not begun. The time of a match says more than the first day, which is a wrong one in the
 * evening for the event of development. Without a schedule the event begins at midnight here, and not in Greenwich.
 */
const begins = computed(() => {
  if (!event.value) return "";
  const { starts, matches } = event.value, hasTimes = matches.some(({ time }) => time);
  const at = hasTimes ? beganAt(event.value) : dateOf(starts).getTime();
  return phoneTime.value < at && new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
});
/**
 * Whoever has filled in a form all day does not look for a new question, and would save its No without having seen it. A tablet can get the
 * form long after it was published, so the day begins when it is here. It ends with the first report on it.
 */
const changed = computed(() => (bundle.value?.designs ?? []).filter(({ kind, live }) => kind === "form" && live.number > 1
  && phoneTime.value - gotAt(live) < DAY && !kept.value.some(({ report }) => report?.version === live.id)));

/* ---------- starting ---------- */

const choosing = ref<{ form: Design; place: Place } | null>(null); // the scout picks match and robot by hand
const choose = (form: Design, place: Place) => { choosing.value = { form, place }; };

/** Before the playoffs a schedule can know a match, but not yet its teams. Then the scout has to say which robot it is. */
function start(form: Design, place: Place) {
  if (aboutOf(form) === "robot" && !place.team) choose(form, place);
  else void attempt(() => startReport(form, place));
}
function startChosen(place: Place) {
  const { form } = choosing.value!;
  choosing.value = null;
  start(form, place);
}
</script>

<template>
  <ScreenHead :title="'Hi, ' + bundle!.me.name" />
  <main class="screen-body">
    <p class="event" :class="{ notice: !event || event.practice || isPast || begins }">
      <template v-if="!event">{{ noEvent }}</template>
      <template v-else-if="event.practice">Practice event. Nothing you save here counts.</template>
      <template v-else-if="isPast">
        {{ event.name }} is over.
        {{ online ? "Ask an admin to choose the next event." : "Open the app where there is signal, so that it gets the next event." }}
      </template>
      <template v-else-if="begins">{{ event.name }} begins on {{ begins }}. What you save now counts already.</template>
      <template v-else>{{ event.name }}</template>
    </p>

    <div class="columns">
      <div>
        <NextMatch v-if="event && matchForm" :form="matchForm" @start="start(matchForm, $event)" @choose="choose(matchForm, $event)" />
      </div>
      <div>
        <section v-if="updateReady" class="card" aria-label="Update">
          <h2>A new version of the app is ready</h2>
          <p>It takes a few seconds. Your reports stay on this phone.</p>
          <button type="button" class="key" :aria-disabled="updating" @click="updateNow">{{ updating ? "One moment" : "Update now" }}</button>
        </section>
        <section v-else-if="outdated.length" class="card" aria-label="Update">
          <h2>This app needs an update</h2>
          <p>The newest version of {{ list(outdated) }} does not work in it yet. The update loads by itself when there is signal.</p>
        </section>
        <section v-for="form in changed" :key="form.live.id" class="card" aria-label="Changed form">
          <h2>The {{ titleOf(form) }} form has changed</h2>
          <p v-if="form.live.note">{{ form.live.note }}</p>
        </section>
        <section v-if="hasLooked && missing.length" class="card" aria-label="Ready for no signal">
          <h2>Not ready for no signal yet</h2>
          <ReadyList :points="missing" />
        </section>

        <section v-if="unfinished.length" class="card" aria-label="Not finished">
          <h2>Not finished</h2>
          <ReportRow v-for="one in unfinished" :key="one.id" :report="one" />
        </section>
        <OtherForms v-if="event" @start="start" @choose="choose" />
      </div>
    </div>
  </main>

  <Sheet v-if="choosing" :title="aboutOf(choosing.form) === 'match' ? 'Another match' : 'Different match or robot'" @close="choosing = null">
    <PlacePicker :about="aboutOf(choosing.form)" :place="choosing.place" :event="event!.key" action="Start" @pick="startChosen" />
    <button type="button" class="link" @click="choosing = null">Go back</button>
  </Sheet>
</template>

<style scoped>
.event { width: 100%; max-width: var(--screen); margin-inline: auto; padding: 0 12px; color: var(--soft); }
.notice { color: var(--ink); font-weight: 650; }
.columns {
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; width: 100%; max-width: var(--screen); margin-inline: auto;
  padding: 10px;
}
.columns > div { display: flex; flex-direction: column; gap: 10px; }
.columns > div:empty { display: none; }
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
section > .key { justify-self: start; }

@media (min-width: 760px) {
  .columns { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); align-items: start; }
}
</style>
