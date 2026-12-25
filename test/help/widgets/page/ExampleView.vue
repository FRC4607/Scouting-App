<script setup lang="ts">
// One example of the gallery: a page with its answers, which can be changed.
import { onMounted, provide, reactive, ref } from "vue";
import { AROUND } from "../../../../src/app/form/around.ts";
import PageView from "../../../../src/app/form/PageView.vue";
import { checkAnswers, startAnswers } from "../../../../src/shared/form.ts";
import type { Answer, FormDoc, FormPage } from "../../../../src/shared/types.ts";
import { aroundWith, inMatch } from "../../samples.ts";
import type { Example } from "./examples.ts";

const { example } = defineProps<{ example: Example }>();

const page: FormPage = { id: "p_example", title: example.name, items: example.items, ...(example.big && { big: true }) };
const doc: FormDoc = { kind: "form", title: "Example", about: "robot", pages: [page] };
const answers = reactive({ ...startAnswers(doc), ...example.answers });
provide(AROUND, aroundWith(answers, example.around ?? inMatch));
const wanted = example.want ? example.items.map(item => item.id) : [];
/** For tests: an answer that was changed somewhere else, for example in another tab. */
const changeOutside = (event: CustomEvent<{ question: string; value: Answer }>) => {
  answers[event.detail.question] = event.detail.value;
};

const place = ref<HTMLElement>();
onMounted(() => example.start?.(place.value!));
</script>

<template>
  <figure class="example" :data-example="example.name" :data-answers="JSON.stringify(answers)" @outside="changeOutside">
    <figcaption>{{ example.name }}</figcaption>
    <div ref="place" class="place" :class="{ phone: example.big }">
      <PageView
        :page="page" :answers="answers" :readonly="example.readonly" :wrong="checkAnswers(doc, answers)" :want="wanted"
        @answer="(question, value) => (answers[question] = value)"
      />
    </div>
  </figure>
</template>

<style scoped>
.example { margin: 0 0 14px; }
figcaption { max-width: 880px; margin-inline: auto; padding: 0 10px; color: var(--soft); font-size: .9em; }
.phone { height: 380px; max-width: 390px; }
</style>
