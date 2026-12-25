<script setup lang="ts">
// The photos of a robot, most of them from the pits. A tap shows one large.
import { computed, inject, onUnmounted, ref } from "vue";
import Sheet from "../../app/common/Sheet.vue";
import Shot from "../../app/form/Shot.vue";
import { online } from "../../app/phone/api.ts";
import { ON_PAGE } from "../../app/results/onPage.ts";
import { Icon } from "../../app/style/icons.ts";
import { matchName } from "../../shared/schedule.ts";
import type { Item } from "../../shared/types.ts";

interface Photo {
  id: string;
  question: string; // its words, and the match when it is not from the pits
  n: number; // 1 for the first one of this question
  scout: string; // who took it; empty for everybody who is not an admin
}
const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const photos = computed(() => {
  const { results, team } = onPage, all = results.questions.filter(({ kind }) => kind === "photos");
  const those = item.set.question ? all.filter(q => q === results.question(item.set.question)) : all;
  const from = (id: string, question: string) => results.rows.find(({ answers }) => (answers[question] as string[] | null)?.includes(id));
  return those.flatMap(q => results.told(team ?? "", q).flatMap(({ match, value }) => (value as string[]).map((id, n): Photo =>
    ({ id, question: q.label + (match ? ", " + matchName(match, true) : ""), n: n + 1, scout: from(id, q.id)?.scout ?? "" }))));
});

/* ---------- one of them large ---------- */

const large = ref<Photo | null>(null);
// People close a large photo with the button of the phone that goes back. So it has a place of its own in the history of the browser.
function open(photo: Photo) {
  large.value = photo;
  history.pushState(null, "");
}
function close() {
  large.value = null;
  history.back();
}
const wentBack = () => { large.value = null; };
addEventListener("popstate", wentBack);
onUnmounted(() => removeEventListener("popstate", wentBack));
</script>

<template>
  <div class="gallery">
    <small v-if="!photos.length">No photos yet</small>
    <ul v-else role="list">
      <li v-for="photo in photos" :key="photo.id">
        <button type="button" aria-haspopup="dialog" @click="open(photo)">
          <!-- With this role the words in it belong to the name of the button. -->
          <Shot :id="photo.id" name="" role="presentation" :picture="onPage.picture">
            <Icon :name="online ? 'phone' : 'wifioff'" />{{ online ? "Not sent yet" : "Needs signal" }}
          </Shot>
          {{ photo.question }}<span class="hidden-text"> photo {{ photo.n }}</span>
        </button>
      </li>
    </ul>
    <Sheet v-if="large" class="large" :title="[onPage.team, large.question].join(', ')" @close="close">
      <Shot :id="large.id" :name="large.question + ', photo ' + large.n" :picture="onPage.picture">
        <template v-if="online">
          <Icon name="phone" />This photo is still on {{ large.scout ? large.scout + "’s phone" : "the phone that took it" }}.
          Take it to a signal and open the app there.
        </template>
        <template v-else><Icon name="wifioff" />Photos need signal. This one comes by itself when there is some.</template>
      </Shot>
      <button type="button" class="key" @click="close">Back to all photos</button>
    </Sheet>
  </div>
</template>

<style scoped>
.gallery { margin-top: 0; }
ul {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, max(130px, 22%)), 1fr)); gap: 10px 8px; margin: 0; padding: 0;
  list-style: none;
}
li button {
  display: block; width: 100%; padding: 0; border: 0; background: none; font-size: .92em; font-weight: 600; line-height: 1.25;
  text-align: start; overflow-wrap: anywhere; cursor: pointer;
}
li figure { margin-bottom: 4px; }
li :deep(.missing) { min-height: 0; aspect-ratio: 4/3; } /* as large as a photo */
.large { max-width: min(960px, 100%); }
.large :deep(img) {
  width: auto; max-width: 100%; max-height: calc(100dvh - 150px); margin-inline: auto; aspect-ratio: auto; object-fit: contain;
}
</style>
