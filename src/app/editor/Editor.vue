<script setup lang="ts">
// Admin mode: one form, one result screen or the look, as people will see it, and everything that can be changed about it.
// This file is the frame: two lines on top, the canvas, and the panel beside it or below it. What is open is in editing.ts.
import { computed, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { titleOf } from "../../shared/doc.ts";
import { previewOf } from "../../shared/preview.ts";
import { questionsIn } from "../../shared/results.ts";
import { nameWindow } from "../common/lookup.ts";
import Sheet from "../common/Sheet.vue";
import { keepFresh, load, now } from "../common/status.ts";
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
import PublishSheet from "./PublishSheet.vue";
import { savingInWords } from "./saving.ts";
import Tabs from "./Tabs.vue";
import WholePanel from "./WholePanel.vue";

const { slug } = defineProps<{ slug: string }>();
keepFresh();

const draft = openDraft(slug), { file, doc, trouble, waiting, refused } = draft;
const editing = useEditing(draft, {
  questions: () => questionsIn([...(bundle.value?.designs ?? []), ...(bundle.value?.away ?? [])]),
  preview: () => {
    const { doc: before, base, versions, asked, saved } = file.value!;
    return previewOf(doc.value!, versions.length ? before : null, base !== null, asked, saved);
  },
});
provide(EDITING, editing);
const { page, openPage, panel, isMenu, item, said, preview, open, close, escape, undo, redo, reveal } = editing;

const title = computed(() => (doc.value ? "Edit " + (titleOf(doc.value) || "without a title") : "Editor"));
nameWindow(() => title.value);

/* ---------- how saving is going ---------- */

const LATELY = 5 * 60_000; // ms
const others = computed(() => (file.value?.edits ?? [])
  .filter(({ by, at }) => by !== bundle.value?.me.name && now.value - Date.parse(at) < LATELY).map(({ by }) => by));
const state = computed(() => savingInWords({
  changes: doc.value ? preview.value.changes.length : 0, isFirst: file.value?.base === null, waiting: waiting.value.length,
  isOnline: online.value, trouble: trouble.value, isRefused: refused.value, others: [...new Set(others.value)],
}));
watch([online, trouble, refused], () => { if (doc.value) said.value = state.value; });
// The next tab shows a dot for this one as soon as its last change has reached the server.
onUnmounted(() => { if (waiting.value.length) void draft.save().then(load, () => {}); });

/* ---------- sheets and keys ---------- */

const sheet = ref<"publish" | "history" | "more" | null>(null), isTrying = ref(false);
function tryIt(isOn: boolean): void {
  openPage.value = page.value?.id ?? null; // the look at the counts is no page of the form
  open(null);
  sheet.value = null;
  isTrying.value = isOn;
  void focusOn(() => document.querySelector(".bar button"));
}

function onKey(event: KeyboardEvent): void {
  const place = event.target as Element, key = event.key.toLowerCase();
  if (document.querySelector("dialog[open]") || place.closest(".confirm")) return; // these have an Escape of their own
  if (key === "escape") escape();
  if (!(event.ctrlKey || event.metaKey) || !["z", "y"].includes(key)) return;
  if (place.matches("input, textarea")) return; // in a box the browser knows better what was typed last
  event.preventDefault();
  if (key === "y" || event.shiftKey) redo(); else undo();
}

/* ---------- the keyboard of a phone ---------- */

/** It lies over the page and does not make it smaller. Only this says what is left to see. */
const view = window.visualViewport!, high = ref(view.height), from = ref(view.offsetTop);
function measure(): void {
  if (view.scale > 1.01) return; // somebody has zoomed in to read, and it is about that now
  high.value = view.height;
  from.value = view.offsetTop;
}
/** What the panel is about stays in sight above it, and in the panel the box in which somebody types. */
watch([high, panel], () => {
  reveal();
  document.querySelector(".panel :focus")?.scrollIntoView({ block: "nearest" });
}, { flush: "post" });

const listening = new AbortController(), { signal } = listening;
onMounted(() => {
  for (const type of ["resize", "scroll"]) view.addEventListener(type, measure, { signal });
  addEventListener("keydown", onKey, { signal });
});
onUnmounted(() => listening.abort());

/** Every item has a panel of its own, so that it begins at its top. */
const panelKey = computed(() => (isMenu.value ? "menu" : item.value?.id ?? "whole"));
</script>

<template>
  <main class="editor" :class="{ open: panel }" :style="{ '--high': high + 'px', '--from': from + 'px' }">
    <Tabs :slug="slug" :is-changed="doc && preview.changes.length > 0" />
    <h1 class="hidden-text">{{ title }}</h1>
    <p v-if="!doc" class="opening" role="status">
      {{ online ? trouble || "Asking the server" : "The editor needs a signal to open." }} {{ waiting.length ? state : "" }}
    </p>
    <template v-else>
      <Bar :state="state" :is-trying="isTrying" @try-it="tryIt" @sheet="sheet = $event" />
      <div class="both">
        <Canvas :key="String(isTrying)" :is-trying="isTrying" />
        <aside v-if="!isTrying" :key="panelKey" class="panel screen-body" aria-label="Settings" tabindex="-1">
          <LookPanel v-if="doc.kind === 'look'" />
          <AddMenu v-else-if="isMenu" />
          <ItemPanel v-else-if="item" />
          <WholePanel v-else />
          <button type="button" class="key close" :class="{ whole: panelKey === 'whole' }" aria-label="Close" title="Close" @click="close">
            <Icon name="x" :size="18" />
          </button>
        </aside>
      </div>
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
.opening { padding: 24px 16px; text-align: center; }
.both { position: relative; flex: 1; min-height: 0; display: flex; }
.both > .canvas { min-width: 0; }

.panel { flex: 0 0 320px; padding: 12px 14px 18px; border-inline-start: var(--edge) solid var(--line); scroll-padding-top: 52px; }
/* The title and the button beside it stay in sight, and the rest scrolls away below them. With the Tab key the button comes last. */
.panel :deep(h2) {
  position: sticky; top: -12px; z-index: 1; display: flex; align-items: center; min-height: 42px; background: var(--panel);
}
.close { position: sticky; top: -14px; z-index: 2; order: -1; align-self: flex-end; margin: -4px -4px -42px; }
@media (min-width: 900px) { .close.whole { display: none; } }

/* On a narrow screen the panel comes up from below, and the two lines on top make room for it. */
@media (max-width: 899.98px) {
  .editor:not(.open) .panel { display: none; }
  .open {
    --half: calc(var(--high) / 2);
    position: fixed; inset: var(--from) 0 auto; height: var(--high);
    padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  }
  .open :is(.top, .bar) { display: none; }
  .open .canvas { padding-bottom: var(--half); scroll-padding-bottom: var(--half); }
  .panel {
    position: absolute; inset: auto 0 0; max-height: var(--half); padding-bottom: max(18px, env(safe-area-inset-bottom));
    border-inline: 0; border-top: 3px solid var(--ink); background: var(--panel);
  }
  .both:has([data-dragged]) .panel { visibility: hidden; } /* all of the canvas is there to drag over */
}
</style>
