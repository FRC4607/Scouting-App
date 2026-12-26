<script setup lang="ts">
// Admin mode: one form, one result screen or the look, as people will see it, and everything that can be changed about it.
// This file is the frame: two lines on top, the canvas, and the panel beside it or below it. What is open is in editing.ts.
import { computed, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { titleOf } from "../../shared/doc.ts";
import { previewIn } from "../../shared/preview.ts";
import { questionsIn } from "../../shared/results.ts";
import { widgets } from "../../widgets/index.ts";
import { nameWindow } from "../common/lookup.ts";
import Sheet from "../common/Sheet.vue";
import { keepFresh, now } from "../common/status.ts";
import { focusOn } from "../common/work.ts";
import { bundle, online } from "../phone/bundle.ts";
import { Icon } from "../style/icons.ts";
import AddMenu from "./AddMenu.vue";
import Bar from "./Bar.vue";
import Canvas from "./Canvas.vue";
import { openDraft } from "./draft.ts";
import { EDITING, useEditing } from "./editing.ts";
import HistorySheet from "./HistorySheet.vue";
import ItemPanel from "./ItemPanel.vue";
import LookPanel from "./LookPanel.vue";
import { useNarrow } from "./narrow.ts";
import PublishSheet from "./PublishSheet.vue";
import { savingInWords } from "./saving.ts";
import StrangePanel from "./StrangePanel.vue";
import Tabs from "./Tabs.vue";
import WholePanel from "./WholePanel.vue";

const { slug } = defineProps<{ slug: string }>();
keepFresh();

const draft = openDraft(slug, bundle.value!.me.name), { file, doc, trouble, waiting, isKept, refused } = draft;
const editing = useEditing(draft, {
  questions: () => questionsIn([...(bundle.value?.designs ?? []), ...(bundle.value?.away ?? [])]),
  preview: () => previewIn(file.value!, doc.value!),
});
provide(EDITING, editing);
const { page, openPage, panel, isMenu, item, said, preview, open, close, escape, undo, redo } = editing;

const title = computed(() => (doc.value ? "Edit " + (titleOf(doc.value) || "without a title") : "Editor"));
nameWindow(() => title.value);

/** Somebody has published a form meanwhile. A tile can show its new questions now, so the draft of a screen has to know them as well. */
watch(() => bundle.value?.tag, () => { if (doc.value?.kind === "page") draft.load().catch(() => {}); });

/* ---------- how saving is going ---------- */

/** Whoever types has to know when something is not saved. So on a narrow screen the line about it stays in sight while the panel is open. */
const isStuck = computed(() => !online.value || trouble.value !== "" || refused.value > 0);
const { high, from, isTight } = useNarrow(editing, isStuck);

const LATELY = 5 * 60_000; // ms
const others = computed(() => (file.value?.edits ?? [])
  .filter(({ by, at }) => by !== bundle.value?.me.name && now.value - Date.parse(at) < LATELY).map(({ by }) => by));
const state = computed(() => savingInWords({
  changes: doc.value ? preview.value.changes.length : 0, isFirst: file.value?.base === null, waiting: waiting.value.length,
  isKept: isKept.value, isOnline: online.value, trouble: trouble.value, refused: refused.value, others: [...new Set(others.value)],
}));
watch([online, trouble, refused], () => { if (doc.value) said.value = state.value; });

/* ---------- sheets and keys ---------- */

const sheet = ref<"publish" | "history" | "more" | null>(null), isTrying = ref(false);
function tryIt(isOn: boolean): void {
  openPage.value = page.value?.id ?? null; // the look at the counts is no page of the form
  open(null);
  sheet.value = null;
  isTrying.value = isOn;
  void focusOn(() => document.querySelector(".bar button"));
}

/** With these keys Chrome on Windows picks from a closed list, and each press would be a change. So they open it, and Enter picks. */
const PICKS = /^(arrow.*|home|end|page.*|\S)$/;
function onKey(event: KeyboardEvent): void {
  const place = event.target as Element, key = event.key.toLowerCase();
  if (document.querySelector("dialog[open]") || place.closest(".confirm")) return; // these have an Escape of their own
  if (key === "escape") escape();
  if (place.matches(".panel select") && PICKS.test(key) && !event.ctrlKey && !event.metaKey && "showPicker" in place) {
    event.preventDefault();
    (place as HTMLSelectElement).showPicker();
  }
  if (isTrying.value || !(event.ctrlKey || event.metaKey) || !["z", "y"].includes(key)) return;
  if (place.matches("input, textarea")) return; // in a box the browser knows better what was typed last
  event.preventDefault();
  if (key === "y" || event.shiftKey) redo(); else undo();
}
onMounted(() => addEventListener("keydown", onKey));
onUnmounted(() => removeEventListener("keydown", onKey));

/** Every item has a panel of its own, so that it begins at its top. */
const panelKey = computed(() => (isMenu.value ? "menu" : item.value?.id ?? "whole"));
</script>

<template>
  <main class="editor" :class="{ open: panel }" :style="{ '--high': high + 'px', '--from': from + 'px' }">
    <Tabs :slug="slug" :is-changed="doc && preview.changes.length > 0" />
    <h1 class="hidden-text" tabindex="-1">{{ title }}</h1>
    <Bar :class="{ stuck: isStuck }" :state="state" :is-trying="isTrying" @try-it="tryIt" @sheet="sheet = $event" />
    <div class="both">
      <p v-if="!doc" class="canvas opening" role="status">
        {{ online ? trouble || "Asking the server" : "The editor needs a signal to open." }} {{ waiting.length ? state : "" }}
      </p>
      <Canvas v-else :key="String(isTrying)" :is-trying="isTrying" />
      <aside v-if="!isTrying" :key="panelKey" class="panel" :class="{ tight: isTight }" aria-label="Settings" tabindex="-1">
        <template v-if="doc">
          <LookPanel v-if="doc.kind === 'look'" />
          <AddMenu v-else-if="isMenu" />
          <StrangePanel v-else-if="item && !widgets.has(item.type)" />
          <ItemPanel v-else-if="item" />
          <WholePanel v-else />
          <button type="button" class="key close" :class="{ whole: panelKey === 'whole' }" @click="close">
            <span class="narrow">Done</span><span class="wide"><Icon name="x" :size="18" /><span class="hidden-text">Close</span></span>
          </button>
        </template>
      </aside>
    </div>
    <template v-if="doc">
      <PublishSheet v-if="sheet === 'publish'" @close="sheet = null" />
      <HistorySheet v-if="sheet === 'history'" @close="sheet = null" />
      <Sheet v-if="sheet === 'more'" title="More" @close="sheet = null">
        <button v-if="doc.kind === 'form'" type="button" class="key" @click="tryIt(true)"><Icon name="eye" />Try it</button>
        <button type="button" class="key" @click="sheet = 'history'"><Icon name="history" />History</button>
      </Sheet>
    </template>
    <p class="hidden-text" role="status">{{ said }}</p>
  </main>
</template>

<style scoped>
.editor { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--panel); }
.both { position: relative; flex: 1; min-height: 0; display: flex; background: color-mix(in srgb, var(--ink) 8%, var(--panel)); }
.both > .canvas { min-width: 0; }
/* The next form is mostly there before anybody could read this. */
.opening { flex: 1; padding: 24px 16px; text-align: center; animation: appear .2s .5s both; }
@keyframes appear { from { opacity: 0; } }

