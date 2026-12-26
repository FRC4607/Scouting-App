<script setup lang="ts">
// What the editor lays over an item. A tap picks it, and the picked one has its tools above it: a handle to drag it, up, down, copy and
// remove. Below it stands a plus for a new one.
import { computed, inject, onMounted, onUnmounted, onUpdated, ref } from "vue";
import { partIn } from "../../shared/draft.ts";
import type { Item } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import { focusOn } from "../common/work.ts";
import { Icon, type IconName } from "../style/icons.ts";
import { drag } from "./drag.ts";
import { EDITING } from "./editing.ts";
import { canTake, copy, moveBy, placeFor } from "./parts.ts";
import { takeOff } from "./takeOff.ts";

const { item } = defineProps<{ item: Item }>(); // as it is drawn: with words also when nobody has typed any
const editing = inject(EDITING)!, { draft: { doc }, picked, page, said, pick, open, make } = editing;

const here = computed(() => partIn(doc.value!, item.id)!), real = computed(() => here.value.part as Item);
const isPicked = computed(() => picked.value === item.id), isLow = computed(() => widgets.get(item.type)?.bare);
/** Eight big buttons are the most that fit on a page. */
const isFull = computed(() => !!page.value && !canTake(page.value, [real.value.type]));

/* ---------- what the tools do ---------- */

interface Tool {
  icon: IconName;
  words: string;
  isOff?: boolean;
  act(event: MouseEvent): void;
}
const tools = computed((): Tool[] => [
  { icon: "up", words: "Move up", isOff: !here.value.at, act: event => move(-1, event) },
  { icon: "down", words: "Move down", isOff: here.value.at === here.value.parts.length - 1, act: event => move(1, event) },
  { icon: "copy", words: "Copy", isOff: isFull.value, act: () => make(copy(doc.value!, item.id), item.label + " is copied") },
  { icon: "archive", words: "Remove", act: event => takeOff(editing, item.id, item.label, event) },
]);

const sayPlace = () => { said.value = item.label + " is now " + (here.value.at + 1) + " of " + here.value.parts.length; };
/** The browser lets go of the button when its item is put somewhere else, so it gets the keyboard back. */
function move(by: 1 | -1, { currentTarget: button }: MouseEvent): void {
  make({ edits: moveBy(doc.value!, item.id, by), id: item.id }, "");
  sayPlace();
  void focusOn(() => button as HTMLElement);
}
function grab(event: PointerEvent): void {
  const cell = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-question]")!;
  drag(event, cell, cell.closest<HTMLElement>(".canvas")!, after => {
    const { home, after: before } = here.value;
    make({ edits: after === before ? [] : [{ do: "move", part: item.id, home, after }], id: item.id }, "");
    sayPlace();
  });
}

/** This button lies over the tile, so a table on it would never hear of a wheel. */
function turnWheel({ currentTarget, deltaX }: WheelEvent): void {
  (currentTarget as HTMLElement).closest("[data-question]")!.querySelector(".sideways")?.scrollBy(deltaX, 0);
}

/* ---------- where the tools stand ---------- */

const WIDE = 220; // px, all five of them
const root = ref<HTMLElement>(), isAtStart = ref(false);
/** They end where the item ends, or begin where it begins when there is no room for that. */
function place(): void {
  const { offsetLeft, offsetWidth } = root.value!.closest<HTMLElement>("[data-question]")!;
  isAtStart.value = offsetLeft + offsetWidth < WIDE;
}
const sizes = new ResizeObserver(place); // somebody turns the phone, or looks at a tablet as at a phone, and nothing is drawn anew
onMounted(() => sizes.observe(root.value!.closest("[data-question]")!));
onUpdated(place);
onUnmounted(() => sizes.disconnect());
</script>

<template>
  <div ref="root" :class="{ picked: isPicked, nameless: page && !real.label, low: isLow }">
    <button
      :id="'item-' + item.id" type="button" class="hit"
      :aria-label="'Edit ' + item.label + ', ' + (widgets.get(real.type)?.name ?? real.type)" :aria-current="isPicked || undefined"
      @click="pick(item.id, $event.detail === 0)"
      @pointerdown="$event.pointerType === 'mouse' && grab($event)" @wheel.passive="turnWheel"
    />
    <template v-if="isPicked">
      <div class="tools" :class="{ start: isAtStart }" role="group" :aria-label="'Tools for ' + item.label">
        <!-- Up and down do the same, so the keyboard and a screen reader do without it. -->
        <span class="grip" aria-hidden="true" title="Drag to move" @pointerdown="grab"><Icon name="grip" :size="22" /></span>
        <button
          v-for="{ icon, words, isOff, act } in tools" :key="icon" type="button" :title="words" :aria-disabled="isOff"
          @click="isOff || act($event)"
        >
          <Icon :name="icon" :size="18" />
        </button>
      </div>
      <button
        v-if="!isFull" type="button" class="plus" :aria-label="'Add below ' + item.label" title="Add below"
        @click="open({ shows: 'add', place: placeFor(doc!, item.id, '') }, $event.detail === 0)"
      >
        <Icon name="plus" :size="18" />
      </button>
    </template>
  </div>
</template>

<style scoped>
.hit {
  position: absolute; inset: -2px; padding: 0; border: 2px solid transparent; border-radius: calc(var(--radius) + 2px); background: none;
  cursor: grab; scroll-margin: 44px 0 38px; /* room for the tools above and the plus below */
}
@media (hover: hover) { .hit:hover { border: 2px dashed var(--ink); } }
:is(.picked, [data-dragged]) .hit { border: 3px solid var(--ink); }

.tools { position: absolute; top: -32px; right: -2px; display: flex; border-radius: 8px; background: var(--ink); color: var(--panel); }
.start { right: auto; left: -2px; }
.tools > * {
  display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 8px; background: none;
  cursor: pointer;
}
.tools > [aria-disabled="true"] { opacity: .5; cursor: default; } /* as pale as the buttons in base.css */
.tools > :focus-visible { outline-color: var(--panel); outline-offset: -5px; }
.tools > .grip { cursor: grab; touch-action: none; } /* a finger drags here, and everywhere else it scrolls */

/* As large as a finger. What is to be seen of it is smaller, and stands in the gap to the next item. */
.plus {
  position: absolute; bottom: -26px; left: calc(50% - 22px); display: grid; place-items: center; width: 44px; height: 44px; padding: 0;
  border: 0; background: none; cursor: pointer;
}
.plus .icon {
  box-sizing: content-box; padding: 6px; border: 2px solid var(--ground); border-radius: 99px; background: var(--ink); color: var(--panel);
}

/* A heading or a note is lower than a finger, and has no card around its words. So more than it can be tapped, and the tools keep off it. */
.low .hit { inset: 50% -2px auto; height: max(100% + 4px, 44px); translate: 0 -50%; }
.low .tools { top: -46px; }
.low .plus { bottom: -46px; }
</style>
