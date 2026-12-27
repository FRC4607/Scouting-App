<script setup lang="ts">
// One line for every team. A tap on the title of a column sorts by it, the best first, and a second tap turns it round.
// The numbers of the teams and the titles stay in sight, however long and wide the table is.
import { computed, inject, onBeforeUpdate, onMounted, onUnmounted, onUpdated, ref, useTemplateRef } from "vue";
import { ON_PAGE, stays, SWIPE } from "../../app/results/onPage.ts";
import TeamLink from "../../app/results/TeamLink.vue";
import { Icon } from "../../app/style/icons.ts";
import { FEWER, wordsAbove, type Question } from "../../shared/results.ts";
import { count } from "../../shared/text.ts";
import type { Item } from "../../shared/types.ts";
import { firstColumns } from "./table.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

/* ---------- columns ---------- */

const columns = computed((): Question[] => {
  const { questions, question } = onPage.results, picked = (item.set.questions ?? []) as string[];
  return picked.length ? [...new Set(picked.map(question))].filter(q => q !== undefined) : firstColumns(questions);
});

/* ---------- lines ---------- */

/** null: by number, as at the beginning. */
const sorted = stays<{ question: string; isTurned: boolean } | null>(item.id, null);
const sortedBy = computed(() => columns.value.find(({ id }) => id === sorted.value?.question));

function sortBy({ id }: Question) {
  sorted.value = { question: id, isTurned: sortedBy.value?.id === id && !sorted.value!.isTurned };
}
/** For the arrow and for a screen reader. In a ranking 1 is best, so there the best first means that the numbers go up. */
function wayOf(q: Question): "ascending" | "descending" | undefined {
  if (q !== sortedBy.value) return undefined;
  return sorted.value!.isTurned === (q.kind === "ranking") ? "descending" : "ascending";
}

/** By team. It stays the same while somebody sorts. */
const lines = computed(() => new Map(onPage.results.teams.map(({ number }) => [number, {
  watched: onPage.results.watched(number).text, cells: columns.value.map(q => onPage.results.sum(number, q, item.set.how)),
}])));
/** Teams with few matches stay behind those with enough, and teams without a number behind both, whichever way it is sorted. */
const order = computed(() => {
  const ranked = sortedBy.value ? onPage.results.ranked(sortedBy.value, item.set.how, sorted.value!.isTurned) : [];
  const teams = new Set([...ranked.map(({ number }) => number), ...lines.value.keys()]);
  return { teams, firstOfFew: ranked.find(({ isFew }) => isFew)?.number };
});

/* ---------- on the screen ---------- */

const box = useTemplateRef("box"), hidden = ref(0); // so many titles are out of sight on the right, at least in part
function look() {
  if (!box.value) return; // somebody has left the screen in the middle of a swipe, and the browser still tells about it
  const { left } = box.value.getBoundingClientRect(), end = left + box.value!.clientWidth, words = document.createRange();
  hidden.value = [...box.value!.querySelectorAll("thead span")].filter(title => {
    words.selectNodeContents(title);
    return words.getBoundingClientRect().right > end;
  }).length;
}
const observer = new ResizeObserver(look);
onMounted(() => [box.value!, box.value!.firstElementChild!].forEach(one => observer.observe(one)));
onUnmounted(() => observer.disconnect());

/** The browser takes a title for visible that lies below the first column. Under a finger nothing may move, or the tap is lost. */
function showWhole({ target }: FocusEvent) {
  if ((target as HTMLElement).matches(":focus-visible")) (target as HTMLElement).scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** New reports can move the line of a team, and then the keyboard would be nowhere. */
let focused: Element | null = null;
onBeforeUpdate(() => { focused = document.activeElement; });
onUpdated(() => { if (focused !== document.activeElement && box.value!.contains(focused)) (focused as HTMLElement).focus(); });
</script>

<template>
  <div>
    <div ref="box" class="sideways" @scroll.passive="look">
      <table :aria-label="item.label">
        <thead @focusin="showWhole">
          <tr>
            <th scope="col" :aria-sort="sortedBy ? undefined : 'ascending'">
              <button type="button" @click="sorted = null">
                <span>Team</span> <small v-if="!sortedBy"><Icon name="up" :size="15" /></small>
              </button>
            </th>
            <th v-for="q in columns" :key="q.id" scope="col" :aria-sort="wayOf(q)">
              <button type="button" @click="sortBy(q)">
                <span class="label">{{ q.label }}</span>
                <small>
                  <Icon v-if="wayOf(q)" :name="wayOf(q) === 'ascending' ? 'up' : 'down'" :size="15" />{{ wordsAbove(q, item.set.how) }}
                </small>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <template v-for="team in order.teams" :key="team">
            <tr v-if="team === order.firstOfFew" class="few">
              <td :colspan="columns.length + 1"><small>{{ FEWER }}</small></td>
            </tr>
            <tr>
              <th scope="row"><TeamLink :team="team">{{ lines.get(team)!.watched }}</TeamLink></th>
              <td v-for="({ text, note }, n) in lines.get(team)!.cells" :key="n">
                {{ text }}<small v-if="note" class="under">{{ note }}</small>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
    <small class="under"><template v-if="hidden">{{ SWIPE }} for {{ count(hidden, "more column") }}. </template>Tap a title to sort.</small>
  </div>
</template>

<style scoped>
.sideways { /* from one edge of the card to the other */
  max-height: 65dvh; margin: 0 -10px 6px; border-bottom: 1px solid var(--line); scroll-padding: 5em 0 0 7.5em;
}
/* As the only tile it gets all the height that is left, so that only one of the two scrolls. */
:where(.cell:only-child) .sideways { max-height: max(240px, 100dvh - 142px - 11.5em); }
table { border-spacing: 0; min-width: 100%; }
th, td { padding: 4px 8px; border-top: 1px solid var(--line); text-align: start; vertical-align: middle; }
td, thead th { min-width: 5em; max-width: 9.5em; }
td { font-variant-numeric: tabular-nums; line-height: 1.2; overflow-wrap: break-word; }
thead th {
  position: sticky; top: 0; z-index: 1; padding-block: 0; border: 0; border-bottom: 1px solid var(--soft); background: var(--panel);
  vertical-align: bottom;
}
tbody tr:first-child > * { border-top: 0; }
th:first-child {
  position: sticky; left: 0; z-index: 1; min-width: 6em; max-width: 7.5em; padding-inline-start: 10px; background: var(--panel);
}
thead th:first-child { z-index: 2; }
.few td { max-width: none; padding-top: 14px; }
.few + tr > * { border-top-color: var(--soft); }
.few small { position: sticky; left: 10px; }

button {
  display: grid; grid-template-columns: minmax(min-content, 1fr); align-content: end; width: calc(100% + 14px); min-height: 44px;
  padding-block: 6px; border: 0; background: none; font-weight: 650; line-height: 1.2; text-align: start; cursor: pointer;
}
button, .team { margin-inline: -7px; padding-inline: 7px; } /* so the frame of the keyboard stands around the words */
button span { text-decoration: underline 1px; text-underline-offset: 3px; }
button small { font-weight: 400; }
[aria-sort] small { color: inherit; }
@media (forced-colors: active) { :is(button, [aria-sort]) small { forced-color-adjust: none; color: ButtonText; } } /* or its ground covers the line under the title */
button .icon { margin-inline: -2px 3px; vertical-align: -.2em; }
.label { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; overflow-wrap: break-word; }
</style>
