<script setup lang="ts">
// Name, logo and colors of the app. What is changed here shows on the canvas at once, and on the phones after a publish.
import { computed, inject } from "vue";
import { LARGEST_LOGO } from "../../shared/check.ts";
import { editsTo } from "../../shared/draft.ts";
import type { LookDoc } from "../../shared/types.ts";
import Outcome from "../common/Outcome.vue";
import { useWork } from "../common/work.ts";
import { shrink } from "../phone/photos.ts";
import { contrast, lookVars } from "../style/look.ts";
import { LOOKS } from "../style/looks.ts";
import { EDITING } from "./editing.ts";
import PanelHead from "./PanelHead.vue";
import PickFile from "./PickFile.vue";

const { draft } = inject(EDITING)!;
const look = computed(() => draft.doc.value as LookDoc);
/** isTyped: letters, or a color somebody is still moving. All of it is one step for Undo then. */
const change = (values: Partial<LookDoc>, isTyped = false) => draft.make(editsTo(look.value, { ...look.value, ...values }), isTyped);
const valueOf = (event: Event) => (event.target as HTMLInputElement).value;

/* ---------- logo ---------- */

const { busy, outcome, run } = useWork();
const LONGEST = 192; // px. The largest place where it stands is the one before the app has opened
/** Every phone gets it with every download of the forms. So it is made smaller and smaller until it fits. */
const takeLogo = (picked: File) => run(async () => {
  const type = picked.type === "image/jpeg" ? picked.type : "image/png"; // nobody can see through a photo, and as a JPEG it stays sharp
  let picture: Blob = picked;
  for (let longest = LONGEST; ; longest *= 0.75) {
    const bytes = await shrink(picture, longest, type).catch(() => { throw new Error("This browser cannot open that file as a picture. Pick a PNG or a JPEG."); });
    const logo = "data:" + type + ";base64," + btoa(Array.from(new Uint8Array(bytes), byte => String.fromCharCode(byte)).join(""));
    if (logo.length <= LARGEST_LOGO) return change({ logo });
    picture = new Blob([bytes]);
  }
});

/* ---------- colors and shapes ---------- */

const COLORS = {
  "#f2b45f": "Orange", "#ffd60a": "Yellow", "#1f7a4d": "Green", "#0b5cad": "Blue", "#7b4bb3": "Purple", "#c4161c": "Red", "#1b1814": "Black", "#ffffff": "White",
};
const words = computed(() => {
  const { "--on-accent": color } = lookVars(look.value), ratio = contrast(color!, look.value.accent);
  return "Its words are " + (color === "#ffffff" ? "white" : "black") + " and " + (ratio < 7 ? "easy" : "very easy") + " to read, contrast " + ratio.toFixed(1) + " to 1.";
});
const CORNERS = { Square: 2, Soft: 6, Round: 12 };
const SIZES = { Normal: "normal", Large: "large" } as const;
</script>

<template>
  <PanelHead title="Look" />
  <div class="stack look">
    <label class="stack">
      <b>Name of the app</b>
      <span class="field">
        <input
          type="text" maxlength="40" autocomplete="off" :value="look.app" :aria-invalid="!look.app.trim()"
          @input="change({ app: valueOf($event) }, true)"
        >
      </span>
    </label>

    <div class="stack" role="group" aria-label="Logo">
      <b>Logo</b>
      <div class="keys">
        <img v-if="look.logo" :src="look.logo" width="46" height="46" alt="The logo now">
        <PickFile accept="image/*" :aria-disabled="busy" @pick="takeLogo">{{ busy ? "One moment" : "Choose a picture" }}</PickFile>
        <button v-if="look.logo" type="button" class="key" aria-label="Remove the logo" @click="change({ logo: '' })">Remove</button>
      </div>
      <Outcome :outcome="outcome" />
      <small>A new name and logo do not change the icon on the home screen of a phone.</small>
    </div>

    <div class="stack" role="group" aria-label="Start from">
      <b>Start from</b>
      <div class="looks">
        <button v-for="(ready, id) in LOOKS" :key="id" type="button" :aria-pressed="look.preset === id" @click="change(ready.look)">
          <span class="sample" :style="{ background: ready.look.ground, borderColor: ready.look.line }">
            <i v-for="part in (['panel', 'accent', 'ink'] as const)" :key="part" :style="{ background: ready.look[part], borderColor: ready.look.line }" />
          </span>
          {{ ready.name }}
        </button>
      </div>
    </div>

    <div class="stack" role="group" aria-label="Button color">
      <b>Button color</b>
      <div class="colors">
        <button
          v-for="(name, color) in COLORS" :key="color" type="button" :title="name" :aria-pressed="look.accent === color"
          :style="{ background: color }" @click="change({ accent: color })"
        />
      </div>
      <label class="other" :class="{ picked: !(look.accent in COLORS) }">
        <input type="color" :value="look.accent" @input="change({ accent: valueOf($event) }, true)"> Another color
      </label>
      <small>{{ words }} Alliance red and blue never change, so everybody knows which robot it is.</small>
    </div>

    <div class="stack" role="group" aria-label="Corners">
      <b>Corners</b>
      <div class="segments">
        <button v-for="(radius, name) in CORNERS" :key="name" type="button" :aria-pressed="look.radius === radius" @click="change({ radius })">{{ name }}</button>
      </div>
    </div>
    <div class="stack" role="group" aria-label="Text size">
      <b>Text size</b>
      <div class="segments">
        <button v-for="(size, name) in SIZES" :key="name" type="button" :aria-pressed="look.size === size" @click="change({ size })">{{ name }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.look { gap: 18px; }
.look > .stack { gap: 6px; }
img { object-fit: contain; }
.segments button { flex: 1; }

.looks { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.looks button {
  display: grid; gap: 4px; padding: 5px 5px 7px; border: 2px solid transparent; border-radius: calc(var(--radius) * .75);
  background: none; font-weight: 600; cursor: pointer;
}
.looks [aria-pressed="true"], .colors [aria-pressed="true"], .picked input { border-color: var(--ink); box-shadow: inset 0 0 0 2px var(--panel); }
.sample { display: flex; align-items: end; justify-content: center; gap: 4px; height: 52px; padding: 7px; border: 1px solid; border-radius: 6px; }
.sample i { flex: 0 1 16px; height: 60%; border: 1px solid; border-radius: 3px; }
.sample i:first-child { height: 100%; }

.colors { display: grid; grid-template-columns: repeat(4, 46px); gap: 8px; }
.sample, .sample i, .colors button { forced-color-adjust: none; } /* here the color is what somebody wants to see, also in a contrast theme */
.colors button, .other input { width: 46px; height: 46px; padding: 0; border: 2px solid var(--line); border-radius: calc(var(--radius) * .6); cursor: pointer; }
.other { display: flex; align-items: center; gap: 8px; cursor: pointer; }
.other input { padding: 5px; background: none; font-size: 16px; }
</style>
