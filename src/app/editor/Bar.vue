<script setup lang="ts">
// The second line of the editor: which version is live, how saving is going, and what can be done with all of it.
// On a narrow screen the settings of the form have a button too, because the panel is closed there.
import { computed, inject } from "vue";
import type { Doc } from "../../shared/types.ts";
import { status } from "../common/status.ts";
import { Icon } from "../style/icons.ts";
import { EDITING, size } from "./editing.ts";

defineProps<{ state: string; isTrying: boolean }>();
const emit = defineEmits<{ tryIt: [isOn: boolean]; sheet: [which: "publish" | "history" | "more"] }>();
const { draft: { slug, file, doc, canUndo, canRedo }, preview, open, undo, redo } = inject(EDITING)!;

const live = computed(() => {
  const { versions, base } = file.value!, version = versions.find(({ id }) => id === base) ?? versions[0];
  const mine = status.value?.designs.find(design => design.slug === slug);
  if (!version) return "Never published";
  // Without a live one, a phone has brought the versions back after a backup was put back. Whether phones offer it comes with another answer.
  return "Version " + version.number + (base === null ? " is not live" : !mine ? "" : mine.isAway ? " is off the phones" : " is live");
});
const isForm = computed(() => doc.value!.kind === "form"), isChanged = computed(() => preview.value.changes.length > 0);
const WHOLE: Record<Doc["kind"], string> = { form: "Form", page: "Screen", look: "Look" };
const SIZES = [["phone", "Phone"], ["tablet", "Tablet"]] as const;
</script>

<template>
  <!-- While the form is still on its way there is nothing in it. It keeps its place, so that nothing moves. -->
  <div class="bar">
    <p v-if="doc" class="state">
      <b>{{ isTrying ? "Practice only, nothing is saved" : live }}</b> <span v-if="!isTrying">{{ state }}</span>
    </p>
    <button v-if="isTrying" type="button" class="key" @click="emit('tryIt', false)">
      <Icon name="pencil" :size="18" />Back to editing
    </button>
    <div v-else-if="doc" class="buttons">
      <button type="button" class="key" title="Undo" :aria-disabled="!canUndo" @click="undo"><Icon name="undo" /></button>
      <button type="button" class="key" title="Redo" :aria-disabled="!canRedo" @click="redo"><Icon name="redo" /></button>
      <span class="segments wide" role="group" aria-label="Size">
        <button v-for="[one, name] in SIZES" :key="one" type="button" :title="name" :aria-pressed="size === one" @click="size = one">
          <Icon :name="one" />
        </button>
      </span>
      <button v-if="isForm" type="button" class="key wide" @click="emit('tryIt', true)"><Icon name="eye" />Try it</button>
      <button type="button" class="key wide" @click="emit('sheet', 'history')"><Icon name="history" />History</button>
      <button type="button" class="key narrow" @click="open({ shows: 'whole' }, $event.detail === 0)">{{ WHOLE[doc.kind] }}</button>
      <button type="button" class="key narrow" @click="emit('sheet', 'more')">More</button>
      <button type="button" class="key publish" :aria-disabled="!isChanged" @click="isChanged && emit('sheet', 'publish')">Publish</button>
    </div>
  </div>
</template>

<style scoped>
.bar {
  flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 8px 10px 8px 14px;
  border-bottom: var(--edge) solid var(--line);
}
.state { flex: 1 1 180px; line-height: 1.25; }
b, .state span { display: block; }
.state span { color: var(--soft); font-size: max(13px, .9em); }
.buttons { display: flex; align-items: center; gap: 6px; }
.segments button { display: grid; place-items: center; min-width: 44px; padding: 0 9px; }
.publish { padding-inline: 18px; border-color: var(--ink); background: var(--ink); color: var(--panel); }

@media (min-width: 900px) {
  .bar { min-height: 67px; } /* also when somebody begins to try the form */
  .narrow { display: none; }
}
@media (max-width: 899.98px) {
  .bar { min-height: 95px; }
  .wide { display: none; }
  b, .state span { display: inline; }
  .buttons { flex: 1 1 100%; flex-wrap: wrap; } /* large letters take a second row, and no word breaks */
  .buttons > .key { flex: 1 1 auto; min-height: 48px; padding-inline: 6px; overflow-wrap: normal; }
}
</style>
