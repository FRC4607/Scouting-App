<script setup lang="ts">
// Changes to forms and screens that only this device has, because their editor was closed before the server has got them. They are sent by
// themselves. Until that has worked, every screen but an open form says so, also when this device is no admin any more and nobody finds the
// editor.
import { computed, onUnmounted, ref, shallowRef, watch } from "vue";
import { count, isSame } from "../../shared/text.ts";
import Ask from "../common/Ask.vue";
import { isTyping, restHere, resting } from "../common/rest.ts";
import { attempt } from "../common/said.ts";
import { load } from "../common/status.ts";
import { useWork } from "../common/work.ts";
import { bundle, isAdmin, online } from "../phone/bundle.ts";
import { path } from "../route.ts";
import { Icon } from "../style/icons.ts";
import { empty, leftBehind, sendDrawer, type Drawer } from "./drawer.ts";

const EVERY = 10_000; // ms between two looks
const left = shallowRef<Drawer[]>([]);
/** What somebody else has made is not sent under the name of the one who has this device now. An admin decides about it. */
const isOwn = ({ by }: Drawer) => isAdmin.value && isSame(by, bundle.value!.me.name);

let clock: ReturnType<typeof setTimeout> | undefined, turn = 0;
async function look(): Promise<void> {
  clearTimeout(clock);
  const mine = ++turn, found = await leftBehind().catch(() => []);
  if (!online.value) left.value = found; // at once, because it can take a while until a try has failed
  await Promise.allSettled(found.filter(isOwn).map(send)); // one that does not work must not hold back the others
  const now = await leftBehind().catch(() => []);
  if (mine !== turn) return;
  left.value = now;
  if (isAdmin.value) clock = setTimeout(look, EVERY); // also when there is nothing, because no window hears that another one was closed
}
async function send(drawer: Drawer): Promise<void> {
  await sendDrawer(drawer);
  void load(); // Setup and the tabs of the editor count what is not published
}
const { busy, run } = useWork(); // with what somebody else has left here
/** The button that was pressed is gone after that, so the keyboard goes to the title of the screen, unless somebody types something by then. */
function decide(work: Promise<unknown>): Promise<void> {
  const restNow = restHere();
  return attempt(() => work.then(look)).then(() => { if (!isTyping()) restNow(); });
}

watch([isAdmin, online, path, () => bundle.value?.me.name], look, { immediate: true, flush: "post" });
const listening = new AbortController(), { signal } = listening;
addEventListener("online", () => void look(), { signal });
document.addEventListener("visibilitychange", () => void look(), { signal }); // another window may have been closed
onUnmounted(() => {
  turn++;
  clearTimeout(clock);
  listening.abort();
});

/** On an open form the big buttons need the room, and nobody can do anything about it in the middle of a match. The next screen says it. */
const named = computed(() => (path.value.startsWith("/fill/") ? [] : left.value));
const lines = computed(() => named.value.map(drawer => {
  const { by, title, edits: { length } } = drawer, isOne = length === 1, what = count(length, "change") + " to " + title;
  const isTheirs = isAdmin.value && !isOwn(drawer), only = what + (isOne ? " is" : " are") + " only on ";
  const says = isTheirs ? by + " has left " + what + " on this device." : !isAdmin.value ? only + "it."
    : only + "this device." + (online.value ? "" : isOne ? " It is sent by itself." : " They are sent by themselves.");
  return { drawer, says, them: isOne ? "it" : "them", isTheirs };
}));
/** Whoever was in the editor when the rights have ended finds another screen in its place. A scout with a link to it never had any. */
const wasAdmin = ref(false);
watch(() => bundle.value?.me.admin, now => { wasAdmin.value ||= !!now; }, { immediate: true });
const isOver = computed(() => !isAdmin.value && (named.value.length > 0 || (wasAdmin.value && path.value.startsWith("/edit/"))));
</script>

<template>
  <!-- A screen reader hears only a place it knew before, so this one is always there. -->
  <div class="left" :class="{ quiet: !lines.length && !isOver }" role="status">
    <p v-if="isOver">
      <Icon name="alert" :size="18" /> This device is no admin any more. {{ lines.map(({ says }) => says).join(" ") }}
    </p>
    <div v-for="{ drawer, says, them, isTheirs } in isAdmin ? lines : []" :key="drawer.name" class="keys">
      <p><Icon name="alert" :size="18" /> {{ says }}</p>
      <div v-if="isTheirs" class="keys" :inert="resting">
        <button type="button" class="key" :aria-disabled="busy" @click="run(() => decide(send(drawer)))">
          {{ busy ? "One moment" : "Send " + them }}
        </button>
        <Ask
          :label="'Throw ' + them + ' away'" :yes="'Throw ' + them + ' away'" :no="'Keep ' + them" :work="() => decide(empty(drawer.name))"
        >
          Nobody can bring {{ them }} back.
        </Ask>
      </div>
      <a v-else-if="online" class="link" :href="'/edit/' + drawer.slug" :inert="resting">Open {{ drawer.title }}</a>
    </div>
  </div>
</template>

<style scoped>
.left {
  flex: none; padding: 6px 12px; border-top: var(--edge) solid var(--line); background: var(--panel); font-weight: 600; text-align: center;
}
.quiet { position: absolute; padding: 0; border: 0; }
.keys { align-items: center; justify-content: center; gap: 8px 18px; }
p { min-width: 0; overflow-wrap: anywhere; }
.icon { color: var(--wrong); vertical-align: -3px; }
</style>
