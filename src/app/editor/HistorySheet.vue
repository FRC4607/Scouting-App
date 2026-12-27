<script setup lang="ts">
// All versions, with a way back to each of them, and the draft as a file. All of it only changes the draft, so Undo takes it back,
// and nothing is live before somebody publishes.
import { computed, inject, onMounted, onUnmounted, ref, shallowRef, useTemplateRef } from "vue";
import type { DesignFile } from "../../shared/api.ts";
import { NAMES } from "../../shared/check.ts";
import { readDoc } from "../../shared/doc.ts";
import { editsTo, partIn, replay, type Edit } from "../../shared/draft.ts";
import { itemsOf, nameOf } from "../../shared/form.ts";
import { fileText, readFormFile } from "../../shared/formfile.ts";
import { canonical, count, list } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import Ask from "../common/Ask.vue";
import Confirm from "../common/Confirm.vue";
import Outcome from "../common/Outcome.vue";
import { afterRest } from "../common/rest.ts";
import { say } from "../common/said.ts";
import Sheet from "../common/Sheet.vue";
import { load as loadStatus, now } from "../common/status.ts";
import { moment } from "../common/times.ts";
import { focusOn, saveFile, useWork } from "../common/work.ts";
import { call } from "../phone/api.ts";
import { bundle } from "../phone/bundle.ts";
import { isFromApp } from "../setup/words.ts";
import { isGone } from "./drawer.ts";
import { broughtBack, EDITING } from "./editing.ts";
import PickFile from "./PickFile.vue";
import { withWaiting, workIn } from "./whose.ts";

const emit = defineEmits<{ close: [] }>();
const { draft, questions } = inject(EDITING)!, { file, waiting } = draft, doc = computed(() => draft.doc.value!), me = bundle.value!.me.name;
const { busy, outcome, run } = useWork();
// So that it shows what others have changed and published just now, and knows what day it is.
onMounted(() => { void Promise.allSettled([draft.load(), loadStatus()]); });
/** What was asked for last: the id of a version, or "file". A late answer to anything else counts no more, and none does once the sheet is closed. */
const wish = ref("");
onUnmounted(() => { wish.value = ""; });

type Line = DesignFile["versions"][number];
const live = computed(() => file.value!.versions.find(({ id }) => id === file.value!.base));

const work = computed(() => workIn(withWaiting(file.value!, waiting.value, me), me));
/** What would be lost, in a sentence. Empty when everything is published. */
const going = computed(() => {
  const { changes: { length }, theirs, who } = work.value;
  if (!file.value!.versions.length) return "What stands here was never published, and it will go" + (who && ", also what " + who + " did") + ".";
  const whose = theirs && ", " + (theirs < length ? theirs + " of them" : length > 1 ? "all of them" : "and it is") + " by " + who;
  return length ? count(length, "change that is", "changes that are") + " not published will go" + (whose || "") + "." : "";
});
const them = computed(() => (work.value.changes.length > 1 ? "them" : "it"));

/* ---------- going back ---------- */

const DRAFT = " Nothing is live before you publish.";
function bring(edits: Edit[], words: string): void {
  draft.make(edits);
  emit("close");
  afterRest(() => say(words));
}
/** null when the server does not know this version. The live one is on this device already, so that needs no signal. */
async function docOf(version: string): Promise<Doc | null> {
  if (version === file.value!.base) return file.value!.doc;
  const address = "/api/admin/designs/" + draft.slug + "?version=" + encodeURIComponent(version);
  return call<DesignFile>("GET", address).then(({ reply }) => reply.doc, e => {
    if (isGone(e)) return null;
    throw e;
  });
}
async function goTo({ id: version, number }: Line): Promise<void> {
  const from = doc.value;
  wish.value = version;
  const to = (await docOf(version))!;
  if (wish.value !== version) return;
  const { id, base } = file.value!, isLive = version === base;
  if (isLive) broughtBack.delete(id);
  else broughtBack.set(id, { number, doc: to, live: base });
  // What has changed since the tap stays, because nobody has read that it would go.
  const edits = editsTo(from, to), isMore = canonical(replay(doc.value, edits)) !== canonical(replay(from, edits));
  const back = "This is version " + number + " again" + (isMore ? ", with what was changed just now." : ".") + DRAFT;
  bring(edits, isLive ? "All changes are gone." : back);
}
/** After a restored backup a phone can bring one that is newer than the live one. The time alone proves nothing, because a clock can be wrong. */
const wayTo = ({ at, number }: Line) =>
  (live.value && at > live.value.at && number >= live.value.number ? "Go to version " : "Go back to version ") + number;

/* ---------- files ---------- */

const opened = shallowRef<Doc | null>(null); // from a file that would take the place of everything here
const files = useTemplateRef<HTMLElement>("files");
function keep(): void {
  opened.value = null;
  void focusOn(() => files.value?.querySelector("input"));
}

