<script setup lang="ts">
// A text to take along, with a button that copies it. One tap on the text marks all of it, in case the button may not copy.
import { ref } from "vue";

const { text, what } = defineProps<{ text: string; what: string }>();
const said = ref("");

async function copy() {
  try {
    await navigator.clipboard.writeText(text);
    said.value = "Copied";
  } catch {
    said.value = "This browser does not let the app copy. Tap the text to mark it, then copy it.";
  }
}
</script>

<template>
  <div class="copy">
    <p class="text">{{ text }}</p>
    <button type="button" class="key" :aria-label="'Copy ' + what" @click="copy">Copy</button>
    <small role="status">{{ said }}</small>
  </div>
</template>

<style scoped>
.copy { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.text {
  flex: 1 1 200px; min-width: 0; padding: 8px 10px; border: 1px dashed var(--soft); border-radius: calc(var(--radius) * .5);
  font-size: .95em; overflow-wrap: anywhere; user-select: all; -webkit-user-select: all;
}
</style>
