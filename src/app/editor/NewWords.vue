<script setup lang="ts">
// New words on something that was asked before. Only a person can say whether it still means the same.
import { computed, useId } from "vue";
import type { Reworded } from "../../shared/changes.ts";
import { count, sentence } from "../../shared/text.ts";

const { ask, inside } = defineProps<{
  ask: Reworded;
  inside: string; // the question an option belongs to
  isSame: boolean; // somebody has said so
  isBusy: boolean; // the server is being asked, and a different question has to wait for that
}>();
const emit = defineEmits<{ same: []; different: [] }>();

const id = useId();
const saved = computed(() => (ask.answers ? count(ask.answers, "saved answer stays", "saved answers stay") : "Answers still on a phone stay"));
const words = computed(() => (ask.option ? {
  asks: "Does it still mean the same?",
  same: "Same answer", keeps: "Old answers get the new words",
  different: "Different answer", retires: ask.was + " is retired and keeps its answers",
} : {
  asks: "Is it still the same question?",
  same: "Same question", keeps: saved.value + " with it",
  different: "Different question", retires: "It starts empty, and " + ask.was + " is retired with its answers",
}));
</script>

<template>
  <div class="new-words" role="group" :aria-labelledby="id">
    <p :id="id"><template v-if="inside">In {{ inside }}, </template><b>{{ ask.was }}</b> is now <b>{{ sentence(ask.now) }}</b> {{ words.asks }}</p>
    <div class="choices">
      <button type="button" :aria-pressed="isSame" :aria-label="words.same + ', ' + sentence(ask.now) + ' ' + words.keeps" @click="emit('same')">
        <b>{{ words.same }}</b>{{ words.keeps }}
      </button>
      <button
        type="button" :aria-label="words.different + ', ' + sentence(ask.now) + ' ' + words.retires" :aria-disabled="isBusy"
        @click="emit('different')"
      >
        <b>{{ words.different }}</b>{{ words.retires }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.new-words {
  display: grid; gap: 10px; padding: 10px 12px 12px; border: 2px solid; border-radius: calc(var(--radius) * .75);
  background: var(--accent); color: var(--on-accent); /* the accent can be as light as the sheet, so the edge has the color of the words */
  overflow-wrap: anywhere;
}
.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 8px; }
button {
  min-height: 44px; padding: 8px 11px; border: 2px solid var(--on-accent); border-radius: calc(var(--radius) * .6); background: none;
  font-size: .95em; line-height: 1.25; text-align: start; cursor: pointer;
}
button b { display: block; font-size: 1.05em; }
[aria-pressed="true"] { background: var(--on-accent); color: var(--accent); }
[aria-disabled="true"] { opacity: .5; cursor: default; } /* as pale as the buttons in base.css */
button:focus-visible { outline-color: var(--on-accent); }
</style>
