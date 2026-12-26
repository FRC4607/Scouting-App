<script setup lang="ts">
// Everything that can be changed about the picked question or tile. It is made from the settings its widget names.
import { computed, inject, ref, useId } from "vue";
import { kinds } from "../../shared/answers.ts";
import type { Reworded } from "../../shared/changes.ts";
import { partIn } from "../../shared/draft.ts";
import { itemsOf, kindOf, nameColumns, nameOf, startAnswers } from "../../shared/form.ts";
import { count, list, sentence } from "../../shared/text.ts";
import type { FormDoc, Item, Option, Width } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import type { Setting } from "../../widgets/widget.ts";
import Either from "../common/Either.vue";
import { status } from "../common/status.ts";
import { focusOn } from "../common/work.ts";
import { spansOf } from "../form/grid.ts";
import { Icon } from "../style/icons.ts";
import { EDITING } from "./editing.ts";
import Field from "./Field.vue";
import NameList from "./NameList.vue";
import Note from "./Note.vue";
import PanelHead from "./PanelHead.vue";
import {
  add, canTake, moveBy, optionFrom, optionsGone, pageName, placeholderOf, placeIn, showQuestion, startAnew, toPage,
} from "./parts.ts";
import { takeOff } from "./takeOff.ts";

const editing = inject(EDITING)!, { draft, picked, questions, preview, open, make } = editing, { doc, file } = draft;

/** Every item has a panel of its own. What a box still says when another item is picked already is about this one. */
const id = picked.value!;
/** As it is now. When somebody else takes it off this moment, it is what it was last. */
const item = computed((was?: Item): Item => (partIn(doc.value!, id)?.part as Item | undefined) ?? was!);
const form = computed(() => (doc.value!.kind === "form" ? (doc.value as FormDoc) : null));
/** Not always the open one, because somebody else can move it. */
const page = computed(() => form.value?.pages.find(({ items }) => items.includes(item.value)));
const widget = widgets.get(item.value.type)!;
const name = computed(() => nameOf(item.value, questions.value));
/** The question as it was published, if it ever was. Answers hang on it then. */
const asked = computed(() => form.value && file.value!.asked.find(q => q.id === id));
const answers = computed(() => count(file.value!.saved[id] ?? 0, "answer"));

/* ---------- settings ---------- */

/** What every question has, written like the settings of a widget. */
const LABEL: Setting = { id: "label", label: "Label", is: "text", start: "", effect: "words" };
const HELP: Setting = { id: "help", label: "Help text", is: "text", start: "", effect: "look" };
const REQUIRED: Setting = {
  id: "required", label: "Required", is: "yesno", start: false, effect: "new",
  help: "The app asks for it once before a report is saved. It never stops anybody.",
};
/** In plain digits, because the font has no sign for a third. */
const WIDTHS: [Width, string][] = [["quarter", "1/4"], ["third", "1/3"], ["half", "1/2"], ["full", "Full"]];

const settings = computed(() => widget.settings.filter(({ notBig }) => !(notBig && page.value?.big)));
const locked = computed(() => settings.value.filter(({ effect }) => effect === "fixed" && asked.value));
function wordsOf({ id, start }: Setting) {
  const value = item.value.set[id] ?? start;
  return typeof value === "boolean" ? (value ? "Yes" : "No") : value;
}

const set = (key: string, to: unknown, isTyped?: boolean) => draft.make([{ do: "set", part: id, key, to }], isTyped);
function change(setting: Setting, to: unknown, isTyped?: boolean) {
  if (setting.is === "question") draft.make(showQuestion(item.value, setting.id, to as string | null));
  else set("set." + setting.id, to, isTyped);
}
/** A tile without words of its own has those of the question it shows. While none is picked, that is what is missing and not the label. */
const follows = computed(() => widget.settings.some(setting => setting.is === "question" && (item.value.set[setting.id] || !setting.all)));

/* ---------- options ---------- */

const options = ref<InstanceType<typeof NameList>>(); // Enter in the label of a new choice leads to its first option
const gone = computed(() => optionsGone(item.value, file.value!.asked));
const addOption = (option: Option) => draft.make(add(option, placeIn(item.value, option, file.value!.asked)).edits);
const rename = (option: string, label: string) => draft.make([{ do: "set", part: option, key: "label", to: label }], true);

/* ---------- where it stands ---------- */

const ROOM = 370; // px beside each other on a phone
const NAMES: Record<number, string> = { 4: "one third", 6: "half", 12: "full" }; // by the number of columns
/** How wide a phone shows it, when that is wider than what was picked. */
const onPhones = computed(() => {
  const [wide] = spansOf([item.value], ROOM), [wanted] = spansOf([item.value], Infinity);
  return wide! > wanted! ? NAMES[wide!] : "";
});
const pageList = useId();
function move(to: string) {
  const next = form.value!.pages.find(page => page.id === to)!;
  make({ edits: toPage(next, id), id }, nameOf(item.value, []) + " is on " + pageName(form.value!, next) + " now");
}

/* ---------- what is good to know ---------- */

