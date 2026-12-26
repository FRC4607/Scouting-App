<script setup lang="ts">
// The frame of the app: the screen that belongs to the address, in the look of the team, and the bar with all screens below it.
import { computed, ref, watch, type Component } from "vue";
import { look } from "./common/lookup.ts";
import { openAgain } from "./common/reports.ts";
import { rest, resting } from "./common/rest.ts";
import { hushOthers, said } from "./common/said.ts";
import { clockOf } from "./common/times.ts";
import Editor from "./editor/Editor.vue";
import LeftBehind from "./editor/LeftBehind.vue";
import Fill from "./fill/Fill.vue";
import Guide from "./guide/Guide.vue";
import Join from "./join/Join.vue";
import Mine from "./mine/Mine.vue";
import { bundle, giveBack, isAdmin, session } from "./phone/bundle.ts";
import { waiting } from "./phone/queue.ts";
import Pits from "./pits/Pits.vue";
import Print from "./print/Print.vue";
import Report from "./reports/Report.vue";
import Reports from "./reports/Reports.vue";
import Results from "./results/Results.vue";
import { go, path } from "./route.ts";
import Scout from "./scout/Scout.vue";
import Setup from "./setup/Setup.vue";
import { Icon, type IconName } from "./style/icons.ts";
import { wear } from "./style/look.ts";
import Mark from "./style/Mark.vue";

watch(look, now => { if (now) wear(now); }, { immediate: true });

/** A shared tablet that is an admin for a while says so on every screen, because the next one who takes it is most likely none. */
const lentUntil = computed(() => (isAdmin.value ? bundle.value!.me.adminUntil : null));
/** An open form stays open. The button for this is right below the one for its next page, and a match does not wait. */
const endLent = () => giveBack().then(() => { if (!path.value.startsWith("/fill/")) go("/"); });

/* ---------- start ---------- */

const isLoading = ref(true); // what is on this phone is still being read
const isNew = ref(false); // somebody has just joined and first sees what the phone needs to work without signal

watch(session, async now => {
  if (now === "join") isNew.value = true;
  if (now === "loading" || !isLoading.value) return;
  await openAgain();
  isLoading.value = false;
}, { immediate: true });

function start() {
  isNew.value = false;
  go(isAdmin.value ? "/setup" : "/");
}

// Reading takes a moment, or up to a minute after a crash, because the browser keeps the storage locked until the old window is really gone.
const PATIENCE = 4000; // ms until somebody wonders whether the app works
const isSlow = ref(false);
setTimeout(() => { isSlow.value = true; }, PATIENCE);

/* ---------- screens ---------- */

interface Found {
  screen: Component;
  props?: Record<string, string>;
  place: "bar" | "whole" | "paper"; // with the bar at the bottom, without it, or outside the frame of a phone
}
/** Any other address leads to the Scout screen. */
const found = computed((): Found => {
  const [name, which = "", about = ""] = path.value.split("/").filter(Boolean);
  if (name === "fill" && which) return { screen: Fill, props: { id: which }, place: "whole" };
  if (name === "pits") return { screen: Pits, props: { slug: which }, place: "bar" };
  if (name === "results") return { screen: Results, props: { slug: which, team: about }, place: "bar" };
  if (name === "mine") return { screen: Mine, place: "bar" };
  if (name === "guide") return { screen: Guide, place: "bar" };
  if (name === "setup" && isAdmin.value) return { screen: Setup, place: "bar" };
  if (name === "reports" && isAdmin.value) return which ? { screen: Report, props: { id: which }, place: "bar" } : { screen: Reports, place: "bar" };
  if (name === "edit" && which && isAdmin.value) return { screen: Editor, props: { slug: which }, place: "whole" };
  if (name === "print" && which) return { screen: Print, props: { slug: which }, place: "paper" };
  return { screen: Scout, place: "bar" };
});
const isJoining = computed(() => isNew.value || path.value === "/open");

/** Different for every screen. While it stays the same, the screen stays as it is. */
const shown = computed(() => (isLoading.value ? "" : isJoining.value ? "/join" : path.value));

watch(shown, (_, before) => {
  hushOthers();
  if (before) void rest();
});

/* ---------- the bar ---------- */

