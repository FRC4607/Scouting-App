<script setup lang="ts">
// The last look at the counts before saving. It repeats every question from the pages with big buttons.
import { computed } from "vue";
import { kindOf } from "../../shared/form.ts";
import type { Answer, Answers, FormDoc, Item } from "../../shared/types.ts";
import { countIn, ignoreHeldKey, onLift, step } from "../../widgets/tap.ts";
import { Icon } from "../style/icons.ts";
import CountBox from "./CountBox.vue";

const { doc, answers, untapped } = defineProps<{ doc: FormDoc; answers: Answers; untapped: string[] }>();
const emit = defineEmits<{ answer: [question: string, value: Answer] }>();

const rows = computed(() => doc.pages.filter(page => page.big).flatMap(page => page.items).map(item => {
  const count = countIn(answers[item.id]);
  return { item, count, isFull: step(item, count, 1) === count };
}));

function add(item: Item, by: number) {
  const count = countIn(answers[item.id]), next = step(item, count, by);
  if (next !== count) emit("answer", item.id, next);
}
</script>

<template>
  <section v-if="rows.length" class="check" aria-label="Check the counts" @keydown.enter="ignoreHeldKey">
    <div class="card">
      <h3>Check the counts</h3>
      <div v-for="{ item, count, isFull } in rows" :key="item.id" class="row" :data-question="item.id">
        <span class="label">
          {{ item.label }}
          <small v-if="untapped.includes(item.id)">Not tapped</small>
        </span>

        <span v-if="kindOf(item) === 'yesno'" class="segments">
          <button
            v-for="[value, word] in ([[false, 'No'], [true, 'Yes']] as const)" :key="word" type="button" :aria-label="word + ', ' + item.label"
            :aria-pressed="answers[item.id] === value" @click="emit('answer', item.id, value)"
          >
            {{ word }}
          </button>
        </span>

        <span v-else class="count">
          <button
            type="button" class="key" :aria-label="(count === null ? 'Set to 0, ' : 'One less, ') + item.label" :aria-disabled="count === 0"
            v-on="onLift(() => add(item, -1))"
          >
            <Icon name="minus" :size="18" />
          </button>
          <CountBox :item="item" :count="count" @count="emit('answer', item.id, $event)" />
          <button type="button" class="key" :aria-label="'One more, ' + item.label" :aria-disabled="isFull" v-on="onLift(() => add(item, 1))">
            <Icon name="plus" :size="18" />
          </button>
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.check { max-width: var(--form); width: 100%; margin-inline: auto; padding: 10px 10px 0; }
.card { padding: 8px 10px; }
h3 { font: 650 1em/1.35 var(--words); }
.row {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; min-height: 58px; padding: 6px 0;
  border-top: 1px solid var(--line);
}
h3 + .row { border-top: 0; }
.label { flex: 1 1 min-content; overflow-wrap: break-word; } /* with large letters the count goes below it, before a word breaks */
.label small { display: block; }
.segments, .count { flex: none; }
.count { display: flex; align-items: center; gap: 4px; }
.count .key { width: 46px; padding: 0; }
</style>
