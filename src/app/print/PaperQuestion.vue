<script setup lang="ts">
// One question for pen and paper. What is drawn follows the kind of the answer, so a new widget has a drawing from the start.
import { computed } from "vue";
import { SEATS, seatName, sideOf } from "../../shared/schedule.ts";
import type { Item } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import { isLongText } from "./job.ts";
import type { Sheet } from "./stack.ts";

const { item, sheet, more = 0 } = defineProps<{
  item: Item; // with all of its settings
  sheet: Sheet;
  more?: number; // lines for writing, on top of the usual two
}>();

const kind = computed(() => widgets.get(item.type)!.kind);
const set = computed(() => item.set);
const isLong = computed(() => isLongText(item));

/** Five strokes go into a box, and it shows how many that makes. A question with a second button expects high counts. */
const tallies = computed(() => {
  const most = set.value.max ?? (set.value.jump ? 60 : 30);
  return Array.from({ length: Math.min(12, Math.ceil(most / 5)) }, (_, n) => Math.min(most, n * 5 + 5));
});
/** Words at the ends of a rating that stand beside the circles. Longer ones stand below. */
const areShort = computed(() => set.value.low.length + set.value.high.length <= 20);
const robots = computed(() => {
  const seats = SEATS.filter(seat => sideOf(seat) === set.value.side);
  return seats.map((seat, n) => ({ seat, team: sheet[sideOf(seat)][n] }));
});
</script>

<template>
  <div class="question" :class="[item.type, { beside: kind && !isLong }]">
    <div class="words">
      <p><span class="label">{{ item.label }}</span><small v-if="item.required && kind">&ensp;Required</small></p>
      <small v-if="item.help" class="help">{{ item.help }}</small>
      <small v-if="set.example" class="help">{{ set.example }}</small>
    </div>

    <div v-if="item.type === 'counter'" class="answer below">
      <div class="tallies"><i v-for="n in tallies" :key="n" class="tally">{{ n }}</i></div>
      <span class="total">Total</span><i class="box" />
    </div>

    <div v-else-if="item.type === 'rating'" class="answer below several">
      <span v-if="areShort && set.low">{{ set.low }}</span>
      <span class="circles"><i v-for="n in 5" :key="n" class="circle">{{ n }}</i></span>
      <span v-if="areShort && set.high">{{ set.high }}</span>
      <span v-if="set.extra" class="tick">{{ set.extra }}</span>
      <template v-if="!areShort">
        <small v-if="set.low" class="end">1 means: {{ set.low }}</small>
        <small v-if="set.high" class="end">5 means: {{ set.high }}</small>
      </template>
    </div>

    <div v-else-if="kind === 'number'" class="answer writing"><i class="line" /><span v-if="set.unit" class="unit">{{ set.unit }}</span></div>

    <div v-else-if="kind === 'yesno'" class="answer"><span class="tick">No</span><span class="tick">Yes</span></div>

    <div v-else-if="kind === 'choice'" class="answer below several">
      <small v-if="set.many">Pick one or more.</small>
      <span v-for="option in item.options" :key="option.id" class="tick">{{ option.label }}</span>
      <span v-if="set.extra" class="tick">{{ set.extra }}</span>
    </div>

    <div v-else-if="isLong"><i v-for="n in 2 + more" :key="n" class="line" /></div>
    <div v-else-if="kind === 'text'" class="answer writing"><i class="line" /></div>

    <div v-else-if="kind === 'photos'" class="answer"><span class="tick">Take a photo with a phone</span></div>

    <div v-else-if="kind === 'ranking'" class="below">
      <div v-for="{ seat, team } in robots" :key="seat" class="answer robot">
        <span>{{ seatName(seat) }}</span>
        <b v-if="team">{{ team }}</b><i v-else class="line" />
        <i v-for="place in ['1st', '2nd', '3rd']" :key="place" class="circle">{{ place }}</i>
        <span class="tick">Incapacitated</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.question { padding-bottom: 6px; }
.words { overflow-wrap: anywhere; }
.help { display: block; }
.label { font-weight: 650; }
.heading { padding-bottom: 3px; }
.heading .label { font: 700 16px/20px var(--display); }
.note .label { font-weight: 400; }

/* The answer stands beside the label when there is room, and below it otherwise. */
.beside { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0 12px; }
.beside .words { flex: 1 1 auto; max-width: 100%; }
.answer { display: flex; align-items: center; gap: 4px 12px; }
.below { flex: 1 0 100%; margin-top: 3px; }

.tallies { display: flex; flex-wrap: wrap; gap: 4px; max-width: 248px; }
.tally { display: grid; place-content: end; width: 38px; height: 26px; padding: 0 2px; border: 1px solid; font: 13px/14px var(--words); }
.total { margin-left: auto; }
.box { width: 46px; height: 26px; margin-left: -6px; border: 2px solid; }

.circles { flex: none; display: flex; gap: 7px; }
.circle {
  display: grid; place-items: center; flex: none; min-width: 25px; height: 25px; padding: 0 4px; border: 1.5px solid; border-radius: 99px;
  font-style: normal; font-weight: 600;
}

.writing { flex: 1 1 120px; align-items: flex-end; gap: 6px; }
.writing .line { flex: 1; }
.unit { max-width: 60%; overflow-wrap: anywhere; }

.several { flex-wrap: wrap; gap: 3px 14px; overflow-wrap: anywhere; }
.rating .several { column-gap: 10px; }
.several small { flex-basis: 100%; }

.robot { gap: 6px; height: 30px; font-variant-numeric: tabular-nums; }
.robot > :nth-child(1) { width: 43px; }
.robot > :nth-child(2) { width: 65px; }
.robot b { font: 700 16px/1 var(--display); }
.robot .line { height: 20px; }
.robot .circle { width: 33px; padding: 0; }
.robot .tick { margin-left: auto; }
</style>
