<script setup lang="ts">
// Asks before something that cannot be taken back. It says what will happen, and both answers say what they do.
import { onMounted, ref, useId } from "vue";
import { waits } from "../phone/waits.ts";
import Outcome from "./Outcome.vue";
import { useWork } from "./work.ts";

const { work } = defineProps<{
  yes: string; // "Remove Mia"
  no: string; // "Keep it"
  work: () => Promise<string | void>;
}>();
const emit = defineEmits<{ close: [said?: string] }>();

const { busy, outcome, run } = useWork();
const id = useId();
const box = ref<HTMLElement>();
let since = 0;
onMounted(() => {
  since = performance.now();
  box.value!.focus();
});

async function answerYes() {
  if (performance.now() - since < waits.rest) return; // the second half of a double tap on the button before is no answer
  if (await run(work)) emit("close", outcome.value?.text);
}
function answerNo() {
  if (!busy.value) emit("close");
}
</script>

<template>
  <div ref="box" class="confirm" role="group" :aria-labelledby="id" tabindex="-1" @keydown.esc.stop.prevent="answerNo">
    <!-- While the server is asked, the question stays as somebody has read it. -->
    <p :id="id" v-memo="[busy || {}]"><slot /></p>
    <div class="keys">
      <button type="button" class="key" :aria-disabled="busy" @click="answerNo">{{ no }}</button>
      <button type="button" class="key yes" :aria-disabled="busy" @click="answerYes">{{ busy ? "One moment" : yes }}</button>
    </div>
    <Outcome :outcome="outcome" />
  </div>
</template>

<style scoped>
.confirm {
  display: grid; gap: 10px; padding: 8px 10px 10px; border: 2px solid; border-radius: calc(var(--radius) * .75);
  background: var(--accent); color: var(--on-accent); /* the accent can be as light as the card, so the edge has the color of the words */
}
.confirm:focus { outline: 0; }
.confirm .keys { align-items: stretch; }
.key { flex: 1 1 130px; border: 2px solid var(--on-accent); background: none; }
.yes { background: var(--on-accent); color: var(--accent); }
.confirm :focus-visible { outline-color: var(--on-accent); }
.confirm :deep(.bad) { color: inherit; }
</style>
