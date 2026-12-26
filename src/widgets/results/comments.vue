<script setup lang="ts">
// What scouts have written: about one team with the last match first, about all teams with the newest first.
import { computed, inject, useTemplateRef } from "vue";
import { focusOn } from "../../app/common/work.ts";
import { ON_PAGE, stays } from "../../app/results/onPage.ts";
import TeamLink from "../../app/results/TeamLink.vue";
import { matchName } from "../../shared/schedule.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const all = computed(() => onPage.results.comments(onPage.team, onPage.results.question(item.set.question)));
const MORE = 20; // with one tap
const more = stays(item.id, 0), shown = computed(() => all.value.slice(0, item.set.most + more.value));
const left = computed(() => all.value.length - shown.value.length);

/** The button can be gone after the tap, so the keyboard goes on at the first comment that was not there before. */
const list = useTemplateRef<HTMLElement>("list");
function showMore() {
  const before = shown.value.length;
  more.value += MORE;
  void focusOn(() => list.value!.children[before] as HTMLElement | undefined);
}
</script>

<template>
  <div class="comments">
    <ul v-if="shown.length" ref="list" class="rows" role="list">
      <li v-for="({ team, match, text, question, scout }, n) in shown" :key="n" tabindex="-1">
        <TeamLink v-if="!onPage.team && team" :team="team">{{ matchName(match ?? "", true) }}</TeamLink>
        <b v-else>{{ matchName(match ?? "", true) }}</b>
        <p>
          <small v-if="question" class="under">{{ question }}</small>
          <span>{{ text }}</span>
        </p>
        <small v-if="scout">{{ scout }}</small>
      </li>
    </ul>
    <small v-else>No comments yet</small>
    <button v-if="left" type="button" class="link" @click="showMore">Show {{ Math.min(MORE, left) }} more</button>
  </div>
</template>

<style scoped>
.comments { margin: 0; }
ul { display: grid; grid-template-columns: auto minmax(0, 1fr) fit-content(30%); }
li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: baseline; gap: 0 10px; }
li:focus { outline: 0; }
span { white-space: pre-line; } /* the lines as the scout has written them */
</style>
