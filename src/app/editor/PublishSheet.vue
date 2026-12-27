<script setup lang="ts">
// What would go live, what keeps it from that, and what only a person can say about it first.
import { computed, inject, nextTick, ref, shallowRef, useTemplateRef } from "vue";
import type { Publish } from "../../shared/api.ts";
import type { Reworded } from "../../shared/changes.ts";
import { titleOf } from "../../shared/doc.ts";
import { partIn, type Edit } from "../../shared/draft.ts";
import { DAY, matchName, playedNow } from "../../shared/schedule.ts";
import { canonical, count, hashOf, sentence } from "../../shared/text.ts";
import type { Item, Version } from "../../shared/types.ts";
import Outcome from "../common/Outcome.vue";
import { afterRest, isTyping, rest } from "../common/rest.ts";
import { complain, say, sentenceOf } from "../common/said.ts";
import Sheet from "../common/Sheet.vue";
import { load as loadStatus, now, status } from "../common/status.ts";
import { useWork } from "../common/work.ts";
import { call, Failed } from "../phone/api.ts";
import { bundle, refresh } from "../phone/bundle.ts";
import { path } from "../route.ts";
import ChangeList from "./ChangeList.vue";
import { broughtBack, EDITING } from "./editing.ts";
import NewWords from "./NewWords.vue";
import { startAnew } from "./parts.ts";
import TextBox from "./TextBox.vue";
import { noteFrom, whoseWork, withWaiting, workIn } from "./whose.ts";

const emit = defineEmits<{ close: [] }>();
const { draft, lead } = inject(EDITING)!, me = bundle.value!.me.name;
const { busy, outcome, run } = useWork();
const box = useTemplateRef<HTMLElement>("box");

/* ---------- what is in it ---------- */

// The draft as it was when the sheet was opened. What somebody else changes while this one is read waits for the next version.
// At first it is what the editor has already, so that the sheet opens in its full size.
const { file, waiting } = draft, seen = shallowRef(withWaiting(file.value!, waiting.value, me));
const isFresh = ref(false); // nobody can publish before everything is saved and looked at anew
async function look() {
  isFresh.value = false;
  await draft.load();
  seen.value = file.value!;
  if (!status.value) await loadStatus(); // or nobody would read here that a match is being played, or that no phone offers this
  isFresh.value = true;
}
void run(look);
void loadStatus();
/** What was pressed is gone after it. For a moment nothing can be pressed then, or a double tap would press what comes in its place. */
const step = (what: () => Promise<void>) => { if (!busy.value) void run(what).then(restIfOpen); };
/** Whoever has closed the sheet before the server has answered is at work in the editor again, and somebody may be typing the note. */
function restIfOpen() {
  if (box.value && !isTyping()) void rest();
}

const work = computed(() => workIn(seen.value, me));
const number = computed(() => Math.max(0, ...seen.value.versions.map(version => version.number)) + 1);
const live = computed(() => seen.value.versions.find(({ id }) => id === seen.value.base));
/** The version that scouts fill in now. None for a result screen, the look and a form that is new. */
const filled = computed(() => (seen.value.doc.kind === "form" ? live.value : undefined));
const isAway = computed(() => live.value && status.value?.designs.find(({ slug }) => slug === draft.slug)?.isAway);
const playing = computed(() => filled.value && playedNow(status.value?.event?.matches ?? [], now.value));
const whose = computed(() => whoseWork(work.value, !live.value, now.value));

/* ---------- what a person has to do first ---------- */

/** To the box where it is put right. The sheet gives the keyboard back to the button that has opened it, so this has to come after that. */
function goTo(part: string) {
  const place = lead(part);
  emit("close");
  void nextTick(() => rest(place));
}

const same = ref<Publish["same"]>([]);
const isSame = (ask: Reworded) => same.value.some(({ key, now }) => key === ask.key && now === ask.now);
const isReady = computed(() => work.value.changes.length > 0 && !work.value.stops.length);
const unanswered = computed(() => work.value.asks.filter(ask => !isSame(ask)).length);
const labelOf = ({ key, option }: Reworded) => (option ? (partIn(work.value.doc, key.split("/")[0]!)!.part as Item).label : "");
const showUnanswered = () => box.value?.querySelector<HTMLElement>(".new-words:not(:has([aria-pressed=true])) button")?.focus();

const renewed = ref<Reworded[]>([]); // what starts anew since the sheet was opened
/** An ordinary change of the draft, so the other admins see it, and Undo takes it back. */
const startAgain = (ask: Reworded) => step(async () => {
  await look(); // somebody else can have gone on with it, or have said the same
  if (!work.value.asks.some(({ key }) => key === ask.key)) return;
  draft.make(await anewAs(ask));
  renewed.value.push(ask);
  return look();
});
/** Two people can say it at the same moment. The new id comes from the old one and from what both have seen, so it is still one question. */
async function anewAs({ key, now }: Reworded): Promise<Edit[]> {
  const id = key.split("/").at(-1)!, { edits } = startAnew(work.value.doc, id);
  (edits[0] as { value: Item }).value.id = id.slice(0, 2) + (await hashOf([id, now, seen.value.base])).slice(0, 12);
  return edits;
}
const takeBack = () => step(() => {
  draft.undo();
  renewed.value.pop();
  return look();
});

/* ---------- publishing ---------- */

