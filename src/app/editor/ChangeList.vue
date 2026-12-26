<script setup lang="ts">
// What a publish would change, line by line, with what that does to saved answers, to the result screens and to the other forms.
import { computed } from "vue";
import { askedIn } from "../../shared/form.ts";
import { questionsIn } from "../../shared/results.ts";
import { list, sentence } from "../../shared/text.ts";
import type { FormDoc, Item, Version } from "../../shared/types.ts";
import { firstColumns } from "../../widgets/results/table.ts";
import { status } from "../common/status.ts";
import { bundle, matchForm } from "../phone/bundle.ts";
import type { Work } from "./whose.ts";

const { work, slug, isFirst } = defineProps<{ work: Work; slug: string; isFirst: boolean }>();

/** The titles of all live result screens with such a tile. */
const screensWith = (isSuch: (tile: Item) => boolean): string[] =>
  bundle.value!.designs.flatMap(({ live: { doc } }) => (doc.kind === "page" && doc.items.some(isSuch) ? doc.title : []));

/** Result screens would go on showing a question that is no longer asked. */
function tilesFor(question?: string): string {
  const titles = question ? screensWith(({ set }) => Object.values(set).flat().includes(question)) : [];
  return titles.length ? list(titles) + (titles.length > 1 ? " still have" : " still has") + " a tile for it. Change it after this is live." : "";
}

/** A table without columns of its own follows the match form, also when its questions have only changed places. */
const columns = computed(() => {
  const form = matchForm.value, { doc } = work;
  const titles = screensWith(({ type, set }) => type === "table" && !set.questions?.length);
  if (form?.slug !== slug || doc.kind !== "form" || !titles.length) return "";
  const live = form.live as Version<FormDoc>, next = { ...live, doc };
  const before = firstColumns(questionsIn([form]));
  const after = firstColumns(questionsIn([{ ...form, live: next, asked: askedIn([live, next]) }]));
  const [fresh, old] = [[after, before], [before, after]].map(([some, others]) =>
    list(some!.filter(({ id }) => !others!.some(q => q.id === id)).map(({ label }) => label)));
  return fresh && old ? sentence(list(titles) + " will show " + fresh + " in the place of " + old) : "";
});

/** A new form does not take the place of another one about the same by itself, and nobody who has made it can know that. */
const beside = computed(() => {
  const { doc } = work;
  if (!isFirst || doc.kind !== "form" || doc.about === "match") return "";
  const all = (status.value?.designs ?? [])
    .filter(one => one.slug === slug || (one.kind === "form" && one.about === doc.about && !one.isAway));
  const others = all.filter(one => one.slug !== slug).map(({ title }) => title), off = "take " + others[0] + " off the phones.";
  if (!others.length) return "";
  if (doc.about === "team") return list([...others, "this form"]) + " will stand side by side under Pits. In Setup you can " + off;
  if (all[0]!.slug === slug) return "Start scouting will open this form, because it stands above " + others[0] + ".";
  return "Start scouting opens " + others[0] + ", because it stands above this one. In Setup you can move this one up or " + off;
});
</script>

<template>
  <ul class="rows changes" aria-label="What changes">
    <li v-for="({ what, about, data, retired }, n) in work.changes" :key="n">
      <b>{{ what }}</b><span>{{ about }}<small class="under">{{ data }} {{ tilesFor(retired) }}</small></span>
    </li>
  </ul>
  <p v-if="columns">{{ columns }}</p>
  <p v-if="beside"><b>{{ beside }}</b></p>
</template>

<style scoped>
li { display: flex; flex-wrap: wrap; gap: 0 12px; }
li > b { flex: 0 0 9em; }
span { flex: 1 1 14em; min-width: 0; }
</style>