const items = computed(() => {
  const all: [address: string, words: string, icon: IconName][] = [
    ["/", "Scout", "pencil"], ["/pits", "Pits", "camera"], ["/results", "Results", "bars"], ["/mine", "My reports", "list"],
  ];
  if (isAdmin.value) all.push(["/setup", "Setup", "toggle"]);
  return all;
});
/** The reports of everybody and the guide are parts of Setup. */
const isHere = (address: string) => (address === "/" ? path.value === "/" : path.value.replace(/^\/(reports|guide)/, "/setup").startsWith(address));
</script>

<template>
  <div v-if="isLoading" class="opening" role="status">
    <Mark :size="72" />
    <p v-if="isSlow">
      The storage of this phone is not open yet. After a crash that can take a minute.
      If it takes longer, close the app completely and open it again.
    </p>
    <span v-else class="hidden-text">The app is opening</span>
  </div>
  <component :is="found.screen" v-else-if="!isJoining && found.place === 'paper'" v-bind="found.props" />
  <div v-else class="screen">
    <div class="rests" :inert="resting">
      <Join v-if="isJoining" @done="start" />
      <component :is="found.screen" v-else :key="path" v-bind="found.props" />
    </div>
    <!-- It never rests, because a screen reader hears nothing from a place that does. And it hears only a place it knew before. -->
    <div class="said" :class="{ quiet: !said, problem: said?.isProblem }">
      <p role="status">{{ said?.isProblem ? "" : said?.text }}</p>
      <p role="alert">{{ said?.isProblem ? said.text : "" }}</p>
    </div>
    <LeftBehind v-if="!isJoining" />
    <p v-if="lentUntil && !isJoining" class="lent" :inert="resting">
      Admin until {{ clockOf(new Date(lentUntil)) }}
      <button type="button" class="link" @click="endLent">End it now</button>
    </p>
    <nav v-if="!isJoining && found.place === 'bar'" class="bar" aria-label="Screens" :inert="resting">
      <div class="items">
        <a v-for="[address, words, icon] in items" :key="address" :href="address" :aria-current="isHere(address) ? 'page' : undefined">
          <Icon :name="icon" :size="22" />
          <span>{{ words }}</span>
          <b v-if="address === '/mine' && waiting">{{ waiting }}<span class="hidden-text"> waiting</span></b>
        </a>
      </div>
    </nav>
  </div>
</template>

<style>
/* A title only holds the place for the keyboard after a change of screen. Nothing happens there when somebody presses a key. */
h1:focus, dialog h2:focus { outline: 0; }
</style>

<style scoped>
.opening {
  display: grid; align-content: center; justify-items: center; gap: 16px; height: 100dvh; padding: 24px; animation: appear .3s .3s both;
}
.opening p { max-width: 34ch; text-align: center; }
@keyframes appear { from { opacity: 0; } }

.rests { display: contents; }
.said { flex: none; padding: 10px 14px; background: var(--ink); color: var(--panel); font-weight: 600; text-align: center; }
.quiet { position: absolute; padding: 0; }
.problem { background: var(--red); color: #fff; }
/* Where the whole screen scrolls, see base.css, it stays in sight, because it is about what was pressed just now. */
@media (max-height: 300px) and (max-width: 560px) { .said:not(.quiet) { position: sticky; bottom: 0; z-index: 4; } }

.lent {
  flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0 12px; padding: 0 12px;
  border-top: var(--edge) solid var(--line); background: var(--accent); color: var(--on-accent); font-weight: 600;
}

.bar { flex: none; background: var(--panel); border-top: var(--edge) solid var(--line); }
.items { display: flex; max-width: 640px; margin-inline: auto; }
/* On a narrow phone very large letters stop growing here, or five names have no room. */
.bar a {
  position: relative; flex: 1 1 0; display: grid; align-content: center; justify-items: center; gap: 1px; min-width: 0; min-height: 56px;
  color: var(--soft); font-size: clamp(13px, 4vw, .8em); font-weight: 600; line-height: 1.15; text-align: center; text-decoration: none;
}
.bar [aria-current] { color: var(--ink); box-shadow: inset 0 4px 0 var(--accent), inset 0 6px 0 var(--ink); }
.bar a:focus-visible { outline-offset: -4px; }
.bar b {
  position: absolute; top: 5px; left: calc(50% + 7px); min-width: 20px; height: 20px; padding: 0 5px; border-radius: 99px;
  background: var(--red); color: #fff; font-size: 13px; line-height: 20px;
}
</style>
