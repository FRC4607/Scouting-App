<script setup lang="ts">
// A box for some words. It grows with them, so that all of a long label can be read. Its name and its placeholder come from outside.
const words = defineModel<string>({ required: true });

/** A line break can be pasted, and nothing that is typed here has more than one line. */
const wordsIn = (event: Event) => (event.target as HTMLTextAreaElement).value.replace(/\s*\n\s*/g, " ");
/** Leaving the box takes the words over, and closes the keyboard of a phone. With a real one somebody goes on from here with the Tab key. */
function done({ target }: Event) {
  const box = target as HTMLElement;
  box.blur();
  if (!matchMedia("(pointer: coarse)").matches) box.focus();
}
</script>

<template>
  <!-- The keyboard of a phone leaves a space behind the last word. With it the label would be another one. -->
  <textarea
    rows="1" autocomplete="off" enterkeyhint="done" :value="words" @input="words = wordsIn($event)" @change="words = wordsIn($event).trim()"
    @keydown.enter.prevent="done"
  />
</template>

<style scoped>
textarea { field-sizing: content; resize: none; }
</style>
