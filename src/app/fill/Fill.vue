<script setup lang="ts">
// One report: to fill in, to correct, or only to read once it is saved. It always shows the form it was started with.
import { computed, onBeforeUnmount, provide, ref } from "vue";
import { checkAnswers, pagesToFill } from "../../shared/form.ts";
import { teamIn } from "../../shared/schedule.ts";
import { count } from "../../shared/text.ts";
import type { Report } from "../../shared/types.ts";
import { matchOf, nameWindow, teamName } from "../common/lookup.ts";
import { hasLost, rememberOpen, takeAgain } from "../common/reports.ts";
import { rest } from "../common/rest.ts";
import { attempt, hush, say } from "../common/said.ts";
import Sheet from "../common/Sheet.vue";
import StateWord from "../common/StateWord.vue";
import { AROUND } from "../form/around.ts";
import Bumper from "../form/Bumper.vue";
import CountCheck from "../form/CountCheck.vue";
import PageView from "../form/PageView.vue";
import Undo from "../form/Undo.vue";
import { online } from "../phone/bundle.ts";
import { making, picture } from "../phone/photos.ts";
import { change, kept } from "../phone/queue.ts";
import { refreshResults } from "../results/data.ts";
import { fromResults, go, path } from "../route.ts";
import { Icon } from "../style/icons.ts";
import { playedAfterAll, writtenIn } from "./askFirst.ts";
import { correctedIn } from "./corrected.ts";
import LastLinks from "./LastLinks.vue";
import Move from "./Move.vue";
import { openReport, saving } from "./openReport.ts";
import { stayOn } from "./stayOn.ts";
import TakeBack from "./TakeBack.vue";

const { id } = defineProps<{ id: string }>();
const open = openReport(id), { doc, report, isDraft, wasSaved, page, taps, cannotOpen, notStored, isOld } = open;

const entry = computed(() => kept.value.find(k => k.id === id));
const match = computed(() => matchOf(report.value?.match ?? null, report.value?.event));

provide(AROUND, {
  get red() { return match.value?.red ?? []; },
  get blue() { return match.value?.blue ?? []; },
  teamName,
  keep: open.addPhoto,
  picture,
});

/* ---------- opening and leaving ---------- */

async function load() {
  await open.load();
  void rememberOpen(isDraft.value ? id : null);
  if (!isDraft.value) void refreshResults(); // what an admin has corrected comes with them, and they are up to five minutes old
  void rest(); // from now on, because on a slow phone the form comes up later than the screen
}
void load();
stayOn(() => isDraft.value);

const isLost = computed(() => !!entry.value && hasLost(entry.value)); // one of its photos
const corrected = computed(() => (report.value && !isDraft.value ? correctedIn(report.value, doc.value!) : ""));
/** Opens a saved report again to change it. */
const correct = () => attempt(async () => {
  if (isLost.value) await takeAgain(entry.value!);
  else await change(id);
  await load();
});

const board = fromResults(); // an admin fills in there what nobody has, and most of the time it is not the only one
const wayBack = computed(() => board || (wasSaved.value ? "/mine" : doc.value?.about === "team" ? "/pits" : "/"));
function leave(words: string) {
  go(wayBack.value);
  say(words);
}

onBeforeUnmount(() => {
  if (path.value === "/fill/" + id) return; // somebody works on the code of this screen, and the new one takes its place
  void rememberOpen(null);
  open.close().catch(() => {}); // an empty form that stays because the storage fails does no harm
});

/* ---------- pages ---------- */

const pages = computed(() => (isDraft.value ? pagesToFill(doc.value!) : doc.value!.pages));
const shown = computed(() => pages.value[page.value] ?? pages.value[0]!);
const next = computed(() => pages.value[page.value + 1]);

const didNotPlay = computed(() => report.value?.outcome === "no_show");

const title = computed(() => doc.value && doc.value.title + ", " + (didNotPlay.value ? "did not play" : shown.value.title));
nameWindow(() => [report.value?.team, title.value].filter(Boolean).join(", "));

function turnTo(n: number) {
  if (n === page.value) return;
  open.turnTo(n);
  hush();
  void rest();
}

/* ---------- saving ---------- */

const { ask, want, isSaving, problem, save, goOn } = saving(id, open, () => {
  const words = wasSaved.value ? "Your change is saved on this phone." : "Saved on this phone.";
  leave(online.value ? words : words + " It sends itself when there is signal.");
});
const saveWords = computed(() => {
  if (!isSaving.value) return wasSaved.value ? "Save change" : "Save report";
  return making.value ? "Waiting for " + count(making.value, "photo") : "Saving";
});

/* ---------- match and robot ---------- */

const isMoving = ref(false);
const about = computed(() => ({ robot: "match or robot", team: "team", match: "match" })[doc.value!.about]);
/** The team stands in the report, whatever the schedule says by now. */
const planned = computed(() => (match.value && report.value!.seat ? teamIn(match.value, report.value!.seat) : null));

/** The page looks quite different then, so it rests as after a change of page. */
function played(part: Partial<Report>) {
  open.change(part);
  void rest();
}
</script>

