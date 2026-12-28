<script setup lang="ts">
// Draws one page of a form, to fill it in or to read a saved report. Result screens are drawn in the same way, with tiles in the place of questions.
import { computed, onMounted, onUnmounted, ref, useId, type Component } from "vue";
import { isEmpty } from "../../shared/answers.ts";
import { complete } from "../../shared/form.ts";
import type { Answer, Answers, FormPage, Item } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import { ignoreEcho, ignoreHeldKey } from "../../widgets/tap.ts";
import { Icon } from "../style/icons.ts";
import { bigSpansOf, spansOf } from "./grid.ts";
import Guard from "./Guard.vue";

const { page, answers, readonly = false, wrong = {}, want = [] } = defineProps<{
  page: FormPage;
  answers: Answers;
  readonly?: boolean;
  wrong?: Record<string, string>; // a sentence for every answer that does not fit
  want?: string[]; // required questions that were still empty when the scout wanted to save
}>();
const emit = defineEmits<{ answer: [question: string, value: Answer] }>();
/**
 * over: the editor lays its handles over every question. Then nothing below them can be pressed, and big buttons scroll like any other page.
 * under: what stands in the card of a question below its answer, such as what the scout has said before an admin corrected it.
 */
defineSlots<{ over?(props: { item: Item; n: number }): unknown; under?(props: { item: Item }): unknown }>();

/* ---------- questions ---------- */

// Every widget has a .vue file with the name of its type.
const files = import.meta.glob<Component>(["../../widgets/*.vue", "../../widgets/results/*.vue"], { eager: true, import: "default" });
const drawings = new Map(Object.entries(files).map(([path, drawing]) => [path.slice(path.lastIndexOf("/") + 1, -4), drawing]));

const questions = computed(() =>
  page.items.map(item => {
    const widget = widgets.get(item.type), isTile = !!widget && !widget.on.includes("form");
    return { item: complete(item), widget, drawing: drawings.get(item.type), title: isTile ? { "role": "heading", "aria-level": 2 } : {} };
  }),
);
const start = useId();
const idOf = (item: Item, part: string) => start + "-" + item.id + "-" + part;
const noticeOf = (item: Item) => (Object.hasOwn(wrong, item.id) ? wrong[item.id] : "") || (want.includes(item.id) && isEmpty(answers[item.id]) ? "No answer yet" : "");
/** Below a big button there is no room for a notice, so it takes the place of the help text. */
const withNotice = (item: Item) => (noticeOf(item) ? { ...item, help: noticeOf(item) } : item);

function set(question: string, value: Answer) {
  if (!readonly) emit("answer", question, value);
}

/* ---------- presses ---------- */

const box = ref<HTMLElement>();
// Not in the template: when the clock of the phone is set back, Vue takes an event that one of its listeners has seen for older than
// the button inside and ignores it. The taps of a whole minute could be lost.
onMounted(() => {
  for (const type of ["pointerdown", "click"]) box.value!.addEventListener(type, ignoreEcho, { capture: true });
});

/* ---------- widths ---------- */

const grid = ref<HTMLElement>();
const room = ref(0);
const height = ref(0);
const spans = computed(() => (page.big ? bigSpansOf(page.items, room.value, height.value) : spansOf(page.items, room.value)));

function measure() {
  room.value = grid.value?.clientWidth ?? 0;
  height.value = grid.value?.clientHeight ?? 0;
}
// New widths can change the height of the page. The next frame keeps the observer from watching its own work.
const observer = new ResizeObserver(() => requestAnimationFrame(measure));
onMounted(() => {
  measure(); // before anybody sees the page
  observer.observe(grid.value!);
});
onUnmounted(() => observer.disconnect());
</script>

