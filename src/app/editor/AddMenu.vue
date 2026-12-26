<script setup lang="ts">
// The widgets that can stand at the wanted place, to add one or to take the place of the picked question.
import { computed, inject, useId } from "vue";
import { partIn } from "../../shared/draft.ts";
import { nameOf } from "../../shared/form.ts";
import { count } from "../../shared/text.ts";
import type { FormDoc, FormPage, PageDoc } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import type { Widget } from "../../widgets/widget.ts";
import { focusOn } from "../common/work.ts";
import { Icon, type IconName } from "../style/icons.ts";
import { EDITING } from "./editing.ts";
import PanelHead from "./PanelHead.vue";
import { add, canTake, changeType, newItem, pageName, pageOf, placeFor } from "./parts.ts";

const { draft, panel, item, questions, openPage, open, make } = inject(EDITING)!, { doc, file } = draft;

const place = computed(() => (panel.value?.shows === "add" ? panel.value.place : null)); // null: another type for the picked question
const page = computed(() => {
  const home = place.value?.home ?? partIn(doc.value!, item.value!.id)!.home;
  return doc.value!.kind === "form" ? pageOf(doc.value as FormDoc, home) : undefined;
});

const GROUPS = ["Questions", "Results", "Text"];
const groupOf = ({ kind, on }: Widget) => (kind ? "Questions" : on.includes("form") ? "Text" : "Results");
const offered = computed(() => {
  const old = place.value ? null : widgets.get(item.value!.type)!, where = page.value ? "form" : (doc.value as PageDoc).about;
  const beside = page.value && { ...page.value, items: page.value.items.slice(old ? 1 : 0) }; // another type takes the place of one of them
  return [...widgets.values()].filter(widget => widget !== old && widget.on.includes(where)
    && (!old || groupOf(widget) === groupOf(old)) && (!beside || canTake(beside, [widget.type])));
});

/** Where there is room for all that cannot stand among big buttons. */
const other = computed(() => (place.value && page.value?.big ? (doc.value as FormDoc).pages.find(one => !one.big) : undefined));
function turnTo({ id }: FormPage) {
  openPage.value = id;
  open({ shows: "add", place: placeFor(doc.value!, null, id) });
  void focusOn(() => document.querySelector<HTMLElement>(".panel li button"));
}

const about = useId();
/** What another type does to the answers of a question that was published. */
const note = computed(() => {
  const old = !place.value && page.value && file.value!.asked.find(({ id }) => id === item.value!.id);
  if (!old) return "";
  const saved = file.value!.saved[old.id] ?? 0;
  return (saved ? old.label + " has " + count(saved, "saved answer") : "Phones may still hold answers to " + old.label)
    + ", and they cannot turn into another type. The new question takes its place and starts empty. The old one is retired "
    + "with its answers.";
});

function take({ type, name }: Widget) {
  if (place.value) make(add(newItem(type, doc.value!, questions.value, page.value?.big), place.value), name + " added");
  else make(changeType(doc.value!, item.value!.id, type, questions.value), nameOf(item.value!, questions.value) + " turned into " + name);
}
</script>

<template>
  <PanelHead :title="!place ? 'Change the type' : doc!.kind === 'form' ? 'Add a question' : 'Add a tile'" />
  <div class="screen-body stack" role="group" :aria-label="place ? 'What can be added' : 'Other types'" :aria-describedby="about">
    <p v-if="note" :id="about">{{ note }}</p>
    <p v-if="page?.big && offered.length">This page has big buttons, so it takes counters and yes or no.</p>
    <p v-else-if="page?.big">Eight big buttons are the most that fit on a phone.</p>
    <template v-for="group in GROUPS" :key="group">
      <div v-if="offered.some(widget => groupOf(widget) === group)">
        <h3>{{ group }}</h3>
        <ul>
          <li v-for="widget in offered.filter(one => groupOf(one) === group)" :key="widget.type">
            <button type="button" @click="take(widget)">
              <b><Icon :name="widget.icon as IconName" />{{ widget.name }}</b><small>{{ widget.hint }}</small>
            </button>
          </li>
        </ul>
      </div>
    </template>
    <template v-if="other">
      <p>Everything else goes on another page, such as {{ pageName(doc as FormDoc, other) }}.</p>
      <button type="button" class="key" @click="turnTo(other)">Go to {{ pageName(doc as FormDoc, other) }}</button>
    </template>
  </div>
</template>

<style scoped>
h3 { padding-bottom: 5px; font: 650 1em/1.35 var(--words); }
ul {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5em), 1fr)); gap: 6px; margin: 0; padding: 0; list-style: none;
}
li button {
  display: grid; align-content: start; gap: 2px; width: 100%; height: 100%; min-height: 62px; padding: 8px 10px;
  border: var(--edge) solid var(--line); border-radius: calc(var(--radius) * .75); background: var(--ground);
  line-height: 1.25; text-align: start; overflow-wrap: anywhere; cursor: pointer;
}
b { display: flex; align-items: center; gap: 6px; font-weight: 650; }
.icon { flex: none; }
</style>
