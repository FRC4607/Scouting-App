<script setup lang="ts">
// The form, the result screen or the look as people will see it, drawn with the real parts of the app and in its real size.
// Handles.vue lies over every item, except while somebody tries the form.
import { computed, inject, ref, watch } from "vue";
import { MOST_BIG } from "../../shared/check.ts";
import { checkAnswers } from "../../shared/form.ts";
import { madeUpAnalysis } from "../../shared/madeup.ts";
import type { LookDoc } from "../../shared/types.ts";
import { appName, look } from "../common/lookup.ts";
import { focusOn } from "../common/work.ts";
import Bumper from "../form/Bumper.vue";
import CountCheck from "../form/CountCheck.vue";
import PageView from "../form/PageView.vue";
import Undo from "../form/Undo.vue";
import { matchForm } from "../phone/bundle.ts";
import { analysis as liveAnalysis, coverageFrom } from "../results/data.ts";
import TeamHead from "../results/TeamHead.vue";
import TilePage from "../results/TilePage.vue";
import { Icon } from "../style/icons.ts";
import { lookVars } from "../style/look.ts";
import Mark from "../style/Mark.vue";
import { EDITING, size } from "./editing.ts";
import { useForm } from "./formOnCanvas.ts";
import Handles from "./Handles.vue";
import { canTake, placeFor } from "./parts.ts";
import { useScreen } from "./screenOnCanvas.ts";

const { isTrying } = defineProps<{ isTrying: boolean }>();
const { draft: { doc }, picked, openPage, questions, open } = inject(EDITING)!;

/** The look that is being made stands on the match form, because scouts look at that one all day. */
const made = computed(() => (doc.value!.kind === "look" ? doc.value as LookDoc : null)), worn = computed(() => made.value ?? look.value);
const { form, pages, page, next, robot, answers, taps, untapped, answer, undo } = useForm(() => {
  const now = made.value ? matchForm.value?.live.doc : doc.value;
  return now?.kind === "form" ? now : null;
}, openPage, isTrying);
const { screen, shown, isMadeUp, team, chosen } = useScreen(() => (doc.value!.kind === "page" ? doc.value : null), () => questions.value);
const coverage = computed(() => coverageFrom(shown.value));
const previewAnalysis = computed(() => (isMadeUp.value ? madeUpAnalysis(shown.value.event) : (liveAnalysis.value ?? madeUpAnalysis(shown.value.event))));
const isEditing = computed(() => !isTrying && !made.value);

const box = ref<HTMLElement>();
watch(() => page.value?.id, () => { box.value!.scrollTop = 0; }, { flush: "post" });
function turnTo(id: string): void {
  open(null);
  openPage.value = id;
}
/** On the last page this button is only a picture, so the keyboard goes to the name of the page. */
function goOn(): void {
  if (!next.value) return;
  turnTo(next.value.id);
  void focusOn(() => box.value!.querySelector(".tabs [aria-current]"));
}

const isFull = computed(() => !!page.value && !canTake(page.value, ["counter"]));
function add(event: MouseEvent): void {
  if (isFull.value) return;
  picked.value = null; // it goes to the end, and not below the picked item
  open({ shows: "add", place: placeFor(doc.value!, null, page.value?.id ?? "") }, event.detail === 0);
}
/** A tap beside everything lets go of the picked item. */
function letGo({ target }: Event): void {
  if (!(target as Element).closest("button, label, .tools")) open(null);
}
</script>

