<script setup lang="ts">
// All versions, with a way back to each of them, and the draft as a file. All of it only changes the draft, so Undo takes it back,
// and nothing is live before somebody publishes.
import { computed, inject, onMounted, shallowRef } from "vue";
import type { DesignFile } from "../../shared/api.ts";
import { readDoc } from "../../shared/doc.ts";
import { editsTo, type Edit } from "../../shared/draft.ts";
import { fileText, readFormFile } from "../../shared/formfile.ts";
import { count } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import Ask from "../common/Ask.vue";
import Confirm from "../common/Confirm.vue";
import Outcome from "../common/Outcome.vue";
import { say } from "../common/said.ts";
import Sheet from "../common/Sheet.vue";
import { load as loadStatus, now } from "../common/status.ts";
import { moment } from "../common/times.ts";
import { saveFile, useWork } from "../common/work.ts";
import { call, Failed } from "../phone/api.ts";
import { bundle } from "../phone/bundle.ts";
import { EDITING } from "./editing.ts";
import PickFile from "./PickFile.vue";
import { workIn } from "./whose.ts";

const emit = defineEmits<{ close: [] }>();
const { draft } = inject(EDITING)!, { file } = draft, doc = computed(() => draft.doc.value!);
const { busy, outcome, run } = useWork();
onMounted(() => { void Promise.allSettled([draft.save(), loadStatus()]); }); // so that it counts what others have changed just now, and knows what day it is

type Line = DesignFile["versions"][number];
const live = computed(() => file.value!.versions.find(({ id }) => id === file.value!.base));

/** What would be lost, in a sentence. Empty when everything is published. */
const going = computed(() => {
  const { changes: { length }, theirs, who } = workIn(file.value!, bundle.value!.me.name);
  if (!file.value!.versions.length) return "What stands here was never published, and it will go" + (who && ", also what " + who + " did") + ".";
  const whose = theirs && ", " + (theirs < length ? theirs + " of them" : length > 1 ? "all of them" : "and it is") + " by " + who;
  return length ? count(length, "change that is", "changes that are") + " not published will go" + (whose || "") + "." : "";
});

/* ---------- going back ---------- */

function bring(edits: Edit[], words: string): void {
  draft.make(edits);
  say(words + " Nothing is live before you publish.");
  emit("close");
}
/** null when the server does not know this version. */
async function docOf(version: string): Promise<Doc | null> {
  const address = "/api/admin/designs/" + draft.slug + "?version=" + encodeURIComponent(version);
  return call<DesignFile>("GET", address).then(({ reply }) => reply.doc, e => {
    if (e instanceof Failed && e.ours && e.status === 404) return null;
    throw e;
  });
}
async function goTo({ id, number }: Line): Promise<void> {
  const words = id === file.value!.base ? "All changes are gone." : "This is version " + number + " again.";
  bring(editsTo(doc.value, (await docOf(id))!), words);
}
/** After a restored backup a phone can bring one that is newer than the live one. */
const wayTo = ({ at, number }: Line) => (live.value && at > live.value.at ? "Go to version " : "Go back to version ") + number;

/* ---------- files ---------- */

const NAMES: Record<Doc["kind"], string> = { form: "form", page: "result screen", look: "look" };
const opened = shallowRef<Doc | null>(null); // from a file that would take the place of everything here

const openFile = (picked: File) => run(async () => {
  const { slug, base, doc: content } = readFormFile(new Uint8Array(await picked.arrayBuffer())), next = readDoc(content);
  if (typeof next === "string") throw new Error(next + ".");
  if (next.kind !== doc.value.kind) throw new Error("This is the file of a " + NAMES[next.kind] + ", and here is a " + NAMES[doc.value.kind] + ".");
  if (slug && slug !== draft.slug) throw new Error("This is the file of another " + NAMES[next.kind] + ", called " + slug + ".");
  const from = base && (await docOf(base)), edits = editsTo(from || doc.value, next);
  if (!edits.length) return "Nothing in this file is different from " + (from ? "the version it was made from." : "what is here.");
  // With the version it was made from, only what was changed in the file comes in. All other changes stay.
  if (from || !going.value) bring(edits, "The file is in the editor.");
  else opened.value = next;
});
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
          <small class="under">{{ version.by }}, {{ moment(version.at, now) }}</small>
        </p>
        <template v-if="version === live">
          <Ask v-if="going" label="Throw away all changes" yes="Throw them away" no="Keep them" :work="() => goTo(version)">{{ going }}</Ask>
        </template>
        <Ask v-else-if="going" :label="wayTo(version)" :yes="wayTo(version)" no="Keep them" :work="() => goTo(version)">{{ going }}</Ask>
        <button v-else type="button" class="key" :aria-disabled="busy" @click="run(() => goTo(version))">{{ wayTo(version) }}</button>
      </li>
    </ul>

    <Confirm v-if="opened" yes="Open the file" no="Keep them" :work="async () => bring(editsTo(doc, opened!), 'The file is in the editor.')" @close="opened = null">
      {{ going }}
    </Confirm>
    <div v-else class="keys files">
      <small>To keep it somewhere else, or to bring it to another server:</small>
      <button type="button" class="key" @click="saveAs">Save as a file</button>
      <PickFile accept=".json,application/json" @pick="openFile">Open a file</PickFile>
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
