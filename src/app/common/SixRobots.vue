<script setup lang="ts">
// Six buttons for the six robots of a match, three red and three blue. The color always comes with its word.
import { SEATS, seatName, sideOf } from "../../shared/schedule.ts";
import type { Seat } from "../../shared/types.ts";
import { Icon } from "../style/icons.ts";

defineProps<{
  label: string;
  words: Partial<Record<Seat, string | null>>; // the second line: a team number, or who watches this robot
  picked: Seat | null;
}>();
const emit = defineEmits<{ pick: [seat: Seat] }>();
</script>

<template>
  <div class="six" role="group" :aria-label="label">
    <button v-for="seat in SEATS" :key="seat" type="button" :class="sideOf(seat)" :aria-pressed="seat === picked" @click="emit('pick', seat)">
      <span class="seat"><Icon v-if="seat === picked" name="check" :size="15" />{{ seatName(seat) }}</span>
      <b v-if="words[seat]" class="name">{{ words[seat] }}</b>
    </button>
  </div>
</template>

<style scoped>
.six { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
button {
  display: grid; grid-template-columns: minmax(0, 1fr); align-content: center; justify-items: center; min-height: 58px; padding: 6px 4px;
  border: 3px solid transparent; border-radius: calc(var(--radius) * .75); color: #fff; line-height: 1.15;
  cursor: pointer; touch-action: manipulation;
}
.red { background: var(--red); }
.blue { background: var(--blue); }
[aria-pressed="true"] { border-color: var(--panel); outline: 3px solid var(--ink); }
.seat { display: inline-flex; align-items: center; gap: 3px; font-size: max(13px, .86em); font-weight: 650; }
.name { max-width: 100%; font: 700 1.3em/1.1 var(--display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
