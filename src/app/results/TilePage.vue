<script setup lang="ts">
// Draws a result screen, with everything its tiles need. The result screens show the live one here, and the editor its draft.
import { computed, provide } from "vue";
import type { Coverage } from "../../shared/coverage.ts";
import { nameOf } from "../../shared/form.ts";
import type { Results } from "../../shared/results.ts";
import type { FormPage, Item, PageDoc } from "../../shared/types.ts";
import PageView from "../form/PageView.vue";
import { bundle, isAdmin } from "../phone/bundle.ts";
import { picture } from "../phone/photos.ts";
import { asOf, phones } from "./data.ts";
import { ON_PAGE } from "./onPage.ts";

const { doc, results, coverage, team = null } = defineProps<{
  doc: PageDoc;
  results: Results; // of the reports on this phone, or of made-up ones
  coverage: Coverage | null;
  team?: string | null; // the one the screen is about
}>();
defineSlots<{ over?(props: { item: Item; n: number }): unknown }>();

const page = computed((): FormPage =>
  ({ id: "tiles", title: doc.title, items: doc.items.map(item => ({ ...item, label: nameOf(item, results.questions) })) }));

provide(ON_PAGE, {
  get page() { return doc; },
  get results() { return results; },
  get team() { return doc.about === "team" ? team : null; },
  get coverage() { return coverage; },
  get phones() { return phones.value; },
  get seats() { return bundle.value?.seats ?? {}; },
  get isAdmin() { return isAdmin.value; },
  get asOf() { return asOf.value; },
  picture,
});
</script>

<template>
  <PageView :page="page" :answers="{}">
    <template v-if="$slots.over" #over="it"><slot name="over" v-bind="it" /></template>
  </PageView>
</template>
