<script setup lang="ts">
// Sheets for pen and paper, in case the phones cannot be used. They are drawn from the live form on this phone, so they need no signal.
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch, watchEffect } from "vue";
import { count } from "../../shared/text.ts";
import type { FormDoc, Version } from "../../shared/types.ts";
import { nameWindow } from "../common/lookup.ts";
import { resting } from "../common/rest.ts";
import { bundle, isAdmin } from "../phone/bundle.ts";
import { Icon } from "../style/icons.ts";
import Choices from "./Choices.vue";
import { FIRST_CHOICE, inWords, itemsOnPaper, jobOf, type Choice, type Heights, type Job } from "./job.ts";
import Measure from "./Measure.vue";
import PaperPage from "./PaperPage.vue";

const { slug } = defineProps<{ slug: string }>();

const form = computed(() => {
  const live = bundle.value?.designs.find(design => design.slug === slug)?.live;
  return live?.doc.kind === "form" ? (live as Version<FormDoc>) : null;
});
const title = computed(() => (form.value ? form.value.doc.title + " sheets" : "Nothing to print"));
nameWindow(() => title.value); // a page that is saved as a PDF gets this name

const event = computed(() => bundle.value?.event ?? null);
const choice = ref<Choice>(FIRST_CHOICE);

const items = computed(() => (form.value ? itemsOnPaper(form.value.doc) : []));
const measured = shallowRef<{ version: string; heights: Heights } | null>(null);
const job = shallowRef<Job | null>(null);
watchEffect(() => {
  if (!form.value) job.value = null;
  else if (measured.value?.version === form.value.id) job.value = jobOf(form.value, measured.value.heights, event.value, choice.value);
  // Else a new version has just arrived. The one before stays on the screen until the new one is measured.
});

/* ---------- the picture of the first page ---------- */

const picture = useTemplateRef("picture");
const room = ref(0); // px it may be wide
const observer = new ResizeObserver(() => { room.value = picture.value?.clientWidth ?? 0; });
watch(picture, now => { if (now) observer.observe(now); });
onUnmounted(() => observer.disconnect());

/* ---------- printing ---------- */

// The pages for the printer stand beside the app and are only seen on paper.
// They are made when printing starts and not before, because hundreds of pages take a while.
const made = shallowRef<Job | null>(null); // as it was when printing started, whatever happens on the screen meanwhile
const make = () => { made.value = job.value; };
onMounted(() => addEventListener("beforeprint", make)); // for those who print from the menu of the browser
onUnmounted(() => removeEventListener("beforeprint", make));

const canPrint = "print" in window;
const isBusy = ref(false);
async function print() {
  if (isBusy.value) return;
  isBusy.value = true;
  await new Promise(done => setTimeout(done, 50)); // so the button says it first
  make();
  await nextTick(); // the browser stops everything else while its print window is open
  window.print();
  isBusy.value = false;
}
</script>

<template>
  <div class="screen" :inert="resting">
    <header>
      <a class="back" :href="isAdmin ? '/setup' : '/'" aria-label="Back"><Icon name="left" :size="26" /></a>
      <h1 tabindex="-1">{{ title }}</h1>
    </header>

    <main class="screen-body">
      <p v-if="!form" class="missing">This phone has no such form. Go back and pick another one.</p>
      <template v-else>
        <Measure :key="form.id" :form="form" :items="items" @measured="measured = { version: form.id, heights: $event }" />
        <div v-if="job" class="sides">
          <Choices v-model="choice" :job="job" :event="event" />
          <div
            ref="picture" class="preview" role="img" aria-label="The first page" :style="{ aspectRatio: job.paper.width / job.paper.height }"
          >
            <div class="small" :style="{ transform: 'scale(' + room / job.paper.width + ')' }">
              <PaperPage v-if="job.pages[0]" :job="job" :page="job.pages[0]" />
            </div>
          </div>
        </div>
      </template>
    </main>

    <footer v-if="job">
      <p>
        <b role="status">{{ inWords(job) }}</b>
        {{ job.isFilled ? "" : "Choose the number of copies in the print window." }}
        {{ job.plan.parts.length > 1 ? "" : "Print on one side of the paper only." }}
      </p>
      <button v-if="canPrint" type="button" class="main" :aria-disabled="isBusy" @click="print">
        {{ isBusy ? "Making the pages" : "Print " + count(job.pages.length, "page") }}
      </button>
      <p v-else>This browser cannot print. Open this screen on a laptop.</p>

      <Teleport to="body">
        <div class="papers">
          <component :is="'style'">@page { size: {{ job.paper.size }}; margin: 0; }</component>
          <template v-if="made"><PaperPage v-for="(page, n) in made.pages" :key="n" :job="made" :page="page" /></template>
        </div>
      </Teleport>
    </footer>
  </div>
</template>

<style scoped>
header, .sides, footer { width: 100%; max-width: var(--screen); margin-inline: auto; }
header { display: flex; align-items: center; gap: 4px; padding: 8px 12px 4px 4px; }
.back { display: grid; place-items: center; flex: none; width: 44px; height: 44px; }
h1 { min-width: 0; overflow-wrap: anywhere; }
.missing { padding: 12px; }

.sides { display: grid; gap: 14px; padding: 4px 12px 14px; }
/* A page of paper, made as small as the screen needs it. */
.preview { position: relative; overflow: hidden; background: #fff; outline: var(--edge) solid var(--line); }
.small { position: absolute; transform-origin: 0 0; }

footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; padding: 8px 12px 10px; }
footer p { flex: 1 1 260px; line-height: 1.25; }
.main { flex: 1 1 200px; }

@media (min-width: 760px) {
  .sides { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
}
</style>

<style>
.papers { display: none; }
@media print {
  .papers { display: block; }
  .papers > .paper { break-after: page; }
  .papers > .paper:last-child { break-after: auto; }
  body:has(> .papers) > :not(.papers) { display: none !important; }
  body:has(> .papers) { background: none; }
  :root:has(> body > .papers) { color-scheme: light !important; } /* or a dark look leaves a dark line at the edge of the paper */
}
</style>
