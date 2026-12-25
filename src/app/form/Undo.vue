<script setup lang="ts">
// The Undo button below the big buttons. It says what it takes back, because nobody remembers the last tap in a match.
import { computed } from "vue";
import { questionsOf } from "../../shared/form.ts";
import type { Answer, Answers, FormDoc } from "../../shared/types.ts";
import { ignoreHeldKey } from "../../widgets/tap.ts";

const { doc, answers, taps } = defineProps<{
  doc: FormDoc;
  answers: Answers;
  taps: [question: string, before: Answer][]; // as queue.ts keeps them, the latest last
}>();
const emit = defineEmits<{ undo: [] }>();

const last = computed(() => questionsOf(doc).find(item => item.id === taps.at(-1)?.[0]));
const answer = computed(() => {
  const now = last.value ? answers[last.value.id] ?? "–" : "";
  return now === true ? "Yes" : now === false ? "No" : now;
});
</script>

<template>
  <button type="button" class="undo" :aria-disabled="!taps.length" @click="taps.length && emit('undo')" @keydown.enter="ignoreHeldKey">
    <b>Undo</b>
    <small v-if="last"><span class="label">{{ last.label }}</span> {{ answer }}</small>
    <small v-else>Nothing tapped yet</small>
  </button>
</template>

<style scoped>
.undo {
  display: grid; grid-template-columns: minmax(0, 1fr); align-content: center; justify-items: center; min-height: 54px; padding: 4px 6px;
  border: var(--edge) solid var(--line); border-radius: var(--radius); background: var(--panel);
  line-height: 1.2; text-align: center; cursor: pointer; touch-action: manipulation;
}
.undo[aria-disabled="true"] { cursor: default; }
.undo[aria-disabled="true"] b { opacity: .45; }
small { display: flex; gap: .3em; max-width: 100%; }
.label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } /* a long label gets shorter, the answer never does */
</style>
