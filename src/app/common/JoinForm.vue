<script setup lang="ts">
// The team code and a first name: for a new phone, for one the server has forgotten, and the name alone for another scout.
import { computed, ref } from "vue";
import { Failed } from "../phone/api.ts";
import { join, openInvite } from "../phone/bundle.ts";
import { sentenceOf } from "./said.ts";

const { invite = "", rename, name = "", action, onJoined } = defineProps<{
  invite?: string; // from the personal link of an admin; it takes the place of the code
  rename?: (name: string) => Promise<void>; // nobody joins, and only another name is wanted
  name?: string;
  action: string; // words on the button
  onJoined: () => void; // for @joined. No event, because this form is gone as soon as the phone has joined, and Vue drops events from there
}>();

const code = ref("");
const first = ref(name);
const isBusy = ref(false);
const problem = ref("");

/** Admins can paste their link instead of the code, because an app on the home screen of an iPhone has no address bar. */
const link = computed(() => invite || code.value.split("#")[1]?.trim());
let known = ""; // a name that another device has already. Whoever sends it a second time means it
function send(): Promise<void> {
  if (rename) return rename(first.value);
  const isKnown = first.value === known;
  return link.value ? openInvite(link.value, first.value, isKnown) : join(code.value, first.value, isKnown);
}

async function enter() {
  if (isBusy.value) return;
  isBusy.value = true;
  problem.value = "";
  try {
    await send();
    onJoined();
  } catch (e) {
    if (e instanceof Failed && e.status === 409) known = first.value;
    problem.value = sentenceOf(e);
  }
  isBusy.value = false;
}
</script>

<template>
  <form @submit.prevent="enter">
    <label v-if="!invite && !rename" class="labeled">
      Team code
      <span class="field code">
        <input
          v-model="code" name="code" type="text" required autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next"
          aria-describedby="whose-code"
        >
      </span>
      <small id="whose-code">All scouts of a team use the same one. An admin finds it in Setup, under Scouts.</small>
    </label>
    <label class="labeled">
      First name
      <span class="field">
        <input
          v-model="first" name="name" type="text" required maxlength="40" autocomplete="given-name" autocapitalize="words" enterkeyhint="go"
        >
      </span>
    </label>
    <p class="wrong" role="alert">{{ problem }}</p>
    <button type="submit" class="main" :aria-disabled="isBusy">{{ isBusy ? "One moment" : action }}</button>
  </form>
</template>

<style scoped>
form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.code input { font: 700 max(16px, 1.5em)/1.2 var(--display); letter-spacing: .05em; text-transform: uppercase; }
</style>