/* The title and the button beside it stay where they are, and the rest scrolls below them. With the Tab key the button comes last. */
.panel {
  position: relative; flex: 0 0 320px; display: flex; flex-direction: column; border-inline-start: var(--edge) solid var(--line);
  background: var(--panel);
}
.panel > :deep(h2) { flex: none; display: flex; align-items: center; min-height: 60px; padding: 7px 66px 7px 14px; }
.panel > :deep(.screen-body) { padding: 3px 14px 18px; }
.panel > :deep(.screen-body > *) { flex: none; }
.close { position: absolute; top: 7px; right: 14px; }
.tight { overflow-y: auto; }
.tight > :deep(.screen-body) { flex: none; overflow: visible; }
@media (min-width: 900px) {
  .narrow, .close.whole { display: none; }
  .panel:has(> .whole) > :deep(h2) { padding-inline-end: 14px; }
}

/* On a narrow screen the panel comes up from below, and the two lines on top make room for it. */
@media (max-width: 899.98px) {
  .wide, .editor:not(.open) .panel { display: none; }
  .open {
    --half: calc(var(--high) / 2);
    position: fixed; inset: var(--from) 0 auto; height: var(--high);
    padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  }
  .open :is(.top, .bar:not(.stuck)), .open .bar :deep(:is(b, .buttons)) { display: none; }
  .open .bar { min-height: 0; }
  .open .canvas { padding-bottom: var(--half); scroll-padding-bottom: var(--half); }
  .panel > :deep(h2) { padding-inline-end: calc(45px + 2em); } /* a word is wider than a sign, and grows with the letters */
  .panel {
    position: absolute; inset: auto 0 0; max-height: var(--half); padding-bottom: env(safe-area-inset-bottom);
    border-inline: 0; border-top: 3px solid var(--ink);
  }
  .both:has([data-dragged]) .panel { visibility: hidden; } /* all of the canvas is there to drag over */
}
/* Somebody has made the page four times as large. The two lines on top scroll away with all the rest, or nothing of the form would be left. */
@media (max-width: 899.98px) and (max-height: 300px) {
  .editor:not(.open) { overflow-y: auto; }
  .editor:not(.open) .both { flex: none; }
  .editor:not(.open) .canvas { overflow: visible; }
}
</style>