<template>
  <!-- iPhones only show that a button is pressed when the page listens for touchstart. -->
  <fieldset
    ref="box" class="page" :class="{ big: page.big, covered: !!$slots.over }" :disabled="readonly" :aria-label="page.title"
    @touchstart.passive="() => {}" @keydown.enter="ignoreHeldKey"
  >
    <div ref="grid" class="grid">
      <div
        v-for="({ item, widget, drawing, title }, n) in questions" :key="item.id" class="cell" :class="{ flagged: noticeOf(item) }"
        :data-question="item.id" :style="{ gridColumn: 'span ' + spans[n] }"
      >
        <div class="below" :inert="!!$slots.over">
          <!-- Only a draft can have one, from a newer app or from a file. All others stay on the version before. -->
          <p v-if="!widget" class="question">
            <b class="label">{{ item.label }}</b> This app does not know the type {{ item.type }}. Update the app, or remove this part.
          </p>
          <Guard v-else-if="page.big || widget.bare" :item="item" :answer="answers[item.id]" alone>
            <component
              :is="drawing" :item="withNotice(item)" :big="page.big" :model-value="answers[item.id] ?? null"
              @update:model-value="set(item.id, $event)"
            />
          </Guard>
          <div
            v-else class="question" :class="{ line: widget.line }" role="group"
            :aria-labelledby="idOf(item, 'label')" :aria-describedby="idOf(item, 'about') + ' ' + idOf(item, 'notice')"
          >
            <div class="words">
              <span :id="idOf(item, 'label')" class="label" v-bind="title">{{ item.label }}</span>
              <span :id="idOf(item, 'about')" class="about">
                <small v-if="item.required">Required</small>
                <small v-if="item.help" class="help">{{ item.help }}</small>
              </span>
            </div>
            <Guard :item="item" :answer="answers[item.id]">
              <component
                :is="drawing" class="widget" :item="item" :model-value="answers[item.id] ?? null" @update:model-value="set(item.id, $event)"
              />
            </Guard>
            <p :id="idOf(item, 'notice')" class="notice" role="status">
              <template v-if="noticeOf(item)"><Icon name="alert" :size="18" />{{ noticeOf(item) }}</template>
            </p>
            <slot name="under" :item="item" />
          </div>
        </div>
        <slot name="over" :item="item" :n="n" />
      </div>
    </div>
  </fieldset>
</template>

<style>
/* The big buttons of a counter and of yes or no. The place of each one is a container, so 100cqh is its height.
   Limits and sizes in em grow with the letters of people who set them larger. */

.big-key {
  display: grid; grid-template: "label value" minmax(0, 1fr) "hint value" auto / minmax(0, 1fr) auto; gap: 4px 10px;
  position: relative; width: 100%; height: 100%; padding: 12px 16px 13px;
  border: var(--edge) solid var(--line); border-radius: var(--radius); background: var(--panel); text-align: start;
  cursor: pointer; -webkit-tap-highlight-color: transparent;
}
/* A finger that hits the gap between two buttons means one of them. Each takes half of the 8 px. */
.big-key::after { content: ""; position: absolute; inset: calc(-4px - var(--edge)); }
.big-key[aria-pressed="true"] { background: var(--ink); color: var(--panel); }
.big-key:enabled:active { background: var(--accent); color: var(--on-accent); }
.big-key:is([aria-pressed="true"], :enabled:active) small { color: inherit; }
/* It is at its highest value. It must not flash as if it had counted. */
.big-key:enabled[aria-disabled="true"] { border-style: dashed; background: var(--ground); color: inherit; cursor: default; }

/* Words that are too long are cut, so that the count is always there. */
.big-key-label, .big-key-hint { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; hyphens: auto; }
.big-key-label { grid-area: label; align-self: start; -webkit-line-clamp: 4; font-size: 1.25em; font-weight: 650; line-height: 1.15; }
.big-key-hint { grid-area: hint; align-self: end; -webkit-line-clamp: 3; }
.big-key-value {
  grid-area: value; align-self: end; justify-self: end;
  font: 700 5em/.78 var(--display); font-stretch: 72%; font-variant-numeric: tabular-nums;
}
.big-key-word { font-size: 2.3em; line-height: 1; }
fieldset:disabled .big-key-hint { display: none; }

