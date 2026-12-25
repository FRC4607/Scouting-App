<script setup lang="ts">
// Every question that has no tile of its own on this screen, so that a new one is never invisible.
import { computed, inject } from "vue";
import { ON_PAGE } from "../../app/results/onPage.ts";
import { shownOn } from "../../shared/results.ts";
import { list } from "../../shared/text.ts";
import type { Item } from "../../shared/types.ts";

defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const lines = computed(() => {
  const { results, team } = onPage, shown = shownOn(onPage.page, results.questions);
  return results.questions.filter(({ id }) => !shown.has(id)).map(q => ({ ...q, ...results.sum(team ?? "", q) }));
});
const forms = computed(() => [...new Set(lines.value.map(({ form }) => form))].map(form => lines.value.filter(line => line.form === form)));

/** When all answers of a form are missing for one of these reasons, it holds for the whole form, and one line says it. */
const FOR_ALL = /^(No report yet|Did not play in)/;
const whyNone = (those: typeof lines.value): string => (those.every(({ from }) => FOR_ALL.test(from)) ? those[0]!.from : "");
/** The title of the form says it already. */
const withoutPits = (from: string) => from.replace(/^From the pits(, )?/, "");
/** What a scout has left empty says nothing about the robot, so all of it shares one line. */
const isEmpty = ({ from }: (typeof lines.value)[number]) => withoutPits(from) === "No answer";
</script>

<template>
  <div class="rest">
    <p v-if="!forms.length">Nothing else. Every answer has its place on this screen already.</p>
    <section v-for="those in forms" :key="those[0]!.form">
      <p v-if="whyNone(those)"><b>{{ those[0]!.title }}:</b> {{ whyNone(those) }}</p>
      <template v-else>
        <b v-if="those.length > 1 || those[0]!.label !== those[0]!.title" class="title">{{ those[0]!.title }}</b>
        <dl>
          <div v-for="{ id, label, text, from } in those.filter(line => !isEmpty(line))" :key="id">
            <dt>{{ label }}</dt>
            <dd>{{ text }} <small>{{ withoutPits(from) }}</small></dd>
          </div>
        </dl>
        <small v-if="those.some(isEmpty)">No answer to {{ list(those.filter(isEmpty).map(({ label }) => label)) }}</small>
      </template>
    </section>
  </div>
</template>

<style scoped>
.rest { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin-top: 0; }
.title { color: var(--soft); font-size: max(13px, .86em); font-weight: 650; }
dl { columns: 2 320px; column-gap: 28px; margin: 2px 0 0; }
dl div {
  display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 12px; padding: 5px 0; border-top: 1px solid var(--line);
  break-inside: avoid;
}
dt { overflow-wrap: anywhere; }
dd { max-width: 100%; margin: 0 0 0 auto; font-weight: 600; overflow-wrap: anywhere; } /* a long answer takes the whole width */
small { font-weight: 400; }
</style>
