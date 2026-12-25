<script setup lang="ts">
// What would go live, what keeps it from that, and what only a person can say about it first.
import { computed, inject, nextTick, onMounted, ref, shallowRef, useTemplateRef } from "vue";
import type { DesignFile, Publish } from "../../shared/api.ts";
import type { Reworded } from "../../shared/changes.ts";
import { partIn } from "../../shared/draft.ts";
import { matchName, playedNow } from "../../shared/schedule.ts";
import { count } from "../../shared/text.ts";
import type { Item, Version } from "../../shared/types.ts";
import Outcome from "../common/Outcome.vue";
import { rest } from "../common/rest.ts";
import { say } from "../common/said.ts";
import Sheet from "../common/Sheet.vue";
import { load as loadStatus, now, status } from "../common/status.ts";
import { useWork } from "../common/work.ts";
import { call, Failed } from "../phone/api.ts";
import { bundle, refresh } from "../phone/bundle.ts";
import ChangeList from "./ChangeList.vue";
import { EDITING } from "./editing.ts";
import NewWords from "./NewWords.vue";
import { startAnew } from "./parts.ts";
import { workIn } from "./whose.ts";

const emit = defineEmits<{ close: [] }>();
const { draft, lead } = inject(EDITING)!;
const { busy, outcome, run } = useWork();
const box = useTemplateRef<HTMLElement>("box");

/* ---------- what is in it ---------- */

// The draft as it was when the sheet was opened. What somebody else changes while this one is read waits for the next version.
const seen = shallowRef<DesignFile | null>(null);
const work = computed(() => seen.value && workIn(seen.value, bundle.value!.me.name));
/** Everything that was changed here is saved first, so that it is in it. */
async function look() {
  await draft.load().catch(e => { seen.value = null; throw e; });
  seen.value = draft.file.value;
}
/** What was pressed is gone after it. For a moment nothing can be pressed then, or a double tap would press what comes in its place. */
const step = (what: () => Promise<void>) => run(what).then(() => rest());
onMounted(() => { void run(look); void loadStatus(); });

const file = computed(() => seen.value ?? draft.file.value!);
const number = computed(() => Math.max(0, ...file.value.versions.map(version => version.number)) + 1);
const live = computed(() => file.value.versions.find(({ id }) => id === file.value.base));
/** The version that scouts fill in now. None for a result screen, the look and a form that is new. */
const filled = computed(() => (file.value.doc.kind === "form" ? live.value : undefined));
const isAway = computed(() => live.value && status.value?.designs.find(({ slug }) => slug === draft.slug)?.isAway);
const playing = computed(() => filled.value && playedNow(status.value?.event?.matches ?? [], now.value));

/* ---------- what a person has to do first ---------- */

/** To the box where it is put right. The sheet gives the keyboard back to the button that has opened it, so this has to come after that. */
function goTo(part: string) {
  const place = lead(part);
  emit("close");
  void nextTick(() => rest(place));
}

const same = ref<Publish["same"]>([]);
const isSame = (ask: Reworded) => same.value.some(({ key, now }) => key === ask.key && now === ask.now);
const isReady = computed(() => !!work.value?.changes.length && !work.value.stops.length);
const unanswered = computed(() => work.value!.asks.filter(ask => !isSame(ask)).length);
const labelOf = ({ key, option }: Reworded) => (option ? (partIn(work.value!.doc, key.split("/")[0]!)!.part as Item).label : "");
const showUnanswered = () => box.value?.querySelector<HTMLElement>(".new-words:not(:has([aria-pressed=true])) button")?.focus();

const renewed = ref<Reworded[]>([]); // what starts anew since the sheet was opened
/** An ordinary change of the draft, so the other admins see it, and Undo takes it back. */
const startAgain = (ask: Reworded) => step(() => {
  draft.make(startAnew(work.value!.doc, ask.key.split("/").at(-1)!).edits);
  renewed.value.push(ask);
  return look();
});
const takeBack = () => step(() => {
  draft.undo();
  renewed.value.pop();
  return look();
});

