<script setup lang="ts">
// All reports of an event, for admins: to find a wrong one, to see which ones need a look, and to move those that lie in the wrong event.
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { cell } from "../../shared/answers.ts";
import type { ReportLine } from "../../shared/api.ts";
import { matchName, seatName, sideOf, straysFrom } from "../../shared/schedule.ts";
import { count, list } from "../../shared/text.ts";
import Ask from "../common/Ask.vue";
import { noEvent, teamName, titleOf } from "../common/lookup.ts";
import { rest, restHere } from "../common/rest.ts";
import { say, sentenceOf } from "../common/said.ts";
import ScreenHead from "../common/ScreenHead.vue";
import { keepFresh, now, status } from "../common/status.ts";
import { moment } from "../common/times.ts";
import { focusOn, tryAgain } from "../common/work.ts";
import { call } from "../phone/api.ts";
import { bundle, matchForm } from "../phone/bundle.ts";
import { refreshResults, results } from "../results/data.ts";
import { path } from "../route.ts";
import { Icon } from "../style/icons.ts";
import { done, newFix, sendFix } from "./correct.ts";
import { isMeant, marksOf, needsLook, type NamedLine } from "./lines.ts";
import { view } from "./view.ts";

/* ---------- which event ---------- */

const active = computed(() => bundle.value?.event ?? null);
const others = computed(() => status.value?.events.filter(({ key }) => key !== active.value?.key) ?? []);
const event = computed(() => view.event || active.value?.key || "");

const trouble = ref(""); // why there is nothing newer
async function load() {
  const from = event.value, asked = performance.now();
  if (!from) return;
  void refreshResults(); // the answers in the lines
  /** A late answer never puts older lines over newer ones, and says nothing about another event. */
  const isNews = () => from === event.value && asked > view.asked;
  try {
    const { reply } = await call<ReportLine[]>("GET", "/api/admin/reports?event=" + encodeURIComponent(from));
    if (!isNews()) return;
    Object.assign(view, { lines: reply, from, asked });
    trouble.value = "";
  } catch (e) {
    if (isNews()) trouble.value = sentenceOf(e);
  }
}
keepFresh();
watch([event, status, done], load, { immediate: true }); // with every look at the setup, too

/* ---------- which reports ---------- */

const FIRST = 50; // lines; a phone needs seconds to draw 500 of them
const PICKS: [only: typeof view.only, words: string, is: (line: ReportLine) => boolean][] = [
  ["look", "Needs a look", needsLook], ["out", "Left out", line => !line.counted],
];
// Setup has counted those that need a look, or those in another event. Whoever comes back from a report has picked something since.
const wanted = view.opened ? "" : location.hash.slice(1);
if (wanted === "look") view.only = wanted;
else if (wanted && wanted !== active.value?.key) view.event = wanted;

const lines = computed(() => {
  const forms = [...(bundle.value?.designs ?? []), ...(bundle.value?.away ?? [])], all = view.from === event.value ? view.lines : [];
  const titles = new Map(forms.map(form => [form.id, titleOf(form)]));
  return all.map((line): NamedLine => ({ ...line, name: teamName(line.team), title: titles.get(line.form) ?? "Unknown form" }));
});
const found = computed(() => {
  const is = PICKS.find(([only]) => only === view.only)?.[2] ?? (() => true);
  return lines.value.filter(line => is(line) && isMeant(line, view.typed));
});
const shown = computed(() => (view.isWhole ? found.value : found.value.slice(0, FIRST)));
const says = computed(() => {
  if (view.from !== event.value) return trouble.value ? "" : "Asking the server";
  if (!lines.value.length) return "There are no reports in this event yet.";
  if (!found.value.length) return view.typed.trim() ? "Nothing fits." : "There is none any more.";
  return (found.value.length < lines.value.length ? found.value.length + " of " : "") + count(lines.value.length, "report");
});

/** The first answers of a report, so that a wrong number is seen at once. Only what counts in the active event is on this device. */
const rows = computed(() => new Map(results.value.rows.map(row => [row.id, row])));
function answersOf({ id, form, outcome }: ReportLine): { label: string; says: string }[] {
  const row = outcome === "played" && rows.value.get(id);
  const first = results.value.questions.filter(q => q.form === form && ["number", "yesno", "choice"].includes(q.kind)).slice(0, 3);
  return row ? first.map(q => ({ label: q.label, says: cell(row.answers[q.id], q) })) : [];
}

/** A button that finds nothing any more goes away as soon as it is let go, and the keyboard goes to the title then. */
function pick(only: typeof view.only) {
  view.only = view.only === only ? "" : only;
  void focusOn(() => (document.activeElement === document.body ? document.querySelector("h1") : null));
}

/** With a finger the key for searching closes the keyboard, which lies over what was found. */
function closeKeyboard(event: KeyboardEvent) {
  if (matchMedia("(pointer: coarse)").matches) (event.target as HTMLElement).blur();
}

/** The button goes away with the tap, so the keyboard goes on at the first line that was not there before. */
function showAll() {
  view.isWhole = true;
  void focusOn(() => body.value!.querySelectorAll<HTMLElement>("li a")[FIRST]);
}

/* ---------- the way back from a report ---------- */

const body = useTemplateRef<HTMLElement>("body");
onMounted(() => {
  body.value!.scrollTop = view.top;
  if (view.opened) void rest(() => body.value!.querySelector<HTMLElement>("a[href='" + view.opened + "']") ?? document.querySelector("h1"));
});
onBeforeUnmount(() => {
  if (path.value.startsWith("/reports/")) Object.assign(view, { top: body.value!.scrollTop, opened: path.value });
});

