<script setup lang="ts">
// One page of paper with its sheets, each at its place, and dashed lines where the page is cut.
import { computed } from "vue";
import type { Job } from "./job.ts";
import { COLUMN, EDGE } from "./paper.ts";
import PaperHead from "./PaperHead.vue";
import PaperQuestion from "./PaperQuestion.vue";
import type { Page } from "./stack.ts";
import "./print.css";

const { job, page } = defineProps<{ job: Job; page: Page }>();

const side = computed(() => (job.paper.width / 2 - COLUMN) / 2); // px left and right of every column
const parts = computed(() => job.plan.parts);
const number = computed(() => (parts.value.length > 1 ? "page " + (page.part + 1) + " of " + parts.value.length : undefined));
</script>

<template>
  <div class="paper" :class="'with' + job.plan.perPage" :style="{ width: job.paper.width + 'px', height: job.paper.height + 'px' }">
    <div v-for="(sheet, place) in page.places" :key="place" class="sheet" :style="{ padding: EDGE + 'px ' + side + 'px' }">
      <template v-if="sheet">
        <PaperHead :form="job.form" :sheet="sheet" :page="number" />
        <div class="columns">
          <div v-for="(column, n) in parts[page.part]" :key="n" :style="{ width: COLUMN + 'px' }">
            <div :style="{ zoom: column.zoom }">
              <PaperQuestion v-for="at in column.blocks" :key="at" :item="job.items[at]!" :sheet="sheet" :more="column.lines" />
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.paper { position: relative; display: grid; background: #fff; color: #000; }
.with4 { grid-template: 1fr 1fr / 1fr 1fr; }
.with2 { grid-template: 1fr 1fr / 1fr; }
.sheet { min-width: 0; min-height: 0; }
.columns { display: flex; justify-content: space-between; }

/* Where to cut. */
.with2::before, .with4::before { content: ""; position: absolute; top: 50%; width: 100%; border-top: 1px dashed; }
.with4::after { content: ""; position: absolute; left: 50%; height: 100%; border-left: 1px dashed; }
</style>
