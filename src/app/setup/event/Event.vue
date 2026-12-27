<script setup lang="ts">
// Which event is active, and where its teams and matches come from.
import { computed, ref, useTemplateRef, watch } from "vue";
import type { ChangeSettings, LoadEvent } from "../../../shared/api.ts";
import { isOn } from "../../../shared/schedule.ts";
import Ask from "../../common/Ask.vue";
import Confirm from "../../common/Confirm.vue";
import Outcome from "../../common/Outcome.vue";
import { change, now, status } from "../../common/status.ts";
import { ago, dayOf, daysInWords } from "../../common/times.ts";
import { eventKeyIn } from "../../common/typed.ts";
import { focusIfLost, focusOn, useWork, type Feedback } from "../../common/work.ts";
import { isMarked, sizeOf } from "../words.ts";
import { draftOf, newDraft, type Draft } from "./draft.ts";
import TypeEvent from "./TypeEvent.vue";

const PATIENCE = 75_000; // ms; the server itself waits up to a minute for The Blue Alliance

/* ---------- the active event ---------- */

const event = computed(() => status.value!.event);
const canRefresh = computed(() => status.value!.tba && status.value!.loaded);
const { busy, outcome, run, tell } = useWork(useTemplateRef<HTMLElement>("title"));

const refresh = () => run(async () => {
  const { event } = await change("POST", "/api/admin/event", { key: status.value!.event!.key } satisfies LoadEvent, PATIENCE);
  return "Up to date, with " + sizeOf(event!) + ".";
});

/* ---------- another event ---------- */

const FEW = 5; // events in the list before somebody asks for all of them
const others = computed(() => status.value!.events.filter(other => other.key !== event.value?.key));
const isShort = ref(true);
const shown = computed(() => (isShort.value ? others.value.slice(0, FEW) : others.value));

async function use(key: string) {
  const { event } = await change("PUT", "/api/admin/settings", { event: key } satisfies ChangeSettings);
  tell(event!.name + " is active now. Phones with signal switch to it within five minutes.");
}

/* ---------- from The Blue Alliance ---------- */

const key = ref(""), isAsking = ref(false), loaded = ref<Feedback | null>(null);
const input = useTemplateRef<HTMLInputElement>("input");

/** Many paste the whole address. */
function askToLoad() {
  const found = eventKeyIn(key.value);
  isAsking.value = found !== null;
  key.value = found ?? key.value;
  loaded.value = found ? null : { good: false, text: "Type the key of the event first, for example 2027ilch." };
}
async function load() {
  const { event } = await change("POST", "/api/admin/event", { key: key.value } satisfies LoadEvent, PATIENCE);
  key.value = "";
  return event!.name + " is active now, with " + sizeOf(event!) + ".";
}
function answered(said?: string) {
  isAsking.value = false;
  loaded.value = said ? { good: true, text: said } : null;
  void focusIfLost(() => input.value);
}

/* ---------- by hand ---------- */

// A long schedule must not be lost when the phone closes the page, so it is kept until the tab is closed.
// When the browser does not let us store anything, it lasts until the page is closed.
const KEPT = "setup-typed-event"; // when a Draft gets other parts, this needs another name
const draft = ref(readKept());

function readKept(): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEPT) ?? "null");
  } catch {
    return null; // storage is switched off, or something else wrote there
  }
}
watch(draft, now => {
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(now));
  } catch {
    // Switched off or full.
  }
}, { deep: true });

function type(next: Draft) {
  draft.value = next;
  outcome.value = null;
  void focusOn(() => document.getElementById("by-hand"));
}
function stopTyping(said = "") {
  draft.value = null;
  tell(said);
}
</script>

<template>
  <div class="card stack">
    <h3 ref="title" tabindex="-1">
      {{ event ? event.name : "No event is active" }} <span v-if="event && isMarked(event)" class="pill">Practice</span>
    </h3>
    <template v-if="event">
      <p>
        {{ daysInWords(event, now) }}, with {{ sizeOf(event) }}.
        <small class="under">Key {{ event.key }}<template v-if="event.updatedAt">, updated {{ ago(event.updatedAt, now) }}</template></small>
      </p>
      <p v-if="canRefresh && isOn(event, now)">
        <small>While the event goes on, it is refreshed every five minutes.</small>
      </p>
      <div v-if="!draft" class="keys">
        <button v-if="canRefresh" type="button" class="key" :aria-disabled="busy" @click="refresh">
          {{ busy ? "Asking The Blue Alliance" : "Refresh now" }}
        </button>
        <button type="button" class="key" @click="type(draftOf(event))">Change by hand</button>
      </div>
    </template>
    <Outcome :outcome="outcome" />
  </div>

  <div class="card stack">
    <h3>Another event</h3>
    <ul v-if="shown.length" class="rows">
      <li v-for="other in shown" :key="other.key" class="stack">
        <span>
          <b>{{ other.name }}</b> <span v-if="isMarked(other)" class="pill">Practice</span>
          <small class="under">{{ daysInWords(other, now) }}</small>
        </span>
        <Ask
          label="Use this event" :about="other.name" :yes="'Switch to ' + other.name" :no="event ? 'Keep ' + event.name : 'Not now'"
          :work="() => use(other.key)"
        >
          Make {{ other.name }} the active event? Every phone switches to it. Reports that are saved already stay with their event.
        </Ask>
      </li>
    </ul>
    <button v-if="others.length > FEW" type="button" class="link" @click="isShort = !isShort">
      {{ isShort ? "Show all " + others.length : "Show fewer" }}
    </button>

    <p v-if="!status!.tba">
      <small>
        This server has no key for The Blue Alliance, so it cannot load events. Set TBA_KEY on the server, or type teams and matches by hand.
      </small>
    </p>
    <form v-else class="stack load" novalidate @submit.prevent="askToLoad">
      <div>
        <label for="event-key"><b>Load an event from The Blue Alliance</b></label>
        <small id="event-key-help" class="under">Its key is the last part of its address there, such as 2027ilch.</small>
      </div>
      <div v-if="!isAsking" class="keys">
        <span class="field"><input
          id="event-key" ref="input" v-model="key" type="text" maxlength="200" placeholder="Event key" enterkeyhint="go"
          aria-describedby="event-key-help" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
        ></span>
        <button type="submit" class="key">Load</button>
      </div>
      <Confirm v-else :yes="'Load ' + key" no="Not now" :work="load" @close="answered">
        Load {{ key }} and make it the active event? Every phone switches to it.
      </Confirm>
      <Outcome :outcome="loaded" />
    </form>
    <button v-if="!draft" type="button" class="link" @click="type(newDraft(dayOf(new Date(now))))">Type a new event by hand</button>
  </div>

  <TypeEvent v-if="draft" v-model="draft" @close="stopTyping" />
</template>

<style scoped>
.load .field { flex: 3 1 160px; }
.load .key { flex: 1 1 80px; }
</style>