/* ---------- publishing ---------- */

const DAY = 24 * 60 * 60 * 1000;
/** Scouts read the note of a new version for a day, see Scout.vue. A second version on the same day must not hide the first note. */
const isRead = computed(() => filled.value && filled.value.number > 1 && now.value - Date.parse(filled.value.at) < DAY);
const typed = ref<string | null>(null); // null: nobody has typed anything yet
const note = computed({ get: () => typed.value ?? (isRead.value ? filled.value!.note : ""), set: words => { typed.value = words; } });

const publish = () => run(async () => {
  const { base, edits } = seen.value!, wish: Publish = {
    doc: work.value!.doc, base, same: same.value, note: note.value.trim(), edits: edits.map(({ edit }) => edit.id),
  };
  try {
    const { reply } = await call<Version>("POST", "/api/admin/designs/" + draft.slug + "/publish", wish);
    say("Version " + reply.number + " is live.");
    void Promise.allSettled([draft.load(), loadStatus(), refresh()]);
    emit("close");
  } catch (e) {
    if (e instanceof Failed && e.ours) await look().then(() => void rest()); // somebody has published meanwhile, so the list is a new one
    throw e;
  }
});
</script>

<template>
  <Sheet :title="'Publish version ' + number" @close="emit('close')">
    <div ref="box" class="stack">
      <p v-if="!work && busy" role="status">Looking at what has changed</p>
      <template v-else-if="work?.stops.length">
        <p>{{ count(work.stops.length, "thing keeps", "things keep") }} it from going live:</p>
        <ul class="rows">
          <li v-for="{ part, says } in work.stops" :key="part + says">
            <button type="button" class="link" @click="goTo(part)">{{ says }}</button>
          </li>
        </ul>
      </template>
      <p v-else-if="work && !work.changes.length">This is the same as version {{ live?.number }}, so there is nothing to publish.</p>
      <template v-else-if="work">
        <NewWords
          v-for="ask in work.asks" :key="ask.key" :ask="ask" :inside="labelOf(ask)" :is-same="isSame(ask)"
          @same="same.push({ key: ask.key, now: ask.now })" @different="startAgain(ask)"
        />
        <div v-for="({ was, now: words }, n) in renewed" :key="n" class="renewed">
          <p>{{ words }} starts empty, and {{ was }} is retired with its answers.</p>
          <button v-if="n === renewed.length - 1 && draft.canUndo.value" type="button" class="link" @click="takeBack">Take that back</button>
        </div>
        <p v-if="isAway">This {{ work.doc.kind === "form" ? "form" : "screen" }} is off the phones. It stays off them.</p>
        <ChangeList :work="work" :is-first="!live" />

        <label class="labeled">
          <b>What did you change?</b>
          <span class="field"><input v-model="note" type="text" maxlength="500" autocomplete="off" aria-describedby="publish-note"></span>
        </label>
        <small id="publish-note">
          {{ filled ? "Scouts read it on their first screen for a day." : "Admins read it under History." }}
          {{ isRead ? "They still read what stands there from version " + filled!.number + "." : "" }}
        </small>
        <p v-if="playing" class="playing">
          <b>{{ matchName(playing.key) }} is being played now.</b> Phones without signal keep version {{ filled!.number }} until they reconnect.
        </p>
        <p>
          Phones with signal get version {{ number }} within five minutes, all others when they reconnect.
          {{ filled ? "A form that is open is finished as it was started, and every answer counts." : "" }}
        </p>
      </template>

      <Outcome :outcome="outcome" />
      <div class="keys steps">
        <button v-if="!work && !busy" type="button" class="main" @click="step(look)">Try again</button>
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
.playing { padding: 8px 11px; border: 2px solid var(--ink); border-radius: calc(var(--radius) * .6); }
.main { flex: 2 1 200px; width: auto; }
.steps .key { flex: 1 1 120px; min-height: 54px; }
</style>
