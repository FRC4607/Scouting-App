<script setup lang="ts">
// The first screen on a new phone, and the one a personal link for admins leads to.
import { computed, onUnmounted, ref } from "vue";
import JoinForm from "../common/JoinForm.vue";
import { isApple, points } from "../common/readiness.ts";
import ReadyList from "../common/ReadyList.vue";
import { rest } from "../common/rest.ts";
import ScreenHead from "../common/ScreenHead.vue";
import { bundle, isAdmin, ready, session } from "../phone/bundle.ts";
import { path } from "../route.ts";
import { Icon } from "../style/icons.ts";

const emit = defineEmits<{ done: [] }>();

/* ---------- the link of an admin ---------- */

// The secret stands after the #, because browsers never send that part. Take it out of the address at once so it does not stay in history.
const secret = ref("");
function readHash() {
  if (location.pathname !== "/open") return;
  if (location.hash) {
    secret.value = location.hash.slice(1);
    history.replaceState(history.state, "", "/open");
  }
}
readHash();
addEventListener("hashchange", readHash);
onUnmounted(() => removeEventListener("hashchange", readHash));

const invite = computed(() => (path.value === "/open" ? secret.value : null));

/* ---------- one step after the other ---------- */

const hasJoined = ref(false);
const staysHere = ref(false); // somebody with an iPhone wants to use the browser all the same

const step = computed(() => {
  if (hasJoined.value || (session.value === "ready" && invite.value === null)) return "ready";
  if (invite.value !== null) return invite.value ? "link" : "half a link";
  return isApple && !ready.value.installed && !staysHere.value ? "home screen" : "code";
});
const titles = computed(() => ({
  "ready": "Hi, " + bundle.value?.me.name,
  "link": "You are an admin",
  "half a link": "This link is not complete",
  "home screen": "Put the app on the home screen",
  "code": "Join your team",
}));

function joined() {
  hasJoined.value = true;
  history.replaceState(null, "", "/"); // or Back would lead to the secret of the link, and to its form once more
  void rest();
}
</script>

<template>
  <ScreenHead class="head" :title="titles[step]" no-chip />
  <main class="screen-body">
    <section v-if="step === 'ready'" class="card" aria-label="Ready for no signal">
      <h2>Ready for no signal</h2>
      <ReadyList :points="points" />
      <button type="button" class="main" @click="emit('done')">{{ isAdmin ? "Go to Setup" : "Start scouting" }}</button>
    </section>

    <section v-else-if="step === 'home screen'" class="card">
      <p>The app on the home screen has a storage of its own, so join there and not here in the browser.</p>
      <ol>
        <li>Tap the Share button <Icon name="send" :size="18" /> of the browser. When you do not see it, tap the three dots first.</li>
        <li>Tap Add to Home Screen, and then Add.</li>
        <li>Close the browser, open the app from the home screen and join.</li>
      </ol>
      <button type="button" class="link" @click="staysHere = true">Join in the browser instead</button>
    </section>

    <section v-else-if="step === 'half a link'" class="card">
      <p>A part of it is missing. Copy the whole link and open it again, or ask an admin for a new one.</p>
      <p><a class="link" href="/">Go to Scout</a></p>
    </section>

    <section v-else class="card">
      <template v-if="step === 'link'">
        <p>This link works once and makes this device an admin device.</p>
        <p v-if="isApple && !ready.installed">
          The app on the home screen signs in by itself. To be an admin there, copy this link and paste it there instead of the team code.
        </p>
      </template>
      <JoinForm :invite="invite ?? ''" :name="bundle?.me.name" action="Join" @joined="joined" />
    </section>
  </main>
</template>

<style scoped>
.head { max-width: 480px; }
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; flex: none; width: min(460px, 100% - 20px); margin: 8px auto 14px; }
ol { display: grid; gap: 8px; padding-inline-start: 1.4em; list-style: decimal; }
ol .icon { vertical-align: -.2em; }
button.link { justify-self: center; }
</style>
