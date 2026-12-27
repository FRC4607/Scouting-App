<script setup lang="ts">
// A count that can be typed: for whoever types in a printed sheet, and for an admin who puts a wrong one right.
import { ref, watch } from "vue";
import type { Item } from "../../shared/types.ts";

const { item, count } = defineProps<{ item: Item; count: number | null }>();
const emit = defineEmits<{ count: [typed: number] }>();

const boxOf = (event: Event) => event.target as HTMLInputElement;
/** What stands in the box while somebody types. Without it, a page that is drawn anew would put the old count into a box that was just emptied. */
const typed = ref<string | null>(null);
/** What is no count changes nothing, and the box goes back to the answer when it is left. */
function type(event: Event) {
  typed.value = boxOf(event).value;
  if (/^\d+$/.test(typed.value.trim())) emit("count", Math.min(Number(typed.value), item.set.max ?? Infinity));
}
watch(() => count, now => { if (typed.value?.trim() !== String(now)) typed.value = null; }); // it was changed with a button, or is the highest
</script>

<template>
  <input
    type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" maxlength="3" placeholder="–" :aria-label="item.label"
    :value="typed ?? count ?? ''" @focus="boxOf($event).select()" @input="type" @blur="typed = null" @keydown.enter="boxOf($event).blur()"
  >
</template>

<style scoped>
input {
  width: max(46px, 1.5em); min-height: 46px; padding: 0; border: 0; border-bottom: 2px dotted var(--soft); background: none;
  font: 700 1.8em/1 var(--display); font-stretch: 72%; font-variant-numeric: tabular-nums; text-align: center;
}
input::placeholder { color: inherit; opacity: 1; }
</style>
