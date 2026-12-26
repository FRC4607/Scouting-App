<script setup lang="ts">
// Nothing is picked: the title of the form or the screen, its pages, what keeps it from going live, and what was taken off.
import { computed, inject, onMounted, ref } from "vue";
import type { Made } from "../../shared/api.ts";
import { itemsOf } from "../../shared/form.ts";
import { count } from "../../shared/text.ts";
import type { FormDoc, FormPage, Item, PageDoc } from "../../shared/types.ts";
import type { Setting } from "../../widgets/widget.ts";
import Either from "../common/Either.vue";
import { focusOn } from "../common/work.ts";
import { bundle } from "../phone/bundle.ts";
import { EDITING } from "./editing.ts";
import Field from "./Field.vue";
import NameList from "./NameList.vue";
import Note from "./Note.vue";
import PanelHead from "./PanelHead.vue";
import { ABOUT, add, bringBack, heirOf, missingFrom, moveBy, newPage, pageName, removePage, whyNotBig } from "./parts.ts";

const { draft, picked, item, page, openPage, preview, said, open, lead, make } = inject(EDITING)!, { doc, file } = draft;

const whole = computed(() => doc.value as FormDoc | PageDoc); // the look has a panel of its own
const form = computed(() => (whole.value.kind === "form" ? whole.value : null));
const about = computed(() => ABOUT[whole.value.kind]);
const words = computed(() => about.value.answers as Record<string, string>);
const items = computed(() => (whole.value.kind === "form" ? itemsOf(whole.value) : whole.value.items));

const TITLE: Setting = { id: "title", label: "Title", is: "text", start: "", effect: "look" };
const BIG: Setting = {
  id: "big", label: "Big buttons", is: "yesno", start: false, effect: "look",
  help: "Every question is one large button, for pages used while the robot is moving. Counters and yes or no only, eight at most.",
};
const set = (part: string, key: string, to: unknown, isTyped?: boolean) => draft.make([{ do: "set", part, key, to }], isTyped);

/** Somebody else has taken off what was open here a moment ago. On a phone the panel would close without a word. */
const isTheirs = ({ edit, by }: Made) => edit.do === "remove" && edit.part === picked.value && by !== bundle.value?.me.name;
const taker = item.value ? undefined : file.value!.edits.findLast(isTheirs)?.by;
onMounted(() => {
  if (!taker) return;
  open({ shows: "whole" });
  said.value = taker + " has taken off what was open here.";
});

/* ---------- pages ---------- */

const list = ref<InstanceType<typeof NameList>>(), asks = ref<HTMLElement>();
/** Whoever types its name wants to see it. Somebody who only walks past the box with the Tab key does not. */
function rename(id: string, title: string) {
  openPage.value = id;
  set(id, "title", title, true);
}
const addPage = (title: string) => make(add(newPage(title), { home: "", after: form.value!.pages.at(-1)?.id ?? null }), "");

const leaving = ref<string | null>(null); // the page that somebody wants to remove, while it is asked what happens to its questions
const left = computed(() => form.value?.pages.find(({ id }) => id === leaving.value));
const heir = computed(() => (left.value ? heirOf(form.value!, left.value.id) : null));

function remove(id: string) {
  leaving.value = id;
  if (left.value!.items.length) void focusOn(() => asks.value);
  else takeOff(null);
}
/** to: the page that takes its questions. */
function takeOff(to: FormPage | null) {
  draft.make(removePage(form.value!, left.value!.id, to));
  if (to) openPage.value = to.id;
  close();
}
function close() {
  leaving.value = null;
  void focusOn(() => list.value?.heading);
}

/* ---------- what was here before ---------- */

/** What was asked last comes first. */
const gone = computed(() => {
  const until = ({ id }: Item) => file.value!.asked.find(q => q.id === id)?.until ?? Number.MAX_VALUE; // the live version still asks it
  return form.value ? missingFrom(form.value, file.value!.known).toSorted((a, b) => until(b) - until(a)) : [];
});
const comeBack = (item: Item) => make(bringBack(form.value!, item, page.value!.id), item.label + " is back");
</script>

<template>
  <PanelHead :title="whole.title || (form ? 'New form' : 'New screen')" />
  <div class="screen-body stack">
    <Note v-if="taker" icon="alert" now>{{ taker }} has taken off what was open here.</Note>
    <p v-if="items.length">Pick a {{ form ? "question" : "tile" }} to change it.</p>
    <Field :setting="TITLE" :value="whole.title" is-needed placeholder="Not named yet" @change="set('', 'title', $event ?? '', true)" />
    <p v-if="file!.versions.length">{{ about.asks }} <b>{{ words[whole.about]?.toLowerCase() }}</b>. That never changes.</p>
    <Either
      v-else :label="about.asks" :answers="Object.entries(words)" :model-value="whole.about" @update:model-value="set('', 'about', $event)"
    />

    <template v-if="form">
      <NameList
        ref="list" title="Pages" one="Page" add="Add a page" :least="1" :names="form.pages.map(({ id, title }) => ({ id, label: title }))"
        @rename="rename" @up="draft.make(moveBy(form, $event, -1))" @remove="remove" @add="addPage"
        @enter="openPage = $event"
      />
      <div v-if="left" ref="asks" class="card stack" role="group" :aria-label="'Remove ' + pageName(form, left)" tabindex="-1">
        <p>{{ pageName(form, left) }} has {{ count(left.items.length, "question") }}.</p>
        <button v-if="heir" type="button" class="key" @click="takeOff(heir)">
          Move its {{ left.items.length > 1 ? left.items.length + " questions" : "question" }} to {{ pageName(form, heir) }}
        </button>
        <button type="button" class="key" @click="takeOff(null)">Take {{ left.items.length > 1 ? "them" : "it" }} off as well</button>
        <button type="button" class="key" @click="close">Keep the page</button>
      </div>
      <div v-if="page">
        <h3>This page: {{ pageName(form, page) }}</h3>
        <Field v-if="page.big || !whyNotBig(page)" :setting="BIG" :value="page.big" @change="set(page.id, 'big', $event)" />
        <small v-else>{{ whyNotBig(page) }}</small>
      </div>
    </template>

    <div v-if="preview.stops.length">
      <h3>Before this can go live</h3>
      <ul class="rows">
        <li v-for="({ part, says }, n) in preview.stops" :key="n">
          <button type="button" class="link" @click="focusOn(lead(part))">{{ says }}</button>
        </li>
      </ul>
    </div>
    <div v-if="gone.length">
      <h3>Taken off</h3>
      <ul class="rows">
        <li v-for="item in gone" :key="item.id" class="gone">
          <span>{{ item.label }}<small class="under">{{ count(file!.saved[item.id] ?? 0, "answer") }}</small></span>
          <button type="button" class="link" :aria-label="'Bring back ' + item.label" @click="comeBack(item)">Bring back</button>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
h3 { font: 650 1em/1.35 var(--words); overflow-wrap: anywhere; }
.stack { gap: 14px; }
.rows > li { padding: 0; } /* the buttons in it are high enough */
.gone { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 10px; }
</style>
