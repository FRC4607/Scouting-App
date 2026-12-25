<script setup lang="ts">
// 1 to 5 with words at both ends. The extra button, such as Can’t tell, is an answer of its own and never a number.
import { NA, type Item } from "../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const answer = defineModel<number | typeof NA | null>({ required: true });

/** The second tap on the same answer empties the question again. */
function pick(picked: number | typeof NA) {
  answer.value = answer.value === picked ? null : picked;
}
/** "1, Worst, Driver rank": a screen reader does not see that the word stands below the number. */
function nameOf(n: number): string {
  const word = n === 1 ? item.set.low : n === 5 ? item.set.high : "";
  return [n, word, item.label].filter(Boolean).join(", ");
}
</script>

<template>
  <div class="rating">
    <div class="numbers">
      <button v-for="n in 5" :key="n" type="button" class="key" :aria-label="nameOf(n)" :aria-pressed="answer === n" @click="pick(n)">
        {{ n }}
      </button>
    </div>
    <div v-if="item.set.low || item.set.high || item.set.extra" class="ends">
      <small class="low">{{ item.set.low }}</small>
      <button
        v-if="item.set.extra" type="button" class="key extra" :aria-label="item.set.extra + ', ' + item.label"
        :aria-pressed="answer === NA" @click="pick(NA)"
      >
        {{ item.set.extra }}
      </button>
      <small class="high">{{ item.set.high }}</small>
    </div>
  </div>
</template>

<style scoped>
.rating { container-type: inline-size; }
.numbers { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.numbers .key { padding: 0; font: 700 1.3em/1 var(--display); }

.ends {
  display: grid; grid-template: "low extra high" / minmax(0, 1fr) fit-content(50%) minmax(0, 1fr); align-items: center; gap: 4px 8px;
  margin-top: 6px; overflow-wrap: anywhere;
}
.low { grid-area: low; }
.extra { grid-area: extra; justify-self: center; padding-inline: 16px; font-size: .9em; }
.high { grid-area: high; text-align: end; }
/* Large letters: the extra button gets a line of its own. */
@container (max-width: 14em) {
  .ends { grid-template: "low high" "extra extra" / minmax(0, 1fr) minmax(0, 1fr); }
}
</style>
