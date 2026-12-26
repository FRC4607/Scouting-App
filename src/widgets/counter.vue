<script setup lang="ts">
// Counts something during a match: minus and plus under the number, or one big button.
import { computed, inject, useId } from "vue";
import { AROUND } from "../app/form/around.ts";
import CountBox from "../app/form/CountBox.vue";
import { Icon } from "../app/style/icons.ts";
import type { Item } from "../shared/types.ts";
import { countIn, onLift, onTouch, step } from "./tap.ts";

const { item } = defineProps<{ item: Item; big?: boolean }>();
const answer = defineModel<number | null>({ required: true });
const around = inject(AROUND, null);

const count = computed(() => countIn(answer.value));
const isFull = computed(() => step(item, count.value, 1) === count.value);
const hint = computed(() => (isFull.value && count.value === item.set.max ? "This is the highest value" : item.help || "Tap anywhere here to add 1"));
const countId = useId();
const hintId = useId();

function add(by: number) {
  const next = step(item, count.value, by);
  if (next !== count.value) answer.value = next;
}
</script>

<template>
  <template v-if="big">
    <button
      type="button" class="big-key" :aria-label="item.label + ', add one'" :aria-describedby="item.help ? countId + ' ' + hintId : countId"
      :aria-disabled="isFull" v-on="onTouch(() => add(1))"
    >
      <span class="big-key-label">{{ item.label }}</span>
      <small :id="hintId" class="big-key-hint">{{ hint }}</small>
      <b class="big-key-value">{{ count ?? "–" }}</b>
    </button>
    <output :id="countId" class="hidden-text">{{ count ?? "No answer" }}</output>
  </template>

  <div v-else>
    <CountBox v-if="around?.typesCounts" class="count typed" :item="item" :count="count" @count="answer = $event" />
    <output v-else class="count" :class="{ none: count === null }">{{ count ?? "–" }}</output>
    <div class="buttons">
      <button
        type="button" class="key less" :aria-label="(count === null ? 'Set to 0, ' : 'One less, ') + item.label" :aria-disabled="count === 0"
        v-on="onLift(() => add(-1))"
      >
        <Icon name="minus" :size="22" />
      </button>
      <button
        v-if="item.set.jump" type="button" class="key" :aria-label="'+' + item.set.jump + ', ' + item.label" :aria-disabled="isFull"
        v-on="onLift(() => add(item.set.jump))"
      >
        +{{ item.set.jump }}
      </button>
      <button type="button" class="key plus" :aria-label="'One more, ' + item.label" :aria-disabled="isFull" v-on="onLift(() => add(1))">
        <Icon name="plus" :size="28" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.count { display: block; font: 700 min(2.9em, 14vw)/1 var(--display); font-variant-numeric: tabular-nums; }
.count.none { color: var(--soft); }
.typed { width: 2.2em; text-align: start; }
/* In contrast themes the browser paints a ground behind words, and here it would cover the title above. */
@media (forced-colors: active) { .count { forced-color-adjust: none; color: CanvasText; } }
.buttons { display: flex; gap: 6px; margin-top: 6px; }
.key { flex: 1 1 44px; height: 58px; padding: 0; }
.less { flex: 0 0 44px; }
.plus {
  flex: 2 1 60px; background: var(--accent); color: var(--on-accent);
  border-color: color-mix(in srgb, var(--accent) 50%, var(--ink));
}
fieldset:disabled .buttons { display: none; }
</style>
