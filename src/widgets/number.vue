<script setup lang="ts">
// A number that is typed, with its unit. While somebody types, the box keeps every sign, because "28." is on its way to 28.5.
import { ref, watch } from "vue";
import { numberFrom } from "../app/common/typed.ts";
import type { Item } from "../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const answer = defineModel<number | string | null>({ required: true });

const MOST = 40; // characters; more than any number has, for a text that is pasted by mistake

const typed = ref<string | null>(null); // null: nobody types, and the box shows the answer

/** What is no number is kept as well: the page flags it, and an admin can still see what the scout meant. */
function type(event: Event) {
  typed.value = (event.target as HTMLInputElement).value;
  answer.value = numberFrom(typed.value);
}
// When the answer changes somewhere else, the box must not go on showing what was typed before.
watch(answer, now => {
  if (typed.value !== null && now !== numberFrom(typed.value)) typed.value = null;
});
</script>

<template>
  <div class="field">
    <input
      type="text" autocomplete="off" enterkeyhint="done"
      :inputmode="item.set.min === null || item.set.min < 0 ? 'text' : item.set.whole ? 'numeric' : 'decimal'"
      :maxlength="MOST" :aria-label="item.label + (item.set.unit ? ', ' + item.set.unit : '')" :aria-invalid="typeof answer === 'string'"
      :value="typed ?? answer ?? ''" @input="type" @blur="typed = null" @keydown.enter="($event.target as HTMLElement).blur()"
    >
    <span v-if="item.set.unit" class="unit" aria-hidden="true">{{ item.set.unit }}</span>
  </div>
</template>

<style scoped>
.field { flex-wrap: wrap; } /* a long unit goes below, so that there is always room to type */
.field input { flex: 1 0 min(4em, 100%); }
.unit { max-width: 100%; color: var(--soft); overflow-wrap: anywhere; }
</style>
