<script setup lang="ts">
// The way into the editor: every form, every result screen and the look, with what is live and what is not published yet.
import { ref } from "vue";
import type { ChangeDesign } from "../../shared/api.ts";
import { questionsOf } from "../../shared/form.ts";
import { tilesWithout } from "../../shared/results.ts";
import { list } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import Ask from "../common/Ask.vue";
import Outcome from "../common/Outcome.vue";
import { change, now, status } from "../common/status.ts";
import { focusIfLost, useWork } from "../common/work.ts";
import { bundle, outdated } from "../phone/bundle.ts";
import { Icon } from "../style/icons.ts";
import AddDesign from "./AddDesign.vue";
import { gapsIn, notesOn, placeOf, stateOf, workOn, type Design } from "./words.ts";

const GROUPS: Record<Doc["kind"], string> = { form: "Forms", page: "Result screens", look: "Look" };
const linesOf = (kind: Doc["kind"]) => status.value!.designs.filter(design => design.kind === kind);
/** Whoever goes back from the editor is at this line again, see Setup.vue. */
const remember = ({ slug }: Design) => history.replaceState(history.state, "", "#design-" + slug);

/* ---------- on the phones, or not ---------- */

const { busy, outcome, run } = useWork();
const pressed = ref(""); // the short name of the one that the outcome is about
const addressOf = ({ slug }: Design) => "/api/admin/designs/" + slug;
const titleOn = ({ slug }: Design) => document.getElementById("design-" + slug);
/** The button that was pressed is gone after that, so the keyboard goes to the title. */
async function put(line: Design, isAway: boolean): Promise<void> {
  await change("PUT", addressOf(line), { isAway } satisfies ChangeDesign);
  await focusIfLost(() => titleOn(line));
}
function putBack(line: Design) {
  pressed.value = line.slug;
  void run(() => put(line, false));
}
/** The browser forgets the focus when the line with the button moves, and the first line of a list has no such button. */
function moveUp(line: Design, event: MouseEvent) {
  const button = event.currentTarget as HTMLElement;
  pressed.value = line.slug;
  void run(async () => {
    await change("PUT", addressOf(line), { up: true } satisfies ChangeDesign);
    await focusIfLost(() => (button.isConnected ? button : titleOn(line)));
    return "Moved up.";
  });
}
async function throwAway(line: Design): Promise<void> {
  await change("DELETE", addressOf(line));
  await focusIfLost(() => document.getElementById("designs-" + line.kind));
}

/** Without this form some tiles show only what nobody is asked any more. */
function lossOf({ slug }: Design): string {
  const docs = bundle.value!.designs.filter(design => design.slug !== slug).map(({ live }) => live.doc);
  const asked = new Set(docs.flatMap(doc => (doc.kind === "form" ? questionsOf(doc).map(({ id }) => id) : [])));
  const loss = gapsIn(docs.flatMap(doc => (doc.kind === "page" ? { title: doc.title, gaps: tilesWithout(doc, asked).length } : [])));
  return loss && "After that " + loss;
}
</script>

<template>
  <p v-if="outdated.length" class="card wide">
    This app is too old to show {{ list(outdated) }} the way it is live now. Go to Scout and update the app first.
  </p>
  <div v-for="(title, kind) in GROUPS" :key="kind" class="card stack">
    <h3 :id="kind === 'look' ? 'design-look' : 'designs-' + kind" tabindex="-1">{{ title }}</h3>
    <ul class="rows">
      <li v-for="(line, n) in linesOf(kind)" :key="line.slug" class="stack">
        <div class="head">
          <div>
            <h4 v-if="kind !== 'look'" :id="'design-' + line.slug" tabindex="-1">{{ line.title }}</h4>
            <small>{{ stateOf(line, now) }}</small>
            <small class="under">{{ placeOf(line, status!.designs) }}</small>
            <p v-if="notesOn(line)"><b>{{ notesOn(line) }}</b></p>
          </div>
          <button
            v-if="n" type="button" class="key" :aria-label="'Move ' + line.title + ' up'" :aria-disabled="busy"
            @click="moveUp(line, $event)"
          >
            <Icon name="up" />
          </button>
        </div>
        <div class="keys">
          <a class="key" :href="'/edit/' + line.slug" :aria-label="'Edit ' + line.title" @click="remember(line)">Edit</a>
          <a v-if="kind === 'form' && !line.isAway" class="key" :href="'/print/' + line.slug" :aria-label="'Print sheets, ' + line.title">
            Print sheets
          </a>
          <Ask v-if="!line.versions" label="Throw away" :about="line.title" yes="Throw it away" no="Keep it" :work="() => throwAway(line)">
            Throw {{ line.title }} away? {{ workOn(line, bundle!.me.name, now) }}
            It was never published, so no report gets lost. But nobody can bring it back.
          </Ask>
          <button
            v-else-if="line.isAway" type="button" class="key" :aria-label="'Put on the phones, ' + line.title" :aria-disabled="busy"
            @click="putBack(line)"
          >
            Put on the phones
          </button>
          <Ask
            v-else-if="kind !== 'look'" label="Take off the phones" :about="line.title" yes="Take it off" no="Keep it" :work="() => put(line, true)"
          >
            Take {{ line.title }} off the phones?
            {{ kind === "form" ? "Nobody can begin one any more. Its reports stay, and those that are still on a phone are accepted."
              : "Nobody can open it any more. All reports stay." }}
            {{ kind === "form" ? lossOf(line) : "" }}
          </Ask>
        </div>
        <Outcome :outcome="pressed === line.slug ? outcome : null" />
      </li>
    </ul>
  </div>
  <AddDesign />
</template>

<style scoped>
.head { display: flex; align-items: start; justify-content: space-between; gap: 10px; }
.head > div { min-width: 0; }
.head .key { flex: none; }
</style>
