<script setup lang="ts">
// A few words or a longer comment. The box grows with the text, so that all of it can be read, also in a saved report.
import type { Item } from "../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const answer = defineModel<string | null>({ required: true });

const MOST = 4000; // characters; the check in src/shared/answers.ts allows no more

function type(event: Event) {
  const { value } = event.target as HTMLTextAreaElement;
  answer.value = (item.set.lines ? value : value.replace(/\s*\n\s*/g, " ")) || null; // a line break can be pasted
}
/** In a text of one line, Enter is the end of it. */
function enter(event: KeyboardEvent) {
  if (item.set.lines) return;
  event.preventDefault();
  (event.target as HTMLElement).blur();
}
</script>

<template>
  <div class="field" :data-copy="answer || item.set.example">
    <textarea
      :rows="item.set.lines ? 2 : 1" :enterkeyhint="item.set.lines ? undefined : 'done'" :maxlength="MOST" :aria-label="item.label"
      :placeholder="item.set.example" :value="answer ?? ''" @input="type" @keydown.enter="enter"
    />
  </div>
</template>

<style scoped>
/* An unseen copy of the text lies below the box and makes it as high as it has to be. A box alone cannot do that in every browser. */
.field { display: grid; align-items: stretch; }
.field::after { content: attr(data-copy) " "; visibility: hidden; }
textarea, .field::after {
  grid-area: 1 / 1; min-width: 0; padding: 10px 0; font-size: max(16px, 1em); white-space: pre-wrap; overflow-wrap: anywhere;
}
textarea { overflow: hidden; resize: none; }
</style>