<template>
  <div ref="box" class="canvas screen-body" @click="letGo">
    <div v-if="screen && (isMadeUp || team)" class="sample">
      <p v-if="isMadeUp">Made-up numbers, because there are no reports yet.</p>
      <label v-if="team">
        <span>Shown with team</span>
        <span class="field">
          <select :value="team" @change="chosen = ($event.target as HTMLSelectElement).value">
            <option v-for="{ number, name } in shown.teams" :key="number" :value="number">{{ number }} {{ name }}</option>
          </select>
        </span>
      </label>
    </div>

    <div class="device" :class="[size, { tall: page?.big && page.items.length, trying: isTrying }]" :style="worn && lookVars(worn)">
      <header v-if="made || (screen && !team)" class="head">
        <Mark :logo="made?.logo" /><b><small v-if="screen">{{ appName }}</small>{{ made ? made.app : screen!.title || "New screen" }}</b>
      </header>
      <Bumper v-if="form" v-bind="robot" />
      <TeamHead v-else-if="screen && team" :team="team" :results="shown" :coverage="coverage" />
      <nav v-if="pages.length > 1" class="tabs" aria-label="Pages of this form">
        <button v-for="one in pages" :key="one.id" type="button" :aria-current="one === page ? 'page' : undefined" @click="turnTo(one.id)">
          {{ one.title }}
        </button>
      </nav>

      <div :key="page?.id" class="middle" :class="{ 'edited': isEditing, 'screen-body': isTrying }" :inert="!!made">
        <template v-if="form && page">
          <div v-if="!next && !page.big" :inert="isEditing">
            <p v-if="isEditing && untapped.length" class="hint">The app adds this. It repeats the big buttons.</p>
            <CountCheck :doc="form" :answers="answers" :untapped="untapped" @answer="answer" />
          </div>
          <PageView :page="page" :answers="answers" :wrong="checkAnswers(form, answers)" @answer="answer">
            <template v-if="isEditing" #over="{ item }"><Handles :item="item" /></template>
          </PageView>
        </template>
        <TilePage v-if="screen" :doc="screen" :results="shown" :coverage="coverage" :team="team" :analysis="previewAnalysis">
          <template #over="{ item }"><Handles :item="item" /></template>
        </TilePage>
        <template v-if="isEditing">
          <p v-if="!(page ?? screen)?.items.length" class="none">{{ form ? "No questions yet. Add the first one." : "No tiles yet." }}</p>
          <button type="button" class="add" :aria-disabled="isFull" @click="add">
            <template v-if="isFull">{{ MOST_BIG }} big buttons are the most that fit</template>
            <template v-else><Icon name="plus" />{{ form ? "Add a question" : "Add a tile" }}</template>
          </button>
        </template>
      </div>

      <footer v-if="form" class="savebar">
        <Undo v-if="page?.big" :inert="!isTrying" :doc="form" :answers="answers" :taps="taps" @undo="undo" />
        <button type="button" class="main" :inert="!isTrying && !next" :aria-disabled="isTrying && !next" @click="goOn">
          {{ next ? "Next: " + next.title : isTrying ? "Practice only, nothing is saved" : "Save report" }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.canvas { padding: 14px; overscroll-behavior: contain; isolation: isolate; }
.canvas > * { flex: none; width: 100%; margin-inline: auto; }
.sample { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; max-width: 390px; margin-bottom: 12px; font-weight: 600; }
.sample label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; white-space: nowrap; }
.sample .field { flex: 1 1 9em; min-width: 0; } /* the longest name of a team is wider than a phone */

/* It wears a look of its own, so everything that body takes from the look stands here once more. */
.device {
  position: relative; display: flex; flex-direction: column; border-radius: var(--radius); box-shadow: 0 0 0 1px var(--line);
  background: var(--ground); color: var(--ink); font-size: calc(1rem * var(--text));
}
.device > :first-child { border-radius: var(--radius) var(--radius) 0 0; }
.device :deep(.bumper) { position: static; } /* or the picked tile could lie below the number of the team */
.phone { max-width: 390px; }
.tablet { max-width: 820px; }
.head { display: flex; align-items: center; gap: 8px; padding: 10px 12px 6px; font: 700 1.15em/1.2 var(--display); font-stretch: 112%; }
.head small { display: block; font: 400 max(13px, .71em)/1.15 var(--words); }
.device :deep(.sideways) { scrollbar-width: none; } /* the handles lie over it, and nobody could pull it */

.middle { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.edited { padding-top: 22px; } /* room for the tools of the first item */
/* As high as a phone, so that big buttons get their real size. What is only here comes on top of that. */
.tall { height: 780px; }
.tall:has(.add) { height: 846px; }
.tall .edited { padding-top: 0; }
/* The middle scrolls by itself and the button below it stays, as on a phone. */
.trying { height: 100%; max-height: 780px; }

.hint { margin: -14px 12px 0; color: var(--soft); font-size: max(13px, .9em); text-align: center; }
.none { padding: 6px 12px 14px; text-align: center; }
.add {
  flex: none; display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 50px; margin: 6px 10px 10px;
  border: 2px dashed var(--soft); border-radius: var(--radius); background: none; font-weight: 650; cursor: pointer;
}
.add[aria-disabled="true"] { cursor: default; }

/* What sticks out of the picked item lies over the others, and so does an item that is being dragged. */
.canvas :deep(.cell:has(.picked)) { z-index: 1; scroll-margin: 6px; }
.canvas :deep([data-dragged]) { z-index: 2; opacity: .9; }
/* When the others make room, the browser would scroll to keep one of them in its place, and the canvas would jump back and forth. */
.canvas:has([data-dragged]) { cursor: grabbing; overflow-anchor: none; }
.canvas:has([data-dragged]) :deep(.cell:not([data-dragged]) :is(.tools, .plus)) { visibility: hidden; }
.canvas :deep(.cell:has(.nameless) :is(.label, .big-key-label, .heading, .note)) { color: var(--soft); font-weight: 400; }

@media (max-width: 899.98px) {
  .canvas { padding: 0; }
  .sample { padding: 10px 10px 0; }
  .device { max-width: none; box-shadow: none; }
  .device, .device > :first-child { border-radius: 0; }
}
</style>
