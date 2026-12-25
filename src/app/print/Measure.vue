<script setup lang="ts">
// Draws every question and the headers once where nobody sees them, and says how high they are. Letters can only be measured in the browser.
import { onMounted, onUnmounted, useTemplateRef } from "vue";
import type { FormDoc, Item, Version } from "../../shared/types.ts";
import type { Heights } from "./job.ts";
import { COLUMN, PAPERS } from "./paper.ts";
import PaperHead from "./PaperHead.vue";
import PaperQuestion from "./PaperQuestion.vue";
import { BLANK } from "./stack.ts";
import "./print.css";

defineProps<{ form: Version<FormDoc>; items: Item[] }>();
const emit = defineEmits<{ measured: [heights: Heights] }>();

const FILLED = { ...BLANK, match: "qm1", team: "9980", name: "Name", seat: "red1" } as const;
const WIDE = PAPERS.a4.width / 2 + COLUMN; // px over two columns; a little more on US Letter, which changes no height

const place = useTemplateRef("place");
let last = "";
function measure() {
  const [narrow, wide, narrowFilled, wideFilled, ...items] = [...place.value!.children].map(box => box.getBoundingClientRect().height);
  if (!narrow) return; // while the browser prints, only the pages are laid out, and nothing here has a height
  const heights: Heights = { items, blank: { narrow, wide: wide! }, filled: { narrow: narrowFilled!, wide: wideFilled! } };
  const now = JSON.stringify(heights);
  if (now === last) return;
  last = now;
  emit("measured", heights);
}
const observer = new ResizeObserver(measure); // also when the fonts arrive late
onMounted(() => { for (const box of place.value!.children) observer.observe(box); });
onUnmounted(() => observer.disconnect());
</script>

<template>
  <div class="hidden-place" aria-hidden="true">
    <div ref="place" class="sheet">
      <template v-for="sheet in [BLANK, FILLED]" :key="sheet.name">
        <div v-for="width in [COLUMN, WIDE]" :key="width" class="measured" :style="{ width: width + 'px' }">
          <PaperHead :form="form" :sheet="sheet" />
        </div>
      </template>
      <div v-for="item in items" :key="item.id" class="measured" :style="{ width: COLUMN + 'px' }">
        <PaperQuestion :item="item" :sheet="BLANK" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.hidden-place { position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden; }
.measured { display: flow-root; } /* the space below the header counts */
</style>
