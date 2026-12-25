<script setup lang="ts">
// A form that fills the screen, put together the way scouts see it. Nothing is saved.
import { computed, provide, reactive, ref } from "vue";
import { AROUND } from "../../../../src/app/form/around.ts";
import Bumper from "../../../../src/app/form/Bumper.vue";
import CountCheck from "../../../../src/app/form/CountCheck.vue";
import { Icon } from "../../../../src/app/style/icons.ts";
import PageView from "../../../../src/app/form/PageView.vue";
import { rest, resting } from "../../../../src/app/common/rest.ts";
import Undo from "../../../../src/app/form/Undo.vue";
import { checkAnswers, questionsOf, startAnswers } from "../../../../src/shared/form.ts";
import type { Answer, Answers, FormDoc, Seat } from "../../../../src/shared/types.ts";
import { aroundWith, inMatch } from "../../samples.ts";

const { doc, filled } = defineProps<{
  doc: FormDoc;
  filled: Answers; // what was answered before
  team: string | null;
  name: string;
  match: string | null;
  seat: Seat | null;
  planned?: string; // the team that the schedule has
}>();

/* ---------- answers ---------- */

const answers = reactive<Answers>({ ...startAnswers(doc), ...filled });
const taps = ref<[question: string, before: Answer][]>([]);
const touched = reactive(new Set<string>());
const untapped = computed(() => questionsOf(doc).map(item => item.id).filter(id => !touched.has(id)));

function answer(question: string, value: Answer) {
  if (page.value.big) taps.value.push([question, answers[question] ?? null]);
  touched.add(question);
  answers[question] = value;
}
function undo() {
  const [question, before] = taps.value.pop()!;
  answers[question] = before;
}

provide(AROUND, aroundWith(answers, inMatch));

/* ---------- pages ---------- */

const open = ref(0);
const page = computed(() => doc.pages[open.value]!);
const next = computed(() => doc.pages[open.value + 1]);
function turnTo(n: number) {
  open.value = n;
  void rest();
}
</script>

<template>
  <div class="screen" :inert="resting" :data-answers="JSON.stringify(answers)" :data-untapped="JSON.stringify(untapped)">
    <Bumper :team="team" :name="name" :match="match" :seat="seat" :title="doc.title" :planned="planned">
      <button type="button" aria-label="Back"><Icon name="left" :size="26" /></button>
    </Bumper>
    <nav v-if="doc.pages.length > 1" class="tabs" aria-label="Pages of this form">
      <button v-for="({ id, title }, n) in doc.pages" :key="id" type="button" :aria-current="n === open ? 'page' : undefined" @click="turnTo(n)">
        {{ title }}
      </button>
    </nav>
    <main :key="page.id" class="screen-body">
      <h1 class="hidden-text" tabindex="-1">{{ doc.title }}, {{ page.title }}</h1>
      <CountCheck v-if="!next && !page.big" :doc="doc" :answers="answers" :untapped="untapped" @answer="answer" />
      <PageView :page="page" :answers="answers" :wrong="checkAnswers(doc, answers)" @answer="answer" />
    </main>
    <footer class="savebar">
      <Undo v-if="page.big" :doc="doc" :answers="answers" :taps="taps" @undo="undo" />
      <button v-if="next" type="button" class="main" @click="turnTo(open + 1)">Next: {{ next.title }}</button>
      <button v-else type="button" class="main">Save report</button>
    </footer>
  </div>
</template>
