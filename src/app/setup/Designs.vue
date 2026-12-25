<script setup lang="ts">
// The way into the editor: every form, every result screen and the look, with what is live and what is not published yet.
import { ref, watch } from "vue";
import type { PutAway, Status } from "../../shared/api.ts";
import { count, list } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import Ask from "../common/Ask.vue";
import Outcome from "../common/Outcome.vue";
import { change, load, now, status } from "../common/status.ts";
import { moment } from "../common/times.ts";
import { focusOn, useWork } from "../common/work.ts";
import { sendLeftovers } from "../editor/drawer.ts";
import { outdated } from "../phone/bundle.ts";
import AddDesign from "./AddDesign.vue";

type Line = Status["designs"][number];
const GROUPS: Record<Doc["kind"], string> = { form: "Forms", page: "Result screens", look: "Look" };
const linesOf = (kind: Doc["kind"]) => status.value!.designs.filter(design => design.kind === kind);

// What was changed without signal, by an editor that is closed now, goes to the server as soon as that answers.
watch(status, async () => { if (await sendLeftovers().catch(() => false)) void load(); }, { immediate: true });

const stateOf = ({ live, versions }: Line) =>
  (live ? "Version " + live.number + " by " + live.by + ", " + moment(live.at, now.value)
    : versions ? "A phone has brought it back after a backup was put back" : "Never published, so no phone has it");
/** What somebody should know about it, in sentences. */
const notesOn = ({ live, changes, isAway, hasNewer, kind }: Line) => [
  live && changes && count(changes, "change is", "changes are") + " not published.",
  live && isAway && "Not on the phones. " + (kind === "form" ? "Its reports stay." : ""),
  hasNewer && "A phone has brought back a newer version. It stands in the editor, under History.",
].filter(Boolean).join(" ");

/* ---------- on the phones, or not ---------- */

const { busy, outcome, run } = useWork();
const pressed = ref(""); // the short name of the one that the outcome is about
const addressOf = ({ slug }: Line) => "/api/admin/designs/" + slug;
/** The button that was pressed is gone after that, so the keyboard goes to the title. */
async function put(line: Line, isAway: boolean): Promise<void> {
  await change("PUT", addressOf(line), { isAway } satisfies PutAway);
  await focusOn(() => document.getElementById("design-" + line.slug));
}
function putBack(line: Line) {
  pressed.value = line.slug;
  void run(() => put(line, false));
}
async function throwAway(line: Line): Promise<void> {
  await change("DELETE", addressOf(line));
  await focusOn(() => document.getElementById("designs-" + line.kind));
}
</script>

<template>
  <p v-if="outdated.length" class="card wide">
    This app is too old to show {{ list(outdated) }} the way it is live now. Go to Scout and update the app first.
  </p>
  <div v-for="(title, kind) in GROUPS" :key="kind" class="card stack">
    <h3 :id="'designs-' + kind" tabindex="-1">{{ title }}</h3>
    <ul class="rows">
      <li v-for="line in linesOf(kind)" :key="line.slug" class="stack">
        <div>
          <h4 v-if="kind !== 'look'" :id="'design-' + line.slug" tabindex="-1">{{ line.title }}</h4>
          <small>{{ stateOf(line) }}</small>
          <p v-if="notesOn(line)"><b>{{ notesOn(line) }}</b></p>
        </div>
        <div class="keys">
          <a class="key" :href="'/edit/' + line.slug" :aria-label="'Edit ' + line.title">Edit</a>
          <a v-if="kind === 'form' && !line.isAway" class="key" :href="'/print/' + line.slug" :aria-label="'Print sheets, ' + line.title">Print sheets</a>
          <Ask v-if="!line.versions" label="Throw away" :about="line.title" yes="Throw it away" no="Keep it" :work="() => throwAway(line)">
            Throw {{ line.title }} away? It was never published, so no report gets lost. But nobody can bring it back.
          </Ask>
          <button
            v-else-if="line.isAway" type="button" class="key" :aria-label="'Put on the phones, ' + line.title" :aria-disabled="busy" @click="putBack(line)"
          >
            Put on the phones
          </button>
          <Ask
            v-else-if="kind !== 'look'" label="Take off the phones" :about="line.title" yes="Take it off" no="Keep it" :work="() => put(line, true)"
          >
            Take {{ line.title }} off the phones?
            {{ kind === "form" ? "Nobody can begin one any more. Its reports stay, and those that are still on a phone are accepted."
              : "Nobody can open it any more. All reports stay." }}
          </Ask>
        </div>
        <Outcome v-if="pressed === line.slug" :outcome="outcome" />
      </li>
    </ul>
  </div>
  <AddDesign />
</template>
