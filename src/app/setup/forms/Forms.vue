<script setup lang="ts">
// The forms, and in the same way the look and later the result pages: what is live, how a changed one goes live, and how a new form is added.
import { computed, ref } from "vue";
import type { PutAway } from "../../../shared/api.ts";
import { list } from "../../../shared/text.ts";
import { bundle, outdated } from "../../phone/bundle.ts";
import Said from "../Said.vue";
import { change, status } from "../status.ts";
import { useWork } from "../work.ts";
import FormCard from "./FormCard.vue";
import Publish from "./Publish.vue";

const designs = computed(() => bundle.value?.designs ?? []);

/* ---------- forms that no phone offers ---------- */

const away = computed(() => status.value!.designs.filter(({ kind, isAway }) => kind === "form" && isAway));
const { busy, outcome, run } = useWork();
const putBack = (slug: string) => run(async () => {
  await change("PUT", "/api/admin/designs/" + slug, { isAway: false } satisfies PutAway);
});

/* ---------- a form the server does not have yet ---------- */

const name = ref(""), isPublishing = ref(false);
const slug = computed(() => name.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""));
const isTaken = computed(() => status.value!.designs.some(design => design.slug === slug.value));
</script>

<template>
  <p v-if="outdated.length" class="card wide">
    This app is too old to show {{ list(outdated) }} the way it is live now. Go to Scout and update the app first.
  </p>
  <FormCard v-for="design in designs" :key="design.id" :design="design" />

  <div v-if="away.length" class="card stack">
    <h3>Not on the phones</h3>
    <p>Nobody can begin one of these. Their reports are in the tables all the same.</p>
    <ul class="rows">
      <li v-for="{ slug, title } in away" :key="slug" class="stack">
        <b>{{ title }}</b>
        <button type="button" class="key" :aria-label="'Put on the phones, ' + title" :aria-disabled="busy" @click="putBack(slug)">
          Put on the phones
        </button>
      </li>
    </ul>
    <Said :outcome="outcome" />
  </div>

  <div class="card stack" :class="{ wide: isPublishing }">
    <h3>Add a form</h3>
    <template v-if="!isPublishing">
      <div>
        <label for="new-form"><b>Short name</b></label>
        <small id="new-form-help" class="under">For example climb. Its table is called climb_reports then. The name never changes.</small>
      </div>
      <span class="field"><input
        id="new-form" v-model="name" type="text" maxlength="40" aria-describedby="new-form-help"
        autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      ></span>
      <p v-if="isTaken">There is a form with this name already. Publish a new version of it instead.</p>
    </template>
    <Publish v-model:open="isPublishing" is-new :slug="isTaken ? '' : slug" :title="slug || 'a new form'" />
  </div>
</template>
