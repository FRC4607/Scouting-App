<script setup lang="ts">
// Around everything a widget draws. One that fails must not take the page along: a scout goes on with the other questions, and in the editor
// the broken one can still be picked and removed.
import { onErrorCaptured, ref, watch } from "vue";
import type { Item } from "../../shared/types.ts";

const { item, answer, alone = false } = defineProps<{
  item: Item;
  answer: unknown;
  alone?: boolean; // the widget shows the words of the question itself, so nothing around it says which one is missing
}>();

const isBroken = ref(false);
const PRESS = /event handler$|runtime-[56]$/; // what Vue calls the place where it happened, in development and in the app as it is built

onErrorCaptured((problem, _, where) => {
  console.error(problem);
  if (!PRESS.test(where)) isBroken.value = true; // after a press that failed the question is still there, and can be pressed again
  return false;
});
watch(() => [item, answer], () => { isBroken.value = false; }); // with other settings, or after Undo, it may work again
</script>

<template>
  <slot v-if="!isBroken" />
  <p v-else-if="alone" class="big-key wrong">
    <span class="big-key-label">{{ item.label || "This part" }} cannot be shown.</span>
  </p>
  <p v-else class="wrong">This part cannot be shown.</p>
</template>

<style scoped>
p { cursor: default; }
</style>
