<script setup lang="ts">
// A square for every report: the matches go from left to right, and below each stand its six robots. It opens at the last one
// that is over. A match can be picked too.
import { computed, inject, onMounted, onUnmounted, ref, useTemplateRef, watch } from "vue";
import type { Cell, Coverage } from "../../shared/coverage.ts";
import { matchName, SEATS, seatName, sideOf } from "../../shared/schedule.ts";
import { Icon } from "../style/icons.ts";
import { placeOf, STATES } from "./board.ts";
import { ON_PAGE } from "./onPage.ts";

const { coverage } = defineProps<{ coverage: Coverage }>();
const picked = defineModel<string>({ required: true }); // the place of a report, such as "qm9 blue3", or a match, such as "qm9", or empty
const onPage = inject(ON_PAGE)!;

const rows = computed(() => SEATS.map((seat, n) => ({ seat, cells: coverage.matches.map(({ cells }) => cells[n]!) })));
const nameOf = ({ match, seat, state }: Cell) => matchName(match, true) + " " + seatName(seat) + ", " + STATES[state].words;
const pick = (place: string) => { picked.value = picked.value === place ? "" : place; };

/* ---------- the keyboard ---------- */

// The Tab key stops here once, and the arrow keys go from one square to the next. With hundreds of stops nobody would get past them.
const at = ref(""); // where the keyboard was last
const stop = computed(() => {
  const { matches, played } = coverage, places = matches.flatMap(({ key, cells }) => [key, ...cells.map(placeOf)]);
  return places.includes(at.value) ? at.value : placeOf(matches[Math.max(0, played - 1)]!.cells[0]!);
});

const STEPS: Record<string, [across: number, down: number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};
function move(event: KeyboardEvent) {
  const step = STEPS[event.key], cell = (event.target as HTMLElement).closest<HTMLTableCellElement>("th, td")!;
  const row = cell.parentElement as HTMLTableRowElement;
  const next = step && table.value!.rows[row.rowIndex + step[1]]?.cells[cell.cellIndex + step[0]]?.querySelector("button");
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/* ---------- where it opens ---------- */

const box = useTemplateRef("box"), table = useTemplateRef("table");
let left = 0; // px, where it was put
/** The last match that is over stands at the right edge. Whoever has scrolled away from there is left in peace. */
function showLast() {
  const place = box.value!, title = table.value!.rows[0]!.cells[coverage.played]!;
  const more = title.offsetWidth * 1.5; // px, the last match and half of the next one, because it can snap back so far
  if (Math.abs(place.scrollLeft - left) > more) return;
  place.scrollLeft = title.offsetLeft + more - place.clientWidth;
  left = place.scrollLeft;
}
const observer = new ResizeObserver(showLast); // when the phone is turned
onMounted(() => {
  showLast();
  observer.observe(box.value!);
});
onUnmounted(() => observer.disconnect());
watch(() => coverage.played, showLast, { flush: "post" });
</script>

<template>
  <div ref="box" class="sideways">
    <table
      ref="table" role="grid" aria-label="Reports by match. The arrow keys go from one to the next, and Enter says more."
      @keydown="move"
    >
      <thead>
        <tr>
          <th scope="col">Robot</th>
          <th v-for="{ key } in coverage.matches" :key="key" scope="col">
            <button
              type="button" class="link" :aria-pressed="key === picked" :tabindex="key === stop ? 0 : -1"
              @click="pick(key)" @focus="at = key"
            >
              {{ matchName(key, true) }}
            </button>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="{ seat, cells } in rows" :key="seat">
          <th scope="row">
            <span class="pill" :class="sideOf(seat)">{{ seatName(seat) }}</span>
            <span v-if="onPage.isAdmin && onPage.seats[seat]" class="name">{{ onPage.seats[seat] }}</span>
          </th>
          <td v-for="cell in cells" :key="cell.match">
            <button
              type="button" class="mark" :class="STATES[cell.state].mark" :aria-label="nameOf(cell)"
              :aria-pressed="placeOf(cell) === picked" :tabindex="placeOf(cell) === stop ? 0 : -1"
              @click="pick(placeOf(cell))" @focus="at = placeOf(cell)"
            >
              <Icon v-if="STATES[cell.state].icon" :name="STATES[cell.state].icon!" />
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
/* A match never lies half below the names. */
.sideways {
  --names: 4.7em;
  scroll-snap-type: x mandatory; scroll-padding-inline-start: calc(var(--names) + 2px); font-size: max(13px, .86em);
}
table { border-spacing: 2px; font-size: inherit; }
th { padding: 0; font-weight: 600; white-space: nowrap; }
th:first-child {
  position: sticky; left: 0; z-index: 2; min-width: var(--names); max-width: var(--names); text-align: start;
  background: var(--panel); box-shadow: 0 2px var(--panel); /* nothing shines through, also not between the rows */
}
.name { display: block; overflow: hidden; text-overflow: ellipsis; font-weight: 400; }
td { padding: 0; scroll-snap-align: start; }
.mark { width: 44px; height: 44px; cursor: pointer; }
.link { padding: 0 6px; border-radius: calc(var(--radius) * .5); text-align: center; }
.link[aria-pressed="true"] { background: var(--ink); color: var(--panel); }
/* The frame of what is picked, and a thicker one for the keyboard. They lie inside, where dark neighbors do not hide them. */
.mark[aria-pressed="true"] { outline: 2px solid currentColor; outline-offset: -6px; }
.mark:focus-visible { outline: 4px solid currentColor; outline-offset: -8px; }
.link:focus-visible { outline: 3px solid currentColor; outline-offset: -5px; }
</style>
