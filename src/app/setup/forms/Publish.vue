<script setup lang="ts">
// Publishes a form from a file. Everything that stops it, asks something or changes stands here before anybody can publish.
import { computed, ref, useId } from "vue";
import { itemsOf } from "../../../shared/form.ts";
import type { FormFile } from "../../../shared/formfile.ts";
import { matchName } from "../../../shared/schedule.ts";
import { count } from "../../../shared/text.ts";
import { playedNow } from "../rightNow.ts";
import Said from "../Said.vue";
import { now, status } from "../status.ts";
import { focusOn } from "../work.ts";
import NewWords from "./NewWords.vue";
import { usePublishing } from "./publishing.ts";

const { slug, title, isNew = false } = defineProps<{ slug: string; title: string; isNew?: boolean }>();
const isOpen = defineModel<boolean>("open", { default: false });

const publishing = usePublishing(() => slug);
const { busy, outcome, file, live, preview, looking, trouble, note, questions, answers, open, answer, isOld } = publishing;
const fileName = ref(""), id = useId();
const input = ref<HTMLInputElement>(), panel = ref<HTMLElement>(), heading = ref<HTMLElement>();

/* ---------- the steps ---------- */

/** A new form may begin as a copy of another one. All others must get their own file. */
function check(read: FormFile): FormFile {
  if (isNew) return { ...read, base: null };
  if (!read.slug || read.slug === slug) return read;
  throw new Error("This is the file of another form, called " + read.slug + ". Pick the one for " + title + ".");
}
async function take() {
  const picked = input.value!.files?.[0];
  if (!picked) return;
  fileName.value = picked.name;
  await publishing.pick(picked, check);
  if (input.value) input.value.value = ""; // so that the same file can be picked again after it was corrected
  turnTo(!!file.value);
}
/** An earlier version of the same form, instead of a file. */
function bring(version: FormFile, name: string) {
  fileName.value = name;
  publishing.take(version);
  note.value = "Back to " + name;
  turnTo(true);
}
defineExpose({ bring });

/** The button that was pressed is gone after every step. */
function turnTo(now: boolean) {
  isOpen.value = now;
  void focusOn(() => (now ? heading : input).value);
}
function lookAgain() {
  void publishing.look();
  turnTo(true);
}
function goOn() {
  publishing.goOn();
  turnTo(true);
}
function close() {
  publishing.forget();
  turnTo(false);
}
async function send() {
  if (open.value) return showOpen();
  if (!looking.value && (await publishing.publish())) turnTo(false);
}
/** Leads to the first question without an answer. */
const showOpen = () => panel.value!.querySelector<HTMLElement>(".new-words:not(:has([aria-pressed=true])) button")?.focus();

/* ---------- words ---------- */

const doc = computed(() => file.value!.doc);
const items = computed(() => (doc.value.kind === "form" ? itemsOf(doc.value) : []));
/** The question an option belongs to, as it is called in the file. */
const labelOf = (key: string) => items.value.find(item => item.id === key.split("/")[0])?.label ?? "";
const isSame = (key: string) => (answers.has(key) ? answers.get(key) === null : null);

const headline = computed(() => {
  const { stops, number } = preview.value ?? {};
  return stops?.length === 0 ? "Version " + number + " of " + title : "Publish " + title;
});
const before = computed(() => (live.value ? "version " + live.value.number : "what is there"));
/** A new version in the middle of a match is worth a warning. */
const playing = computed(() => playedNow(status.value?.event?.matches ?? [], now.value));
/** A new version of a form is news for a day, see Scout.vue. */
const readBy = computed(() =>
  (live.value && doc.value.kind === "form" ? "Scouts read it on their first screen for a day." : "Admins see it beside the version."));
const sentence = (text: string) => (/[.?]$/.test(text) ? text : text + ".");
const action = computed(() => {
  if (open.value) return "Answer the " + (open.value > 1 ? count(open.value, "question") : "question") + " first";
  return busy.value ? "One moment" : "Publish version " + preview.value?.number;
});
const said = computed(() => {
  if (preview.value?.stops.length) return null; // they stand above
  return outcome.value ?? (trouble.value ? { good: false, text: trouble.value } : null);
});
</script>

