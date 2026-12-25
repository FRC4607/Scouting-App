<script setup lang="ts">
// Every report that is missing. Those that are in the same place stand together, because one phone or one scout can have many of them.
import { computed, inject } from "vue";
import { ON_PAGE } from "../../app/results/onPage.ts";
import Where from "../../app/results/Where.vue";
import { Icon } from "../../app/style/icons.ts";
import type { Cell } from "../../shared/coverage.ts";
import { matchName } from "../../shared/schedule.ts";
import { count } from "../../shared/text.ts";
import type { Item } from "../../shared/types.ts";

defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!, coverage = computed(() => onPage.coverage);

const isWriting = ({ state }: Cell) => state === "being written";
const writing = computed(() => coverage.value!.notIn.filter(isWriting));
/** They stand in the order of the last match of each. */
const groups = computed(() => {
  const all = new Map<string, Cell[]>();
  for (const cell of coverage.value!.notIn.filter(cell => !isWriting(cell))) {
    const place = [cell.state, cell.scout, cell.seat].join();
    all.set(place, [...(all.get(place) ?? []), cell]);
  }
  return [...all.values()];
});
const last = computed(() => matchName(coverage.value!.matches[coverage.value!.played - 1]!.key, true));
</script>

<template>
  <div class="stack">
    <p v-if="!coverage?.matches.length">Without a schedule nobody can say what is missing.</p>
    <p v-else-if="!coverage.played">No match is over yet.</p>
    <template v-else>
      <p v-if="!coverage.notIn.length" class="line"><span class="mark solid" />Nothing is missing. Every report up to {{ last }} is in.</p>
      <ul v-if="groups.length" class="rows">
        <li v-for="cells in groups" :key="cells[0]!.match + cells[0]!.seat"><Where :cells="cells" /></li>
      </ul>
      <p v-if="writing.length" class="line">
        <span class="mark"><Icon name="clock" :size="18" /></span>
        {{ last }} has just ended. {{ count(writing.length, "report is", "reports are") }} still being written.
      </p>
      <template v-if="coverage.strange.length">
        <b>Something does not fit</b>
        <ul class="rows">
          <li v-for="cell in coverage.strange" :key="cell.match + cell.seat"><Where :cells="[cell]" /></li>
        </ul>
      </template>
      <small v-if="groups.length && !onPage.isAdmin">Is one of them yours? Look under My reports on your phone.</small>
    </template>
  </div>
</template>

<style scoped>
.stack { margin-top: 0; }
.line { display: flex; align-items: center; gap: 10px; font-weight: 600; }
</style>