@container (max-height: 11em) {
  .big-key-label, .big-key-hint { -webkit-line-clamp: 2; }
}
/* Narrow: the count stands below the label. */
@container (max-width: 14em) {
  .big-key { grid-template: "label" minmax(0, 1fr) "value" auto / minmax(0, 1fr); padding-inline: 12px; }
  .big-key-label { -webkit-line-clamp: 3; font-size: 1.1em; }
  .big-key-hint { display: none; }
  .big-key-value { font-size: min(5em, 30cqw); }
  .big-key-word { font-size: min(2.3em, 20cqw); }
}
/* Low: the count stands beside the label. Three lines of the label fit into any height. */
@container (max-height: 7em) or ((max-width: 14em) and (max-height: 9.5em)) {
  .big-key { grid-template: "label value" minmax(0, 1fr) / minmax(0, 1fr) auto; padding: 2px clamp(8px, 5cqw, 14px); }
  .big-key-label { align-self: center; -webkit-line-clamp: 3; font-size: clamp(13px, min(26cqh, 12.5cqw), 1.1em); }
  .big-key-hint { display: none; }
  .big-key-value { align-self: center; font-size: min(2.4em, 76cqh, 26cqw); line-height: 1; }
  .big-key-word { font-size: min(1.8em, 57cqh, 20cqw); }
}
/* Very low: two lines, so that the letters stay large. */
@container (max-height: 3.4em) {
  .big-key-label { -webkit-line-clamp: 2; font-size: clamp(13px, min(38cqh, 12.5cqw), 1.1em); }
}
</style>

<style scoped>
.page { width: 100%; min-width: 0; max-width: var(--wide, var(--form)); margin: 0 auto; padding: 10px; border: 0; } /* results are wider */
.grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 8px; } /* COLUMNS and GAP in grid.ts */
.cell { position: relative; min-width: 0; }
.below { display: contents; } /* it only holds what can be pressed, and takes no part in the layout */
.flagged { outline: 3px solid var(--wrong); border-radius: var(--radius); }

.question {
  display: flex; flex-direction: column; gap: 6px; height: 100%; padding: 8px 10px 10px;
  border: var(--edge) solid var(--line); border-radius: var(--radius); background: var(--panel);
}
.words { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 8px; }
.about { display: contents; }
.label { font-weight: 650; overflow-wrap: anywhere; }
.help { flex-basis: 100%; overflow-wrap: anywhere; }
:where(.widget) { margin-top: auto; } /* side by side they end on one line; a widget may say otherwise */
.notice { display: flex; align-items: center; gap: 6px; color: var(--wrong); font-size: .9em; font-weight: 600; }
.notice:empty { position: absolute; } /* takes no room, but a screen reader only speaks from a place it knew before */

/* Label and answer share one line where there is room. */
.line { flex-flow: row wrap; align-items: center; justify-content: space-between; padding: 8px 10px; }
.line .words { flex: 1 1 130px; }
.line .widget { flex: none; margin: 0; }
.line .notice { flex-basis: 100%; }

/* A page with big buttons fills the place it is given and never scrolls. Two thumbs that slide a little must not zoom it. */
.big { position: relative; flex: 1; height: 100%; max-width: none; overflow: hidden; touch-action: none; }
.big .grid { position: absolute; inset: 10px; grid-auto-rows: minmax(0, 1fr); }
.big .cell { container-type: size; }
/* In the editor a finger scrolls it, the tool bar of the first row has 28 px above it, and what sticks out is not cut. */
.big.covered { overflow: visible; touch-action: auto; }
.big.covered .grid { top: 28px; }
/* In a very low window the whole screen scrolls, see base.css, so the buttons are as high as they have to be. */
@media (max-height: 300px) and (max-width: 560px) {
  .big:not(.covered) { flex: none; touch-action: pan-y; }
  .big:not(.covered) .grid { position: static; grid-auto-rows: 5em; }
}
</style>
