<script setup lang="ts">
// What this phone needs to work without signal, with a check for everything it has.
import { Icon } from "../style/icons.ts";
import { hasLooked, type Point } from "./readiness.ts";

defineProps<{ points: Point[] }>();
</script>

<template>
  <ul role="list">
    <li v-for="{ words, isDone, help } in points" :key="words">
      <i :class="{ done: isDone }"><Icon :name="isDone ? 'check' : 'clock'" :size="16" /></i>
      <span>
        {{ words }} <span class="hidden-text">{{ isDone ? "is done" : hasLooked ? "is missing" : "is not there yet" }}</span>
        <small v-if="!isDone && hasLooked">{{ help }}</small>
      </span>
    </li>
  </ul>
</template>

<style scoped>
ul { margin: 0; padding: 0; list-style: none; }
li { display: flex; gap: 10px; padding: 5px 0; }
i {
  display: grid; place-items: center; flex: none; width: 26px; height: 26px; border: var(--edge) solid var(--line); border-radius: 99px;
}
i.done { background: var(--ink); color: var(--panel); border-color: var(--ink); }
li > span { min-width: 0; padding-top: 2px; }
small { display: block; }
</style>
