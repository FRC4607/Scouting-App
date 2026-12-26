<script setup lang="ts">
// A count that can be typed: for whoever types in a printed sheet, and for an admin who puts a wrong one right.
import type { Item } from "../../shared/types.ts";

const { item, count } = defineProps<{ item: Item; count: number | null }>();
const emit = defineEmits<{ count: [typed: number] }>();

const boxOf = (event: Event) => event.target as HTMLInputElement;
/** What is no count changes nothing, and the box goes back to the answer when it is left. */
function type(event: Event) {
  const { value } = boxOf(event);
  if (/^\d+$/.test(value.trim())) emit("count", Math.min(Number(value), item.set.max ?? Infinity));
}
function leave(event: Event) {
  boxOf(event).value = String(count ?? "");
}
</script>

<template>
  <input
    type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" maxlength="3" placeholder="–" :aria-label="item.label"
    :value="count ?? ''" @focus="boxOf($event).select()" @input="type" @blur="leave" @keydown.enter="boxOf($event).blur()"
  >
</template>

<style scoped>
input {
  width: max(46px, 1.5em); min-height: 46px; padding: 0; border: 0; border-bottom: 2px dotted var(--soft); background: none;
  font: 700 1.8em/1 var(--display); font-stretch: 72%; font-variant-numeric: tabular-nums; text-align: center;
}
input::placeholder { color: inherit; opacity: 1; }
</style>