<template>
  <main v-if="cannotOpen" class="screen-body gone">
    <h1>This report cannot be opened</h1>
    <p>{{ cannotOpen }}</p>
    <p><a class="main" href="/">Go to Scout</a></p>
  </main>

  <template v-else-if="doc && report">
    <Bumper
      class="bumper" :class="{ movable: isDraft }" :team="report.team" :name="teamName(report.team)" :match="report.match" :seat="report.seat"
      :title="doc.title" :planned="planned" :inert="isSaving"
    >
      <button type="button" aria-label="Back" @click="go(wayBack)"><Icon name="left" :size="26" /></button>
      <button v-if="isDraft" type="button" class="change" :aria-label="'Change ' + about" @click="isMoving = true">
        <Icon name="pencil" :size="17" />
      </button>
    </Bumper>
    <nav v-if="pages.length > 1 && !didNotPlay" class="tabs" aria-label="Pages of this form" :inert="isSaving">
      <button v-for="(one, n) in pages" :key="one.id" type="button" :aria-current="one === shown ? 'page' : undefined" @click="turnTo(n)">
        {{ one.title }}
      </button>
    </nav>
    <p v-if="!isDraft && entry" class="how-far">
      <StateWord :report="entry" />
      <span v-if="report.takenBack">Taken back. It does not count until somebody corrects and saves it.</span>
      <span v-else>{{ entry.trouble || "Saved by " + report.scout }}</span>
    </p>
    <p v-if="corrected" class="how-far">{{ corrected }}</p>

    <main :key="shown.id" class="screen-body" :inert="isSaving">
      <h1 class="hidden-text" tabindex="-1">{{ title }}</h1>
      <section v-if="didNotPlay" class="card away">
        <h2>This robot did not play</h2>
        <p>Nothing counts for it in this match.</p>
        <p v-for="item in writtenIn(doc, report)" :key="item.id"><b>{{ item.label }}:</b> {{ report.answers[item.id] }}</p>
        <button v-if="isDraft" type="button" class="key" @click="played(playedAfterAll(doc, report))">It played after all</button>
      </section>
      <template v-else>
        <CountCheck
          v-if="isDraft && !next && !shown.big" :doc="doc" :answers="report.answers" :untapped="report.untapped" @answer="open.answer"
        />
        <PageView
          v-if="shown.items.length" :page="shown" :answers="report.answers" :readonly="!isDraft" :wrong="checkAnswers(doc, report.answers)"
          :want="want" @answer="open.answer"
        />
      </template>
      <LastLinks
        v-if="isDraft && (!next || didNotPlay)" :report="report" :about="doc.about" :what-else="about" @change="open.change"
        @move="isMoving = true" @away="played({ outcome: 'no_show' })"
      />
    </main>

    <div v-if="problem || notStored" class="problem">
      <p role="alert">{{ problem || notStored }}</p>
      <button v-if="!problem" type="button" class="key" @click="open.store">Try again</button>
    </div>
    <footer class="savebar">
      <template v-if="!isDraft">
        <TakeBack v-if="!report.takenBack && !isLost" :id="id" @done="leave('This report does not count any more.')" />
        <button type="button" class="main" @click="correct">{{ isLost ? "Take it again" : "Correct this report" }}</button>
      </template>
      <template v-else>
        <Undo v-if="shown.big && !didNotPlay" :doc="doc" :answers="report.answers" :taps="taps" @undo="open.undo" />
        <button v-if="next && !didNotPlay" type="button" class="main" @click="turnTo(page + 1)">Next: {{ next.title }}</button>
        <button v-else type="button" class="main" :aria-disabled="isSaving" @click="save()">{{ saveWords }}</button>
      </template>
    </footer>

    <Sheet v-if="ask" :title="ask.title" @close="goOn(turnTo)">
      <button v-for="{ reply, words } in ask.replies" :key="reply" type="button" class="key" @click="save(reply)">{{ words }}</button>
      <button type="button" class="link" @click="goOn(turnTo)">Keep filling in</button>
    </Sheet>
    <Move v-if="isMoving" :report="report" :about="doc.about" @change="open.change" @close="isMoving = false" />
    <Sheet v-if="isOld" :title="isOld" @close="load">
      <button type="button" class="key" @click="load">Open it again</button>
    </Sheet>
  </template>
</template>

<style scoped>
.gone { gap: 14px; padding: 24px 16px; }
.gone > * { width: 100%; max-width: 560px; margin-inline: auto; }

.bumper { position: relative; }
.movable { padding-inline-end: 34px; } /* room for the pencil */
/* Lies over everything beside the back button, because people tap the number that is wrong. */
.bumper .change { position: absolute; inset: 0 0 5px 48px; place-items: center end; width: auto; height: auto; margin: 0; padding: 0 9px; }
.change:focus-visible { outline-offset: -4px; }

.how-far {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; width: 100%; max-width: var(--form); margin-inline: auto;
  padding: 8px 12px 0; line-height: 1.25;
}
.how-far > span:last-child { flex: 1 1 200px; }
.away { display: grid; gap: 8px; justify-items: start; width: min(860px, 100% - 20px); margin: 10px auto; overflow-wrap: anywhere; }

.problem { display: flex; align-items: center; gap: 10px; width: 100%; max-width: var(--form); margin-inline: auto; padding: 8px 10px 0; }
.problem p { flex: 1; min-width: 0; padding-inline-start: 10px; border-inline-start: 5px solid var(--red); font-weight: 600; }
</style>
