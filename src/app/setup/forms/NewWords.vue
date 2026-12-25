<script setup lang="ts">
// New words on something that was asked before. Only a person can say whether it still means the same.
import { computed, useId } from "vue";
import { count } from "../../../shared/text.ts";
import type { Reworded } from "./publishing.ts";

const { ask, inside } = defineProps<{
  ask: Reworded;
  inside: string; // the question an option belongs to
  isSame: boolean | null; // null: no answer yet
}>();
const emit = defineEmits<{ answer: [isSame: boolean] }>();

const id = useId();
const saved = computed(() => (ask.answers ? count(ask.answers, "saved answer stays", "saved answers stay") : "Answers still on a phone stay"));
const choices = computed(() => (ask.option ? [
  { isSame: true, words: "Same answer", means: "Old answers get the new words" },
  { isSame: false, words: "Different answer", means: ask.was + " is retired and keeps its answers" },
] : [
  { isSame: true, words: "Same question", means: saved.value + " with it" },
  { isSame: false, words: "Different question", means: "It starts empty, and " + ask.was + " is retired with its answers" },
]));
</script>

<template>
  <div class="new-words" role="group" :aria-labelledby="id">
    <p :id="id">
      <template v-if="ask.option">In {{ inside }}, </template><b>{{ ask.was }}</b> is now <b>{{ ask.now }}</b>.
      {{ ask.option ? "Does it still mean the same?" : "Is it still the same question?" }}
    </p>
    <div class="choices">
      <button
        v-for="choice in choices" :key="choice.words" type="button" :aria-pressed="isSame === choice.isSame"
        :aria-label="choice.words + ', ' + ask.now + '. ' + choice.means" @click="emit('answer', choice.isSame)"
      >
        <b>{{ choice.words }}</b>{{ choice.means }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.new-words {
  display: grid; gap: 10px; padding: 10px 12px 12px; border-radius: calc(var(--radius) * .75);
  background: var(--accent); color: var(--on-accent);
  overflow-wrap: anywhere;
}
.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 8px; }
button {
  min-height: 44px; padding: 8px 11px; border: 2px solid var(--on-accent); border-radius: calc(var(--radius) * .6); background: none;
  font-size: .95em; line-height: 1.25; text-align: start; cursor: pointer;
}
button b { display: block; font-size: 1.05em; }
[aria-pressed="true"] { background: var(--on-accent); color: var(--accent); }
button:focus-visible { outline-color: var(--on-accent); }
</style>
