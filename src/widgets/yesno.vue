<script setup lang="ts">
// One question with two answers: No and Yes side by side, or one big button that changes with every tap.
import { useId } from "vue";
import type { Item } from "../shared/types.ts";
import { onTouch } from "./tap.ts";

const { item } = defineProps<{ item: Item; big?: boolean }>();
const answer = defineModel<boolean | null>({ required: true });
const hintId = useId();

/** The second tap on the same answer empties the question again. */
function pick(picked: boolean) {
  answer.value = answer.value === picked ? null : picked;
}
function change() {
  answer.value = answer.value !== true;
}
</script>

<template>
  <button
    v-if="big" type="button" class="big-key" :aria-label="item.label" :aria-pressed="answer === true"
    :aria-describedby="item.help ? hintId : undefined" v-on="onTouch(change)"
  >
    <span class="big-key-label">{{ item.label }}</span>
    <small :id="hintId" class="big-key-hint">{{ item.help || "Tap to change" }}</small>
    <b class="big-key-value big-key-word">{{ answer === true ? "Yes" : answer === false ? "No" : "–" }}</b>
  </button>

  <div v-else class="segments">
    <button type="button" :aria-label="'No, ' + item.label" :aria-pressed="answer === false" @click="pick(false)">No</button>
    <button type="button" :aria-label="'Yes, ' + item.label" :aria-pressed="answer === true" @click="pick(true)">Yes</button>
  </div>
</template>