<template>
  <div class="stack">
    <div v-if="!file" class="keys">
      <slot />
      <label class="key pick" :aria-disabled="!slug">
        Publish from a file
        <input
          ref="input" class="hidden-text" type="file" accept=".json,application/json" :disabled="!slug"
          :aria-label="'Publish from a file, ' + title" @change="take"
        >
      </label>
    </div>

    <div v-else ref="panel" class="stack" role="group" :aria-labelledby="id">
      <div>
        <h4 :id="id" ref="heading" tabindex="-1">{{ headline }}</h4>
        <small>From {{ fileName }}</small>
      </div>

      <template v-if="preview?.stops.length">
        <p>This file cannot go live:</p>
        <ul class="rows"><li v-for="stop in preview.stops" :key="stop">{{ sentence(stop) }}</li></ul>
        <template v-if="isOld">
          <p>
            It was made from another version than the one that is live. You can go on all the same.
            Then it takes the place of {{ before }}, and you see first what that changes.
          </p>
          <button type="button" class="key" @click="goOn">Go on with this file</button>
        </template>
      </template>
      <p v-else-if="preview && !preview.changes.length">This is the same as {{ before }}, so there is nothing to publish.</p>
      <template v-else-if="preview">
        <NewWords
          v-for="ask in questions" :key="ask.key" :ask="ask" :inside="labelOf(ask.key)" :is-same="isSame(ask.key)"
          @answer="same => answer(ask, same)"
        />
        <h4>{{ live ? "What changes" : "What is new" }}</h4>
        <ul class="rows changes" :class="{ old: looking }">
          <li v-for="({ what, about, data }, n) in preview.changes" :key="n">
            <b>{{ what }}</b> <span>{{ about }}</span> <small>{{ data }}</small>
          </li>
        </ul>
        <div>
          <label :for="id + '-note'"><b>What did you change?</b></label>
          <small :id="id + '-help'" class="under">{{ readBy }}</small>
        </div>
        <span class="field">
          <input :id="id + '-note'" v-model="note" type="text" maxlength="500" autocomplete="off" :aria-describedby="id + '-help'">
        </span>
        <p v-if="playing && live" class="playing">
          <b>{{ matchName(playing.key) }} is being played now.</b> Phones without signal keep version {{ live.number }} until they reconnect.
        </p>
        <p v-else>Phones with signal get version {{ preview.number }} within five minutes, all others when they reconnect.</p>
        <p v-if="live">A form that is open is finished as it was started, and every answer counts.</p>
      </template>

      <p v-if="looking" role="status">Looking at what this file changes</p>
      <div class="keys steps">
        <button v-if="trouble" type="button" class="main" @click="lookAgain">Try again</button>
        <button v-else-if="preview?.changes.length" type="button" class="main" :aria-disabled="busy || looking" @click="send">
          {{ action }}
        </button>
        <button type="button" class="key" @click="close">Cancel</button>
      </div>
    </div>
    <Said :outcome="said" />
  </div>
</template>

<style scoped>
.pick { position: relative; }
.pick:has(:focus-visible) { outline: 3px solid var(--ink); outline-offset: 2px; }

.changes li { display: grid; grid-template-columns: minmax(0, 9em) minmax(0, 1fr); gap: 0 12px; }
.changes small { grid-column: 2; }
.old { opacity: .5; }
@media (max-width: 480px) {
  .changes li { grid-template-columns: minmax(0, 1fr); }
  .changes small { grid-column: 1; }
}
.playing { padding: 8px 11px; border: 2px solid var(--ink); border-radius: calc(var(--radius) * .6); }

.main { flex: 2 1 200px; width: auto; }
.steps .key { flex: 1 1 100px; min-height: 54px; }
</style>
