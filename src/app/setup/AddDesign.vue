<script setup lang="ts">
// Begins a form or a result screen, empty or as a copy, and opens it in the editor.
import { computed, ref, watch } from "vue";
import type { DesignFile, Named, NewDesign } from "../../shared/api.ts";
import { NAMES } from "../../shared/check.ts";
import { anewDoc, replay } from "../../shared/draft.ts";
import { isSame } from "../../shared/text.ts";
import type { FormDoc, PageDoc } from "../../shared/types.ts";
import Either from "../common/Either.vue";
import Outcome from "../common/Outcome.vue";
import { load, status } from "../common/status.ts";
import { useWork } from "../common/work.ts";
import { ABOUT, newForm, newScreen } from "../editor/parts.ts";
import { call } from "../phone/api.ts";
import { go } from "../route.ts";

const kind = ref<"form" | "page">("form");
const from = ref(""); // the short name of the one that is copied, or empty
const title = ref("");
const others = computed(() => status.value!.designs.filter(design => design.kind === kind.value));

const about = ref(""); // nobody can change it after the first publish, so it is asked and never guessed
watch(kind, () => { from.value = about.value = ""; });

/** As it stands in the editor now. Everything in it gets a new id, because answers hang on the old ones. */
async function copyOf(slug: string): Promise<FormDoc | PageDoc> {
  const { doc, edits } = (await call<DesignFile>("GET", "/api/admin/designs/" + slug)).reply;
  return anewDoc(replay(doc, edits.map(({ edit }) => edit)) as FormDoc | PageDoc);
}
const { busy, outcome, run } = useWork();
const add = () => run(async () => {
  const name = title.value.trim(), twin = others.value.find(other => isSame(other.title, name));
  if (!from.value && !about.value) throw new Error("Say first what " + (kind.value === "form" ? "one report is about." : "it shows."));
  if (!name) throw new Error("Give it a title.");
  if (twin) throw new Error("There is a " + NAMES[kind.value] + " called " + twin.title + " already. Give this one another title.");
  const empty = () => (kind.value === "form" ? newForm(name, about.value as FormDoc["about"]) : newScreen(name, about.value as PageDoc["about"]));
  const doc = from.value ? { ...(await copyOf(from.value)), title: name } : empty();
  try {
    go("/edit/" + (await call<Named>("POST", "/api/admin/designs", { doc } satisfies NewDesign)).reply.slug);
  } catch (e) {
    void load(); // it may be in the list all the same, when only the answer got lost
    throw e;
  }
});
watch([kind, from, about, title], () => { outcome.value = null; }); // what was wrong may be right now
</script>

<template>
  <form class="card stack" novalidate @submit.prevent="add">
    <h3>Add</h3>
    <Either v-model="kind" label="What it is" :answers="[['form', 'Form'], ['page', 'Result screen']]" />
    <label class="stack">
      <b>Begin with</b>
      <span class="field"><select v-model="from">
        <option value="">An empty {{ kind === "form" ? "form" : "screen" }}</option>
        <option v-for="other in others" :key="other.slug" :value="other.slug">A copy of {{ other.title }}</option>
      </select></span>
    </label>
    <div v-if="!from" class="stack">
      <Either v-model="about" :label="ABOUT[kind].asks" :answers="Object.entries(ABOUT[kind].answers)" />
      <small>Nobody can change this after the first publish.</small>
      <small v-if="about === 'match'">Result screens show only its rankings and texts. All other answers stand only in its table.</small>
    </div>
    <label class="stack">
      <b>Title</b>
      <span class="field"><input v-model="title" type="text" maxlength="40" autocomplete="off" enterkeyhint="done"></span>
    </label>
    <button type="submit" class="key" :aria-disabled="busy">{{ busy ? "One moment" : "Add it" }}</button>
    <small>It opens in the editor. No phone has it before you publish it.</small>
    <Outcome :outcome="outcome" />
  </form>
</template>

<style scoped>
.stack .stack { gap: 4px; }
</style>
