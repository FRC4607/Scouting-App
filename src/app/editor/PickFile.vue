<script setup lang="ts">
// A button that lets somebody pick a file from this device.
defineProps<{ accept: string }>();
const emit = defineEmits<{ pick: [file: File] }>();

function take({ target }: Event) {
  const input = target as HTMLInputElement, file = input.files?.[0];
  input.value = ""; // so that the same file can be picked again after it was corrected
  if (file) emit("pick", file);
}
</script>

<template>
  <label class="key"><slot /><input class="hidden-text" type="file" :accept="accept" @change="take"></label>
</template>

<style scoped>
.key { position: relative; }
.key:has(:focus-visible) { outline: 3px solid var(--ink); outline-offset: 2px; }
</style>
