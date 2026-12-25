<script setup lang="ts" generic="T">
// A few answers side by side, one of which always counts, such as No and Yes. When they do not fit into one row they take two.
import { useId } from "vue";

const { label } = defineProps<{ label: string; answers: [value: T, words: string][] }>();
const value = defineModel<T>({ required: true });
const id = useId();
</script>

<template>
  <div class="either">
    <span :id="id">{{ label }}</span>
    <span class="segments" role="group" :aria-labelledby="id">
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
</style>
