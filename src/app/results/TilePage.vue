<script setup lang="ts">
// Draws a result screen, with everything its tiles need. The result screens show the live one here, and the editor its draft.
import { computed, provide } from "vue";
import type { NewResults } from "../../shared/api.ts";
import { nameOf } from "../../shared/form.ts";
import type { Results } from "../../shared/results.ts";
import type { FormPage, Item, PageDoc } from "../../shared/types.ts";
import PageView from "../form/PageView.vue";
import { bundle } from "../phone/bundle.ts";
import { picture } from "../phone/photos.ts";
import { asOf, coverageFrom, now } from "./data.ts";
import { ON_PAGE } from "./onPage.ts";

const { doc, results, held = [], phones = [], team = null } = defineProps<{
  doc: PageDoc;
  results: Results; // of the reports on this phone, or of made-up ones
  held?: NewResults["held"];
  phones?: NewResults["phones"];
  team?: string | null; // the one the screen is about
}>();
defineSlots<{ over?(props: { item: Item; n: number }): unknown }>();

/** A question about red and blue has the ids of both, and a tile may know it by either one. */
const names = computed(() => results.questions.flatMap(({ ids, label }) => ids.map(id => ({ id, label }))));
const page = computed((): FormPage =>
  ({ id: "tiles", title: doc.title, items: doc.items.map(item => ({ ...item, label: nameOf(item, names.value) })) }));
const coverage = computed(() => coverageFrom(results, held, phones));

provide(ON_PAGE, {
  get page() { return doc; },
  get results() { return results; },
  get team() { return doc.about === "team" ? team : null; },
  get coverage() { return coverage.value; },
  get held() { return held; },
  get phones() { return phones; },
  get seats() { return bundle.value?.seats ?? {}; },
  get isAdmin() { return bundle.value?.me.admin ?? false; },
  get now() { return now.value; },
  get asOf() { return asOf.value; },
  picture,
});
</script>

<template>
  <PageView :page="page" :answers="{}">
    <template v-if="$slots.over" #over="it"><slot name="over" v-bind="it" /></template>
  </PageView>
</template>