const LONGEST = 500; // letters of a note
/** Scouts read the note of a new version for a day, see Scout.vue. A second version on the same day must not hide the first note. */
const isRead = computed(() => filled.value && filled.value.number > 1 && now.value - Date.parse(filled.value.at) < DAY);
/** The version to which somebody has gone back here. The first note would say the opposite of what is true then. */
const back = computed(() => {
  const version = broughtBack.get(seen.value.id);
  return version?.live === seen.value.base ? version : undefined;
});
const first = computed(() => (isRead.value && !back.value ? filled.value!.note : ""));
/** What the box begins with. */
const start = computed(() => {
  if (back.value) return canonical(back.value.doc) === canonical(work.value.doc) ? "Version " + back.value.number + " is back." : "";
  const both = first.value && sentence(first.value) + " " + noteFrom(work.value);
  return both.length > LONGEST ? first.value : both;
});
const typed = ref<string | null>(null); // null: nobody has typed anything yet
const note = computed({ get: () => typed.value ?? start.value, set: words => { typed.value = words; } });

const publish = () => run(async () => {
  const { base, edits } = seen.value, ids = edits.map(({ edit }) => edit.id), title = titleOf(work.value.doc), wish: Publish = {
    doc: work.value.doc, base, design: seen.value.id, same: same.value, note: note.value.trim() || noteFrom(work.value), edits: ids,
  };
  const forgetSteps = draft.forgetSteps();
  try {
    const { reply } = await call<Version>("POST", "/api/admin/designs/" + draft.slug + "/publish", wish);
    draft.goLive(reply, ids);
    forgetSteps();
    void Promise.allSettled([draft.load(), loadStatus(), refresh()]);
    emit("close");
    afterRest(() => say("Version " + reply.number + (path.value === "/edit/" + draft.slug ? "" : " of " + title) + " is live."));
  } catch (e) {
    const isSure = e instanceof Failed && e.ours, what = isSure ? title + " was not published. " : "It is not sure that " + title + " was published. ";
    if (!box.value) complain(new Error(what + sentenceOf(e))); // whoever has closed the sheet would never hear of it
    if (isSure) await look().then(restIfOpen); // somebody has published meanwhile, so the list is a new one
    throw e;
  }
});
</script>

<template>
  <Sheet :title="'Publish version ' + number" @close="emit('close')">
    <div ref="box" class="stack">
      <p v-if="whose">{{ whose }}</p>
      <template v-if="work.stops.length">
        <p>{{ count(work.stops.length, "thing keeps", "things keep") }} it from going live:</p>
        <ul class="rows">
          <li v-for="{ part, says } in work.stops" :key="part + says">
            <button type="button" class="link" @click="goTo(part)">{{ says }}</button>
          </li>
        </ul>
      </template>
      <p v-else-if="!work.changes.length">This is the same as version {{ live?.number }}, so there is nothing to publish.</p>
      <template v-else>
        <NewWords
          v-for="ask in work.asks" :key="ask.key" :ask="ask" :inside="labelOf(ask)" :is-same="isSame(ask)" :is-busy="busy"
          @same="same.push({ key: ask.key, now: ask.now })" @different="startAgain(ask)"
        />
        <div v-for="({ was, now: words }, n) in renewed" :key="n" class="renewed">
          <p>{{ words }} starts empty, and {{ was }} is retired with its answers.</p>
          <button v-if="n === renewed.length - 1 && draft.canUndo.value" type="button" class="link" :aria-disabled="busy" @click="takeBack">
            Take that back
          </button>
        </div>
        <p v-if="isAway">This {{ work.doc.kind === "form" ? "form" : "screen" }} is off the phones. It stays off them.</p>
        <ChangeList :work="work" :slug="draft.slug" :is-first="!live" />

        <label class="labeled">
          <b>What did you change?</b>
          <span class="field">
            <TextBox v-model="note" :placeholder="noteFrom(work)" :maxlength="LONGEST" aria-describedby="publish-note" />
          </span>
        </label>
        <small id="publish-note">
          {{ filled ? "Scouts read it on their first screen until they save a report on it, for a day at most." : "Admins read it under History." }}
          {{ first ? "They still read the note of version " + filled!.number + "." : "" }}
        </small>
        <p v-if="playing" class="playing"><b>{{ matchName(playing.key) }} is being played now.</b> It is better to publish between two matches.</p>
        <p>
          Phones with signal get version {{ number }} within five minutes, all others when they reconnect.
          {{ filled ? "A form that is open is finished as it was started, and every answer counts." : "" }}
        </p>
      </template>

      <Outcome :outcome="outcome" />
      <div class="keys steps">
        <button v-if="!isFresh && !busy" type="button" class="main" @click="step(look)">Try again</button>
        <button v-else-if="isReady && unanswered" type="button" class="main" @click="showUnanswered">
          Answer the {{ unanswered > 1 ? count(unanswered, "question") : "question" }} first
        </button>
        <button v-else-if="isReady" type="button" class="main" :aria-disabled="busy" @click="publish">
          {{ busy ? "One moment" : "Publish version " + number }}
        </button>
        <button type="button" class="key" @click="emit('close')">Keep editing</button>
      </div>
    </div>
  </Sheet>
</template>

<style scoped>
.renewed { display: flex; align-items: center; gap: 12px; }
.renewed p { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.renewed [aria-disabled="true"] { opacity: .5; cursor: default; } /* as pale as the buttons in base.css */
.playing { padding: 8px 11px; border: 2px solid var(--ink); border-radius: calc(var(--radius) * .6); }
.steps { align-items: stretch; }
.main { flex: 2 1 200px; width: auto; }
.steps .key { flex: 1 1 120px; }
</style>
