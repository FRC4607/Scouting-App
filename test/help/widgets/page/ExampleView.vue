<script setup lang="ts">
// One example of the gallery: a page with its answers, which can be changed.
import { computed, onMounted, provide, reactive, ref, shallowRef } from "vue";
import { AROUND } from "../../../../src/app/form/around.ts";
import PageView from "../../../../src/app/form/PageView.vue";
import { checkAnswers, startAnswers } from "../../../../src/shared/form.ts";
import type { Answer, FormDoc, FormPage, Item } from "../../../../src/shared/types.ts";
import { aroundWith, inMatch } from "../../samples.ts";
import type { Example } from "./examples.ts";

const { example } = defineProps<{ example: Example }>();

const page = shallowRef<FormPage>({ id: "p_example", title: example.name, items: example.items, ...(example.big && { big: true }) });
const doc = computed((): FormDoc => ({ kind: "form", title: "Example", about: "robot", pages: [page.value] }));
const answers = reactive({ ...startAnswers(doc.value), ...example.answers });
provide(AROUND, aroundWith(answers, example.around ?? inMatch));
const wanted = example.want ? example.items.map(item => item.id) : [];
/** For tests: an answer that was changed somewhere else, for example in another tab. */
const changeOutside = (event: CustomEvent<{ question: string; value: Answer }>) => {
  answers[event.detail.question] = event.detail.value;
};
/** For tests: other settings, as somebody sets them in the editor. */
const changeSettings = ({ detail: { question, set } }: CustomEvent<{ question: string; set: Item["set"] }>) => {
  page.value = { ...page.value, items: page.value.items.map(item => (item.id === question ? { ...item, set } : item)) };
};
const picked = ref(""); // the question whose handle was pressed last

const place = ref<HTMLElement>();
onMounted(() => example.start?.(place.value!));
</script>

<template>
  <figure
    class="example" :data-example="example.name" :data-answers="JSON.stringify(answers)" :data-picked="picked"
    @outside="changeOutside" @settings="changeSettings"
  >
    <figcaption>{{ example.name }}</figcaption>
    <div ref="place" class="place" :class="{ phone: example.big }">
      <PageView
        :page="page" :answers="answers" :readonly="example.readonly" :wrong="checkAnswers(doc, answers)" :want="wanted"
        @answer="(question, value) => (answers[question] = value)"
      >
        <template v-if="example.over" #over="{ item, n }">
          <button type="button" class="handle" :aria-label="'Pick ' + item.label" @click="picked = item.id" />
          <template v-if="example.big">
            <b v-if="n === 0" class="tools">Tools</b>
            <b v-if="n === page.items.length - 1" class="add">Add</b>
          </template>
        </template>
      </PageView>
    </div>
  </figure>
</template>

<style scoped>
.example { margin: 0 0 14px; }
figcaption { max-width: 880px; margin-inline: auto; padding: 0 10px; color: var(--soft); font-size: .9em; }
.phone { height: 380px; max-width: 390px; }

.handle { position: absolute; inset: 0; padding: 0; border: 2px dashed var(--ink); border-radius: var(--radius); background: none; }
.tools, .add { position: absolute; right: 12px; padding: 4px 8px; background: var(--ink); color: var(--panel); }
.tools { top: -24px; }
.add { bottom: -20px; }
</style>
