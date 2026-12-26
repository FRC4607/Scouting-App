<script setup lang="ts" generic="T">
// A few answers side by side, such as No and Yes. When they do not fit into one row they take two. As long as none of them is picked, each
// has an edge of its own, or nobody would see that they can be tapped.
import { useId } from "vue";

const { label } = defineProps<{
  label: string;
  answers: [value: T, words: string][];
  about?: string; // id of the words that explain it
}>();
const value = defineModel<T>({ required: true });
const id = useId();
</script>

<template>
  <div class="either" :class="{ unpicked: !answers.some(([one]) => one === value) }">
    <span :id="id">{{ label }}</span>
    <span class="segments" role="group" :aria-labelledby="id" :aria-describedby="about">
      <button
        v-for="[one, words] in answers" :key="words" type="button" :aria-label="words + ', ' + label" :aria-pressed="value === one"
        @click="value = one"
      >
        {{ words }}
      </button>
    </span>
  </div>
</template>

<style scoped>
.either { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; font-weight: 650; }
.segments { flex-wrap: wrap; }
.unpicked .segments { gap: 8px; padding: 0; border: 0; background: none; }
.unpicked button { border: var(--edge) solid var(--soft); background: var(--ground); }
</style>
