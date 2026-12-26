<script setup lang="ts">
// A question or a choice that comes up over the screen. The browser keeps the keyboard inside until it is closed.
import { onBeforeUnmount, onMounted, ref, useId } from "vue";
import { rest, resting } from "./rest.ts";

defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();

const id = useId();
const box = ref<HTMLDialogElement>();
const opener = document.activeElement as HTMLElement | null; // Safari gives the body, because it does not focus buttons
const wayBack = () => (opener?.isConnected && opener !== document.body ? opener : document.querySelector("h1"));

onMounted(() => {
  box.value!.showModal();
  void rest();
});
onBeforeUnmount(() => {
  box.value!.close();
  void rest(wayBack);
});
</script>

<template>
  <!-- Escape asks to cancel. The screen decides, because it holds what the sheet is about. -->
  <dialog ref="box" :aria-labelledby="id" @cancel.prevent="emit('close')" @click.self="resting || emit('close')">
    <div class="inside" :inert="resting">
      <h2 :id="id" tabindex="-1">{{ title }}</h2>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  width: 100%; max-width: 560px; max-height: calc(100dvh - 24px); margin: auto auto 0; padding: 0;
  overflow-y: auto; overscroll-behavior: contain; border: 0; border-top: 3px solid var(--ink); background: var(--panel); color: var(--ink);
}
dialog::backdrop { background: rgb(0 0 0 / .5); }
.inside { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 14px 12px max(10px, env(safe-area-inset-bottom)); }
h2 { font: 650 1.12em/1.3 var(--words); overflow-wrap: anywhere; }
:slotted(.link) { justify-self: center; } /* the way back without a choice */

@media (min-width: 640px) {
  dialog { margin: auto; border-top: 0; border-radius: var(--radius); }
  .inside { padding: 18px; }
}
@media (forced-colors: active) { dialog { border: 2px solid; } } /* in a contrast theme the sheet and the page have the same ground */
</style>
