<script setup lang="ts">
// One report for an admin: what the scout has said, what was corrected, and everything that can be put right.
import { computed, onBeforeUnmount, provide, ref, useTemplateRef, watch } from "vue";
import { valueOf } from "../../shared/fixes.ts";
import { kindOf } from "../../shared/form.ts";
import { teamIn } from "../../shared/schedule.ts";
import type { Answer, FixField, Item } from "../../shared/types.ts";
import { matchOf, nameWindow, placeName, teamName } from "../common/lookup.ts";
import PlacePicker from "../common/PlacePicker.vue";
import { rest } from "../common/rest.ts";
import Sheet from "../common/Sheet.vue";
import { keepFresh, now, status } from "../common/status.ts";
import { moment } from "../common/times.ts";
import { tryAgain } from "../common/work.ts";
import { AROUND } from "../form/around.ts";
import Bumper from "../form/Bumper.vue";
import PageView from "../form/PageView.vue";
import { bundle } from "../phone/bundle.ts";
import { picture } from "../phone/photos.ts";
import type { Place } from "../phone/queue.ts";
import { fromResults } from "../route.ts";
import { Icon } from "../style/icons.ts";
import { openFile } from "./correct.ts";
import NeedsLook from "./NeedsLook.vue";
import { wordsFor } from "./words.ts";

const { id } = defineProps<{ id: string }>();
const open = openFile(id), { file, doc, unsaved, trouble, shown, problems, isCorrected, change, answer, settle, load, leave } = open;

keepFresh();
watch(status, load); // with every look at the setup, because the scout or another admin may have changed something
const body = useTemplateRef<HTMLElement>("body");
// The form comes up later than the screen, so it rests once more then. Whoever has left meanwhile is busy, maybe with this same report again.
// And whoever comes back while a change is on its way has the form at once.
if (!file.value) void load().then(() => { if (body.value) void rest(); });
onBeforeUnmount(leave);

const board = fromResults(); // empty when somebody comes from the list
const report = computed(() => shown.value?.report);
const title = computed(() => (report.value ? placeName(report.value) : "Report"));
nameWindow(() => title.value);
/** The state of the setup can come later than the report. The name of the active event is here already. */
const words = computed(() => wordsFor(file.value!, status.value?.events ?? [bundle.value?.event ?? []].flat()));

/* ---------- the form ---------- */

const hasPlayed = computed(() => report.value!.outcome === "played");
/** Big buttons cannot count down, so here all are small. About a robot that was not there only what somebody has written counts. */
const pages = computed(() => (doc.value?.pages ?? [])
  .map(page => ({ ...page, big: false, items: page.items.filter(item => hasPlayed.value || kindOf(item) === "text").map(readable) }))
  .filter(page => page.items.length));
/** People want to see something on a photo. */
const readable = (item: Item): Item => (kindOf(item) === "photos" ? { ...item, width: "full" } : item);

/** What is typed is stored when somebody leaves the box, see the template. */
function changeAnswer(question: string, value: Answer) {
  answer(question, value, !!document.activeElement?.matches("[data-question='" + question + "'] :is(input, textarea)"));
  const isPhotos = pages.value.some(page => page.items.some(item => item.id === question && kindOf(item) === "photos"));
  if (isPhotos) void goTo(`answers.${question}`); // one was taken out, and the button is gone together with it
}

const match = computed(() => matchOf(report.value?.match ?? null, report.value?.event));
const planned = computed(() => (match.value && report.value!.seat ? teamIn(match.value, report.value!.seat) : null));
provide(AROUND, {
  get red() { return match.value?.red ?? []; },
  get blue() { return match.value?.blue ?? []; },
  teamName,
  keep: async () => {}, // the buttons for it are hidden, see the styles
  picture,
  typesCounts: true,
});

/* ---------- match, robot, team and event ---------- */

const about = computed(() => doc.value?.about ?? (report.value!.seat ? "robot" : report.value!.match ? "match" : "team"));
const isMoving = ref(false);
function move(where: Place & { event: string }) {
  for (const field of ["event", "match", "seat", "team"] as const) if (where[field] !== report.value![field]) change(field, where[field]);
  isMoving.value = false;
}

/** What was corrected here. Another robot has another seat and another number, so that is one line and goes back in one step. */
const places = computed((): { fields: FixField[]; said: string }[] => {
  const moved = (["match", "seat", "team"] as const).filter(isCorrected), { sent } = file.value!;
  const one = (field: FixField) => (isCorrected(field) ? [{ fields: [field], said: words.value.said(field) }] : []);
  const place = moved.length > 1 ? [{ fields: moved, said: sent.scout + " said " + placeName(sent) }] : moved.flatMap(one);
  return [...one("event"), ...place, ...one("outcome")];
});

/** The question as a whole takes the focus and not its box, so that the keyboard of a phone stays closed. */
const goTo = (field: FixField) => rest(() =>
  document.querySelector<HTMLElement>("[data-question='" + field.slice(8) + "'] .question") ?? document.querySelector("h1"));
function putBack(...fields: FixField[]) {
  for (const field of fields) change(field, valueOf(file.value!.sent, field));
  void goTo(fields[0]!); // the button is gone
}
</script>

