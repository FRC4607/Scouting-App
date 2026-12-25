<script setup lang="ts">
// A button that asks first. The question takes its place, and afterwards the outcome stands below it.
import { ref } from "vue";
import Question from "./Question.vue";
import Said from "./Said.vue";
import { focusOn, type Outcome } from "./work.ts";

const { label, about = "" } = defineProps<{
  label: string; // on the button
  about?: string; // for screen readers, when several buttons have the same label
  yes: string;
  no: string;
  work: () => Promise<string | void>;
}>();

const isOpen = ref(false), outcome = ref<Outcome | null>(null), button = ref<HTMLButtonElement>();

function open() {
  outcome.value = null;
  isOpen.value = true;
}
function close(said?: string) {
  isOpen.value = false;
  if (said) outcome.value = { good: true, text: said };
  void focusOn(() => button.value);
}
</script>

<template>
  <div class="ask">
    <Question v-if="isOpen" :yes="yes" :no="no" :work="work" @close="close"><slot /></Question>
    <button v-else ref="button" type="button" class="key" :aria-label="about ? label + ' ' + about : undefined" @click="open">
      {{ label }}
    </button>
    <Said :outcome="outcome" />
  </div>
</template>

<style scoped>
.ask { display: grid; gap: 8px; justify-items: start; }
.ask > .question { justify-self: stretch; }
</style>