const openFile = (picked: File) => run(async () => {
  wish.value = "file";
  const { slug, base, doc: content } = readFormFile(new Uint8Array(await picked.arrayBuffer())), next = readDoc(content);
  if (typeof next === "string") throw new Error(next + ".");
  if (next.kind !== doc.value.kind) throw new Error("This is the file of a " + NAMES[next.kind] + ", and here is a " + NAMES[doc.value.kind] + ".");
  if (slug && slug !== draft.slug) throw new Error("This is the file of another " + NAMES[next.kind] + ", called " + slug + ".");
  const strange = (next.kind === "form" ? itemsOf(next) : next.kind === "page" ? next.items : []).find(({ type }) => !widgets.has(type));
  if (strange) throw new Error(nameOf(strange, []) + " has the type " + strange.type + ", which this app does not know.");
  const from = base && (await docOf(base));
  if (wish.value !== "file") return;
  const edits = editsTo(from || doc.value, next);
  if (!edits.length) return "Nothing in this file is different from " + (from ? "the version it was made from." : "what is here.");
  // With the version it was made from, only what was changed in the file comes in. All other changes stay.
  if (from || !going.value) take(edits, next);
  else opened.value = next;
});
/** What the file adds and the draft has already is as in the file afterwards. What finds no place in the draft is named. */
function take(edits: Edit[], from: Doc): void {
  const all = edits.flatMap((edit): Edit[] =>
    (edit.do === "add" && partIn(doc.value, edit.value.id) ? [{ do: "remove", part: edit.value.id }, edit] : [edit]));
  const then = replay(doc.value, all), ids = all.map(edit => (edit.do === "add" ? edit.value.id : edit.do === "remove" ? "" : edit.part));
  const nameIn = (id: string): string => {
    const { home, part } = partIn(from, id)!;
    if (home && !partIn(then, home)) return nameIn(home); // all of the question is gone, and not only the option
    return "title" in part ? part.title : "type" in part ? nameOf(part, questions.value) : part.label;
  };
  const lost = list([...new Set(ids.filter(id => id && !partIn(then, id)).map(nameIn))]);
  if (lost && canonical(then) === canonical(doc.value))
    throw new Error("Nothing came in. The file is only about " + lost + ", and that is not here any more.");
  bring(all, "The file is in the editor" + (lost && ", except what it says about " + lost + ". That is not here any more") + "." + DRAFT);
}
function saveAs(): void {
  const name = draft.slug + (going.value || !live.value ? "-draft" : "-version-" + live.value.number) + ".json";
  const text = fileText({ slug: draft.slug, base: file.value!.base, doc: doc.value });
  saveFile(new Blob([text], { type: "application/json" }), name);
  outcome.value = { good: true, text: "Saved as " + name + "." };
}
</script>

<template>
  <Sheet title="History" @close="emit('close')">
    <p v-if="!file!.versions.length">There is no version yet. The first one comes when you publish.</p>
    <ul class="rows">
      <li v-for="version in file!.versions" :key="version.id" class="keys">
        <p>
          <b>Version {{ version.number }}{{ version === live ? ", live" : "" }}</b> {{ version.note }}
          <small class="under">{{ isFromApp(version) ? "As it came with the app" : version.by }}, {{ moment(version.at, now) }}</small>
        </p>
        <template v-if="version === live">
          <Ask
            v-if="going" label="Throw away all changes" :yes="'Throw ' + them + ' away'" :no="'Keep ' + them" :work="() => goTo(version)"
          >
            {{ going }}
          </Ask>
        </template>
        <Ask v-else-if="going" :label="wayTo(version)" :yes="wayTo(version)" :no="'Keep ' + them" :work="() => goTo(version)">
          {{ going }}
        </Ask>
        <button v-else type="button" class="key" :aria-disabled="busy" @click="run(() => goTo(version))">
          {{ busy && wish === version.id ? "One moment" : wayTo(version) }}
        </button>
      </li>
    </ul>

    <Confirm v-if="opened" yes="Open the file" :no="'Keep ' + them" :work="async () => take(editsTo(doc, opened!), opened!)" @close="keep">
      {{ going || "What stands here is published by now, so nothing gets lost." }}
    </Confirm>
    <div v-else ref="files" class="keys files">
      <small>To keep it somewhere else, or to bring it to another server:</small>
      <button type="button" class="key" @click="saveAs">Save as a file</button>
      <PickFile accept=".json,application/json" :aria-disabled="busy" @pick="openFile">
        {{ busy && wish === "file" ? "One moment" : "Open a file" }}
      </PickFile>
    </div>
    <Outcome :outcome="outcome" />
    <button type="button" class="key" @click="emit('close')">Keep editing</button>
  </Sheet>
</template>

<style scoped>
li p { flex: 1 1 240px; min-width: 0; }
.files { padding-top: 12px; border-top: 1px solid var(--line); }
.files small { flex: 1 0 100%; }
</style>