/* ---------- the wrong event ---------- */

/**
 * Saved since the active event has begun, and yet in another one: nobody had chosen the event in the morning. They are the newest ones. The
 * server has the same rule for Setup, see countStrays() in src/server/db/reports.ts.
 */
const strays = computed(() => {
  const now = active.value, hasMatches = now?.matches.length || results.value.rows.some(({ match }) => match);
  if (!now || now.practice || now.key === event.value) return [];
  return found.value.filter(({ savedAt, match }) => (hasMatches || !match) && Date.parse(savedAt) >= straysFrom(now, match !== null));
});
async function move() {
  const { key, name } = active.value!, those = strays.value, restNow = restHere();
  try {
    for (const { id, savedIn } of those) await sendFix(newFix(id, "event", key, savedIn));
  } finally {
    await load(); // when the signal was lost halfway, the rest is still offered
  }
  say(count(those.length, "report is", "reports are") + " in " + name + " now.");
  restNow();
}
</script>

<template>
  <ScreenHead title="Reports" no-chip />
  <main ref="body" class="screen-body">
    <p v-if="!active" class="parts">{{ noEvent }}</p>
    <div v-else class="stack parts">
      <div class="top">
        <label class="labeled">
          Event
          <span class="field">
            <select v-model="view.event">
              <option value="">{{ active.name }}</option>
              <option v-for="{ key, name } in others" :key="key" :value="key">{{ name }}</option>
            </select>
          </span>
        </label>
        <label class="labeled">
          Find
          <span class="field">
            <input
              v-model="view.typed" type="search" placeholder="Team, scout or match" autocomplete="off" enterkeyhint="search"
              @keydown.enter="closeKeyboard"
            >
          </span>
        </label>
        <div class="keys">
          <template v-for="[only, words, is] in PICKS" :key="only">
            <button
              v-if="lines.some(is) || view.only === only" type="button" class="key" :aria-pressed="view.only === only"
              @click="pick(only)"
            >
              {{ words }} ({{ lines.filter(is).length }})
            </button>
          </template>
        </div>
      </div>

      <section v-if="strays.length" class="card stack" aria-label="In the wrong event">
        <p>
          {{ count(strays.length, "of these reports was", "of these reports were") }} saved after {{ active.name }} had begun,
          but in {{ others.find(({ key }) => key === event)?.name }}.
        </p>
        <Ask :label="'Move to ' + active.name" :yes="'Move ' + count(strays.length, 'report')" no="Leave it so" :work="move">
          Move {{ count(strays.length, "report") }} to {{ active.name }}, to count there? Saved by
          {{ list([...new Set(strays.map(({ scout }) => scout))]) }}, the first one {{ moment(strays.at(-1)!.savedAt, now) }}.
        </Ask>
      </section>

      <div v-if="trouble" class="keys">
        <p>{{ trouble }}</p>
        <button type="button" class="key" @click="tryAgain(load)">Try again</button>
      </div>
      <p role="status">{{ says }}</p>
      <ul v-if="shown.length" class="card rows">
        <li v-for="line in shown" :key="line.id">
          <a :href="'/reports/' + line.id">
            <span class="what">
              <b>{{ line.match ? matchName(line.match, true) : line.title }}</b>
              <span v-if="line.seat" class="pill" :class="sideOf(line.seat)">{{ seatName(line.seat) }}</span>
              <span v-if="line.team">{{ line.team }}</span>
              <span class="name">
                {{ [line.name, line.match && line.form !== matchForm?.id && line.title].filter(Boolean).join(", ") }}
              </span>
            </span>
            <span class="who">{{ line.scout }} <small>{{ moment(line.savedAt, now) }}</small></span>
            <small class="answers">
              <span v-for="({ label, says }, n) in answersOf(line)" :key="n">{{ label }} <b>{{ says }}</b></span>
            </small>
            <small class="marks"><Icon v-if="needsLook(line)" name="alert" :size="16" /><span>{{ marksOf(line, lines) }}</span></small>
          </a>
        </li>
      </ul>
      <button v-if="shown.length < found.length" type="button" class="link" @click="showAll">Show all {{ found.length }}</button>
    </div>
  </main>
</template>

<style scoped>
.parts { width: 100%; max-width: var(--screen); margin-inline: auto; padding: 4px 10px 14px; }
.top { display: flex; flex-wrap: wrap; align-items: end; gap: 8px 12px; }
.top .labeled { flex: 1 1 200px; min-width: 0; }
.keys:empty { display: none; }
.link { justify-self: start; }

.rows { padding: 0 12px; }
.rows > li { padding: 0; }
a { display: flex; flex-wrap: wrap; align-items: center; gap: 0 14px; min-height: 48px; padding: 7px 0; text-decoration: none; }
.what { flex: 1 1 250px; display: flex; flex-wrap: wrap; align-items: center; gap: 0 7px; min-width: 0; white-space: nowrap; }
.what b { flex: none; min-width: 2.2em; } /* so that the seats stand below each other */
.name { flex: 1 1 60px; min-width: 0; contain: inline-size; overflow: hidden; text-overflow: ellipsis; }
.who { flex: 1 1 210px; min-width: 0; }
.answers { flex: 2 1 420px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 10px; }
.answers b { color: var(--ink); }
.marks { flex: 1 1 100%; min-width: 0; display: flex; align-items: center; gap: 5px; color: var(--ink); font-weight: 600; }
.marks .icon { flex: none; color: var(--wrong); }
@media (max-width: 639px) { .answers { display: none; } } /* a line on a phone is full already */
</style>
