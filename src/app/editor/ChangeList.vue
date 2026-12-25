<script setup lang="ts">
// What a publish would change, line by line, with what that does to saved answers, and how much of it is the work of somebody else.
import { computed } from "vue";
import { list } from "../../shared/text.ts";
import { now } from "../common/status.ts";
import { ago } from "../common/times.ts";
import { bundle } from "../phone/bundle.ts";
import type { Work } from "./whose.ts";

const { work, isFirst } = defineProps<{ work: Work; isFirst: boolean }>();

const whose = computed(() => {
  const { changes, theirs, who, lastAt } = work, when = ago(lastAt, now.value);
  if (!who) return "";
  if (!theirs || isFirst) return who + " worked on it too, last " + when + ".";
  const which = theirs < changes.length ? theirs + " of these changes " + (theirs > 1 ? "are" : "is") : "All of this is";
  return which + " by " + who + ", the last one " + when + ".";
});

/** Result screens would go on showing a question that is no longer asked. */
function screensWith(question?: string): string {
  const docs = bundle.value!.designs.flatMap(({ live: { doc } }) => (doc.kind === "page" ? doc : []));
  const titles = docs.filter(({ items }) => items.some(({ set }) => Object.values(set).flat().includes(question))).map(({ title }) => title);
  return question && titles.length ? list(titles) + " still " + (titles.length > 1 ? "have" : "has") + " a tile for it. Change it after this is live." : "";
}
</script>

<template>
  <p v-if="whose">{{ whose }}</p>
  <ul class="rows changes" aria-label="What changes">
    <li v-for="({ what, about, data, retired }, n) in work.changes" :key="n">
      <b>{{ what }}</b><span>{{ about }}<small class="under">{{ data }} {{ screensWith(retired) }}</small></span>
    </li>
  </ul>
</template>

<style scoped>
li { display: flex; flex-wrap: wrap; gap: 0 12px; }
b { flex: 0 0 9em; }
span { flex: 1 1 14em; min-width: 0; }
</style>
