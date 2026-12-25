<script setup lang="ts">
// Pick one option from a list, or several. The extra button, such as Not sure, never stands next to an option.
import { computed } from "vue";
import { NA, type Item } from "../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const answer = defineModel<string | string[] | null>({ required: true });

const picked = computed(() => (Array.isArray(answer.value) ? answer.value : answer.value === null ? [] : [answer.value]));

/** The second tap on the same answer takes it away again. */
function pick(id: string) {
  const on = picked.value.includes(id);
  if (!item.set.many || id === NA) {
    answer.value = on ? null : id;
    return;
  }
  // Always in the order of the form, so the same answer looks the same in every table.
  const several = (item.options ?? []).map(o => o.id).filter(o => (o === id ? !on : picked.value.includes(o)));
  answer.value = several.length ? several : null;
}
</script>

<template>
  <div class="options">
    <small v-if="item.set.many">Pick one or more.</small>
    <button
      v-for="option in item.options" :key="option.id" type="button" class="key" :aria-label="option.label + ', ' + item.label"
      :aria-pressed="picked.includes(option.id)" @click="pick(option.id)"
    >
      {{ option.label }}
    </button>
    <button
      v-if="item.set.extra" type="button" class="key extra" :aria-label="item.set.extra + ', ' + item.label"
      :aria-pressed="answer === NA" @click="pick(NA)"
    >
      {{ item.set.extra }}
    </button>
  </div>
</template>

<style scoped>
.options { display: flex; flex-wrap: wrap; gap: 6px; }
small { flex-basis: 100%; }
.key { flex: 1 1 auto; padding-inline: 12px; }
.extra { border-style: dashed; }
.extra[aria-pressed="true"] { border-style: solid; }
</style>
