<script setup lang="ts">
// A button that asks first. The question takes its place, and afterwards the outcome stands below it.
import { ref } from "vue";
import Confirm from "./Confirm.vue";
import Outcome from "./Outcome.vue";
import { focusIfLost, type Feedback } from "./work.ts";

const { label, about = "" } = defineProps<{
  label: string; // on the button
  about?: string; // for screen readers, when several buttons have the same label
  yes: string;
  no: string;
  work: () => Promise<string | void>;
}>();

const isOpen = ref(false), outcome = ref<Feedback | null>(null), button = ref<HTMLButtonElement>();

function open() {
  outcome.value = null;
  isOpen.value = true;
}
function close(said?: string) {
  isOpen.value = false;
  if (said) outcome.value = { good: true, text: said };
  void focusIfLost(() => button.value);
}
</script>

<template>
  <div class="ask">
    <Confirm v-if="isOpen" :yes="yes" :no="no" :work="work" @close="close"><slot /></Confirm>
    <button v-else ref="button" type="button" class="key" :aria-label="about ? label + ' ' + about : undefined" @click="open">
      {{ label }}
    </button>
    <Outcome :outcome="outcome" />
  </div>
</template>

<style scoped>
.ask { display: grid; gap: 8px; justify-items: start; }
.ask > .confirm { justify-self: stretch; }
</style>
