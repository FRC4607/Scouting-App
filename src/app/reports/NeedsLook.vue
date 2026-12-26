<script setup lang="ts">
// What only a person can decide about a report: corrections that the scout has contradicted since, and answers that do not fit.
import { computed } from "vue";
import { valueOf } from "../../shared/fixes.ts";
import { count } from "../../shared/text.ts";
import type { Answer, FixField } from "../../shared/types.ts";
import { rest } from "../common/rest.ts";
import type { OpenFile } from "./correct.ts";
import type { Words } from "./words.ts";

const { open, words } = defineProps<{ open: OpenFile; words: Words }>();
const emit = defineEmits<{ go: [field: FixField] }>();

const file = computed(() => open.file.value!), asks = computed(() => open.shown.value!.asks);
const said = (field: FixField) => valueOf(file.value.sent, field);
const SHORT = 20; // letters of a text on a button
function decide(field: FixField, value: Answer) {
  open.change(field, value);
  void rest(); // the button is gone
}

/** Answers that do not fit. What was just changed in the form is no longer said up here. */
const unfit = computed(() =>
  Object.keys(file.value.problems).map(question => `answers.${question}` as const).filter(field => !open.wishes.has(field)));
const others = computed(() => unfit.value.filter(field => !words.isAsked(field))); // their questions are not in this form

/** Why the answers do not stand there as the scout has seen them. */
const lacks = computed(() => {
  const { version, sent } = file.value, back = " A phone that still has it brings it back by itself, or it waits in Setup under Safety.";
  if (!version) return "The server does not have the form of this report, so nobody can read the answers now." + back;
  if (!open.doc.value) return "This form needs a newer version of the app. Go to Scout and update it.";
  if (version.id === sent.version) return "";
  return "The server has lost the version of the form with which this was filled in." + back
    + " Until then it stands in version " + version.number + ".";
});
</script>

<template>
  <section v-if="lacks || asks.length || unfit.length" class="card stack" aria-label="Needs a look">
    <h2>Needs a look</h2>
    <p v-if="lacks">{{ lacks }}</p>
    <p v-if="others.length">{{ count(others.length, "answer") }}: {{ file.problems[others[0]!.slice(8)] }}.</p>
    <template v-for="{ field, value } in asks" :key="field">
      <p>
        {{ file.sent.scout }} has changed {{ words.nameOf(field) }} to {{ words.show(field, said(field)) }} after it was corrected
        to {{ words.show(field, value) }}.
      </p>
      <div class="keys">
        <button
          v-for="[word, choice] in ([['Keep', value], ['Take', said(field)]] as const)" :key="word" type="button" class="key"
          :aria-label="word + ' ' + words.show(field, choice, SHORT) + ', ' + words.nameOf(field)" @click="decide(field, choice)"
        >
          {{ word }} {{ words.show(field, choice, SHORT) }}
        </button>
      </div>
    </template>
    <template v-for="field in unfit.filter(words.isAsked)" :key="field">
      <p>
        {{ words.nameOf(field) }} is {{ words.show(field, valueOf(file.now, field)) }}. {{ file.problems[field.slice(8)] }}.
        Until then it counts as left empty.
      </p>
      <div class="keys">
        <button type="button" class="key" :aria-label="'Correct it, ' + words.nameOf(field)" @click="emit('go', field)">Correct it</button>
      </div>
    </template>
  </section>
</template>