<template>
  <main v-if="!report" ref="body" class="screen-body asking">
    <h1 tabindex="-1">Report</h1>
    <p v-if="!trouble" role="status">Asking the server</p>
    <div v-else class="keys">
      <p role="alert">{{ trouble }}</p>
      <button type="button" class="key" @click="tryAgain(load)">Try again</button>
    </div>
    <a class="link" href="/reports">All reports</a>
  </main>

  <template v-else>
    <Bumper
      :team="report.team" :name="teamName(report.team)" :match="report.match" :seat="report.seat" :title="doc?.title ?? 'Report'"
      :planned="planned"
    >
      <a :href="board || '/reports'" :aria-label="board ? 'Back' : 'Back to all reports'"><Icon name="left" :size="26" /></a>
    </Bumper>
    <main ref="body" class="screen-body" @focusout="settle()">
      <h1 class="hidden-text" tabindex="-1">{{ title }}</h1>
      <div class="stack parts">
        <NeedsLook :open="open" :words="words" @go="goTo" />

        <section class="card stack" aria-label="About this report">
          <p v-if="!shown!.counted">
            <b>This report does not count.</b>
            {{ file!.sent.takenBack ? file!.sent.scout + " has taken it back." : "An admin has left it out." }}
          </p>
          <p>
            <b>{{ file!.sent.scout }}</b> saved this {{ doc?.title }} report {{ moment(file!.savedAt, now) }}.
            It belongs to {{ words.show("event", report.event) }}.
          </p>
          <p><small>Changes are saved at once. The scout’s own answers are kept. Every correction can be put back.</small></p>
          <p v-for="{ fields, said } in places" :key="said" class="before">
            {{ said }} <button type="button" class="link" :aria-label="'Put back, ' + said" @click="putBack(...fields)">Put back</button>
          </p>
          <div class="keys">
            <button type="button" class="key" @click="isMoving = true">
              Change {{ { robot: "match, robot", team: "team", match: "match" }[about] }} or event
            </button>
            <button v-if="about === 'robot'" type="button" class="key" @click="change('outcome', hasPlayed ? 'no_show' : 'played')">
              {{ hasPlayed ? "It did not play" : "It played after all" }}
            </button>
            <button type="button" class="key" @click="change('counted', !shown!.counted)">
              {{ shown!.counted ? "Leave this report out" : "Count it again" }}
            </button>
          </div>
        </section>

        <div class="form">
          <p v-if="!hasPlayed" class="card">This robot did not play. Nothing counts for it in this match.</p>
          <section v-for="page in pages" :key="page.id">
            <h2>{{ page.title }}</h2>
            <PageView :page="page" :answers="report.answers" :wrong="problems" @answer="changeAnswer">
              <template #under="{ item }">
                <p v-if="isCorrected(`answers.${item.id}`)" class="before">
                  {{ words.said(`answers.${item.id}`) }}
                  <button type="button" class="link" :aria-label="'Put back, ' + item.label" @click="putBack(`answers.${item.id}`)">
                    Put back
                  </button>
                </p>
                <small v-else-if="report.untapped.includes(item.id)" class="before">{{ file!.sent.scout }} did not tap it</small>
              </template>
            </PageView>
          </section>
        </div>

        <section class="card stack history" aria-label="History">
          <h2>History</h2>
          <ul class="rows">
            <li v-for="({ who, did, at, isUndone }, n) in words.history()" :key="n">
              <b>{{ who }}</b> {{ did }}, {{ moment(at, now) }}.<template v-if="isUndone"> It was put back.</template>
            </li>
          </ul>
        </section>
      </div>
    </main>
    <Sheet v-if="isMoving" title="What is this report about?" @close="isMoving = false">
      <PlacePicker :about="about" :place="report" :event="report.event" :events="status?.events" action="Change to" @pick="move" />
      <button type="button" class="link" @click="isMoving = false">Leave it as it is</button>
    </Sheet>
  </template>

  <div v-if="trouble && report" class="trouble">
    <p role="alert">{{ unsaved().length ? "Not saved. " : "" }}{{ trouble }}</p>
    <button type="button" class="key" @click="tryAgain(load)">Try again</button>
  </div>
</template>

<style scoped>
.asking { gap: 10px; padding: 16px 12px; }
.asking .keys { align-items: center; }
.parts, .trouble { width: 100%; max-width: var(--screen); margin-inline: auto; padding-block: 10px; }
.card { margin-inline: 10px; overflow-wrap: anywhere; }
.before { display: flex; flex-wrap: wrap; align-items: center; gap: 0 12px; flex-basis: 100%; overflow-wrap: anywhere; }

.form { min-width: 0; }
.form h2 { padding: 8px 12px 0; }
.form :deep(:is(.take, .choose, .to-do)) { display: none; } /* photos can only be looked at here, as large as they fit and all of them */
.form :deep(.shots) { grid-template-columns: minmax(0, 1fr); }
.form :deep(:is(img, .blank)) { aspect-ratio: auto var(--shape, 4/3); max-height: 80vh; object-fit: contain; }
.form :deep(::placeholder) { opacity: 0; } /* the example in an empty box would look like an answer */

.trouble { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding-inline: 10px; }
.trouble p { flex: 1 1 200px; padding-inline-start: 10px; border-inline-start: 5px solid var(--red); font-weight: 600; }

@media (min-width: 900px) {
  .parts { grid-template-columns: minmax(0, 1fr) 350px; column-gap: 0; align-items: start; }
  .parts > :not(.form, .history) { grid-column: 1 / -1; }
  .history { margin-inline-start: 0; } /* the page beside it has an edge of its own */
}
</style>