/** New words on something that was asked before, on the question itself or on one of its options. */
const asks = computed(() => preview.value.asks.filter(({ key }) => key.split("/")[0] === id));
const renamed = computed(() => asks.value.find(({ option }) => !option && item.value.label !== asked.value!.label));
function saysOf({ option, was, now, answers }: Reworded): string {
  if (option) return was + " is " + now + " now. At Publish you say if it still means the same.";
  const saved = answers ? "This question has " + count(answers, "saved answer") : "Phones may still hold answers to this question";
  return saved + ". At Publish you say if it is still the same question.";
}
const TYPES = { numeric: "number", boolean: "yes or no", text: "text" };
const column = computed(() => {
  const kind = kindOf(item.value);
  if (!kind || !form.value || !(asked.value || item.value.label.trim())) return null;
  const name = itemsOf(nameColumns(form.value, file.value!.asked)).find(one => one.id === id)?.column;
  return { name, type: TYPES[kinds[kind].type] };
});
/** Forms that may have questions which no phone knows yet, and so no tile. */
const unpublished = computed(() =>
  (status.value?.designs ?? []).filter(({ kind, changes }) => kind === "form" && changes).map(({ title }) => title));
</script>

<template>
  <PanelHead :icon="widget.icon" :title="widget.name" />
  <div class="screen-body stack">
    <Field
      :setting="widget.bare ? { ...LABEL, label: 'Words on the screen' } : LABEL" :value="item.label" :longest="120" :is-needed="!follows"
      :placeholder="form ? placeholderOf(item) : nameOf({ ...item, label: '' }, questions)" @change="set('label', $event ?? '', true)"
      @keydown.enter="item.options?.length === 0 && focusOn(() => options?.nextBox)"
    >
      <Note v-if="renamed" icon="alert" now>{{ saysOf(renamed) }}</Note>
    </Field>
    <template v-if="widget.options">
      <NameList
        ref="options" title="Options" one="Option" add="Add an option" :needs="2" :names="item.options ?? []"
        @rename="rename" @up="draft.make(moveBy(doc!, $event, -1))" @remove="draft.make([{ do: 'remove', part: $event }])"
        @add="addOption(optionFrom($event, gone))"
      />
      <p v-for="option in gone" :key="option.id" class="gone">
        No longer offered: {{ option.label }}
        <button type="button" class="link" :aria-label="'Bring back ' + option.label" @click="addOption(option)">Bring back</button>
      </p>
      <Note v-for="ask in asks.filter(one => one.option)" :key="ask.key" icon="alert" now>{{ saysOf(ask) }}</Note>
    </template>
    <Field :setting="HELP" :value="item.help" :longest="300" placeholder="Optional" @change="set('help', $event, true)" />

    <Field
      v-for="setting in settings.filter(one => !locked.includes(one))" :key="setting.id" :setting="setting" :value="item.set[setting.id]"
      :questions="questions" @change="(to, isTyped) => change(setting, to, isTyped)"
    >
      <small v-if="'kinds' in setting && unpublished.length">
        If you miss a question of {{ list(unpublished) }}, publish {{ unpublished.length > 1 ? "those forms" : "that form" }} first.
      </small>
    </Field>
    <Note v-if="locked.length" icon="lock">
      <p v-for="setting in locked" :key="setting.id"><b>{{ setting.label }}: {{ wordsOf(setting) }}</b></p>
      <p>
        This cannot change any more, because reports may already use it. You can start it again, as a new question with the same words.
        This one is retired then and keeps its answers.
      </p>
      <button type="button" class="key" @click="make(startAnew(doc!, id), item.label + ' starts again')">Start it again</button>
    </Note>
    <Note v-for="ask in asks.filter(one => one !== renamed && !one.option)" :key="ask.key" icon="alert" now>{{ saysOf(ask) }}</Note>
    <Note v-for="{ says } in preview.stops.filter(({ part }) => part === id)" :key="says" icon="alert">{{ sentence(says) }}</Note>

    <div v-if="!widget.bare">
      <Either label="Width" :answers="WIDTHS" :model-value="item.width" @update:model-value="set('width', $event)" />
      <small v-if="onPhones">Phones show it {{ onPhones }} width so it stays easy to {{ form ? "tap" : "read" }}.</small>
    </div>
    <div v-if="form && form.pages.length > 1">
      <label :for="pageList">Page</label>
      <span class="field">
        <select :id="pageList" :value="page?.id" @change="move(($event.target as HTMLSelectElement).value)">
          <option v-for="one in form.pages" :key="one.id" :value="one.id" :disabled="one !== page && !canTake(one, [item.type])">
            {{ pageName(form, one) }}{{ one.big ? ", big buttons" : "" }}
          </option>
        </select>
      </span>
    </div>
    <Field v-if="form && startAnswers(form)[id] === null" :setting="REQUIRED" :value="item.required" @change="set('required', $event)" />

    <Note v-if="column" icon="lock">
      <p v-if="asked">Column <b>{{ column.name }}</b>, {{ column.type }}, {{ answers }}. The name never changes.</p>
      <p v-else>Becomes the column <b>{{ column.name }}</b>. The name locks when you publish.</p>
    </Note>
    <div class="keys">
      <button type="button" class="key" @click="open({ shows: 'type' }, $event.detail === 0)">Change type</button>
      <button type="button" class="key" :aria-label="'Remove ' + name" @click="takeOff(editing, id, name, $event)">
        <Icon name="archive" :size="18" />Remove
      </button>
    </div>
  </div>
</template>

<style scoped>
.stack { gap: 12px; }
label { display: block; padding-bottom: 4px; font-weight: 650; }
.note .key { justify-self: start; background: var(--panel); color: var(--ink); }
.keys > .key { flex: 1 1 auto; }
.gone { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 10px; }
</style>
