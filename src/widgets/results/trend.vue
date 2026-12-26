<script setup lang="ts">
// Match by match: one bar for everything that was seen of a team, in the order of play. A match it did not turn up for keeps its place.
import { computed, inject, onUnmounted, useTemplateRef, watch } from "vue";
import { ON_PAGE } from "../../app/results/onPage.ts";
import { NO_QUESTION, scaleOf } from "../../shared/results.ts";
import { byPlay, matchName } from "../../shared/schedule.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const question = computed(() => onPage.results.question(item.set.question));
const bars = computed(() => {
  const { results, team } = onPage;
  if (!question.value || !team) return [];
  const told = results.told(team, question.value), seen = new Set(told.map(({ match }) => match));
  const out = results.watched(team).missed.filter(match => !seen.has(match)).map(match => ({ match, text: "out", share: null }));
  return [...told, ...out].sort((a, b) => byPlay(a.match, b.match));
});
/** What helps to read the bars, or why there are none. */
const words = computed(() => {
  if (!question.value) return NO_QUESTION;
  return bars.value.length ? scaleOf(question.value) : onPage.results.sum(onPage.team!, question.value).from;
});

/**
 * On a phone there is room for about ten. The last ones say the most, so they come into sight when the tile is drawn, when the phone is
 * turned and when there are new ones. Whoever has scrolled away from them is left in peace.
 */
const row = useTemplateRef<HTMLElement>("row");
let isAtEnd = true;
const look = ({ scrollLeft, clientWidth, scrollWidth }: HTMLElement) => { isAtEnd = scrollLeft + clientWidth > scrollWidth - 20; };
const showEnd = () => { if (isAtEnd) row.value?.scrollTo(row.value.scrollWidth, 0); };
const observer = new ResizeObserver(showEnd);
watch(row, now => {
  observer.disconnect();
  if (now) observer.observe(now);
});
watch(() => bars.value.length, showEnd, { flush: "post" });
onUnmounted(() => observer.disconnect());
</script>

<template>
  <div class="trend">
    <ol v-if="bars.length" ref="row" class="sideways" role="list" @scroll.passive="look(row!)">
      <li v-for="{ match, text, share } in bars" :key="match ?? ''">
        <b v-if="share !== null">{{ text }}</b>
        <i v-if="share !== null" :style="{ '--share': share }" />
        <small v-else>{{ text }}</small>
        <small class="match">{{ matchName(match ?? "", true) }}</small>
      </li>
    </ol>
    <small v-if="words" class="under">{{ words }}</small>
  </div>
</template>

<style scoped>
.trend { margin: 0; }
ol {
  display: grid; grid-auto-flow: column; grid-auto-columns: minmax(max-content, 4em); align-items: end; justify-content: start;
  margin: 0; padding: 0; list-style: none; text-align: center;
}
li { display: grid; justify-items: center; }
b { font-size: max(13px, .9em); line-height: 1.3; font-weight: 650; }
/* Of a 0 there are still 3 px to see. The edge makes every accent visible, also a light yellow. */
i {
  width: 22px; height: calc(3px + 61px * var(--share)); border-radius: 4px 4px 0 0; background: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--ink)); border-bottom: 0;
}
.match { width: 100%; padding: 2px 4px 0; border-top: 1px solid var(--soft); } /* all bars begin at this line */
.under { margin-top: 4px; }
</style>
