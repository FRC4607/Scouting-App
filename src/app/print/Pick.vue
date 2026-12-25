<script setup lang="ts" generic="T">
// One choice out of a few, as buttons side by side.
import { useId } from "vue";

defineProps<{
  label: string;
  options: (readonly [value: T, words: string])[];
  help?: string;
}>();
const picked = defineModel<T>({ required: true });
const id = useId();
</script>

<template>
  <section class="card">
    <h2 :id="id">{{ label }}</h2>
    <div class="keys" :class="{ many: options.length > 4 }" role="group" :aria-labelledby="id">
      <button
        v-for="[value, words] in options" :key="words" type="button" class="key" :aria-pressed="picked === value"
        @click="picked = value"
      >
        {{ words }}
      </button>
    </div>
    <small v-if="help">{{ help }}</small>
  </section>
</template>

<style scoped>
.card { display: grid; gap: 6px; }
h2 { font: 650 1em/1.35 var(--words); }
.keys { display: flex; flex-wrap: wrap; gap: 6px; }
.key { flex: 1 1 auto; }
.many { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.many .key:first-child { grid-column: 1 / -1; }
small { line-height: 1.3; }
</style>
