<script setup lang="ts">
// Which question a tile shows, or which ones and in which order. Every form is a group, and what it no longer asks stands last in it.
import { computed } from "vue";
import type { Question } from "../../shared/results.ts";
import type { Setting } from "../../widgets/widget.ts";
import NameList from "./NameList.vue";

const { id, setting, value, questions } = defineProps<{
  id: string; // of the select, for its label
  setting: Extract<Setting, { is: "question" | "questions" }>;
  value: unknown; // an id, a list of them, or null
  questions: Question[]; // of all forms
}>();
const emit = defineEmits<{ change: [to: string | string[] | null] }>();

const isList = computed(() => setting.is === "questions");
/** The ranking of a match has two ids, one for each alliance. */
const isIn = (q: Question, those: string[]) => q.ids.some(id => those.includes(id));
const wordsOf = (q?: Question) => (q ? q.label + (q.until === null ? "" : ", no longer asked") : "A question that is gone");

const picked = computed(() => [value ?? []].flat() as string[]);
const offered = computed(() => questions.filter(q => setting.kinds.includes(q.kind) && !(isList.value && isIn(q, picked.value))));
const names = computed(() => picked.value.map(id => ({ id, label: wordsOf(questions.find(q => isIn(q, [id]))) })));
const forms = computed(() => [...new Map(offered.value.map(({ form, title }) => [form, title]))]);

/** The one that shows while the list is closed. */
const current = computed(() => (isList.value ? "" : offered.value.find(q => isIn(q, picked.value))?.id ?? ""));
const first = computed(() => (setting.is === "questions" ? "Add a question" : setting.all ?? "Pick a question"));

function pick(event: Event) {
  const select = event.target as HTMLSelectElement;
  emit("change", setting.is === "questions" ? [...picked.value, select.value] : select.value || null);
  select.value = current.value; // it shows what is stored, and the next question of a list can be added
}
function moveUp(id: string) {
  const at = picked.value.indexOf(id);
  emit("change", picked.value.toSpliced(at - 1, 2, id, picked.value[at - 1]!));
}
function remove(id: string) {
  const rest = picked.value.filter(one => one !== id);
  emit("change", rest.length ? rest : null);
}
</script>

<template>
  <template v-if="isList">
    <NameList :title="setting.label" one="Question" :names="names" @up="moveUp" @remove="remove" />
    <p v-if="!picked.length && setting.all">{{ setting.all }}, until you add your own.</p>
  </template>
  <span v-if="setting.is === 'question' || picked.length < setting.most" class="field">
    <select
      :id="id" :value="current" :aria-label="isList ? first + ', ' + setting.label : undefined"
      :aria-invalid="!isList && !setting.all && !current" @change="pick"
    >
      <option v-if="isList || setting.all || !current" value="">{{ first }}</option>
      <optgroup v-for="[form, title] in forms" :key="form" :label="title">
        <option v-for="q in offered.filter(q => q.form === form)" :key="q.id" :value="q.id">{{ wordsOf(q) }}</option>
      </optgroup>
    </select>
  </span>
  <small v-else>No more than {{ setting.most }} fit.</small>
</template>
