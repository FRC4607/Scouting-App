<script setup lang="ts">
// One form: which version is live, what can be done with it, and the way to another version.
// A form is changed as a file: download it, change it, publish it.
import { computed, ref, useTemplateRef, watch } from "vue";
import type { Design, DesignFile, PutAway } from "../../../shared/api.ts";
import { fileText } from "../../../shared/formfile.ts";
import { call } from "../../phone/api.ts";
import Ask from "../Ask.vue";
import Said from "../Said.vue";
import { change, now, status } from "../status.ts";
import { moment } from "../words.ts";
import { focusOn, saveFile, useWork } from "../work.ts";
import Publish from "./Publish.vue";

const { design } = defineProps<{ design: Design }>();

const title = computed(() => (design.live.doc.kind === "look" ? "Look of the app" : design.live.doc.title));
const isPublishing = ref(false);
const panel = useTemplateRef("panel");

/** The file of the live version, or of another one, and the list of all versions. */
const fetchFile = async (version = "") =>
  (await call<DesignFile>("GET", "/api/admin/designs/" + design.slug + (version && "?version=" + version))).reply;

const { busy, outcome, run } = useWork();
const download = () => run(async () => {
  const file = await fetchFile(), { number } = file.versions.find(({ id }) => id === file.base) ?? file.versions[0]!;
  const name = design.slug + "-version-" + number + ".json";
  saveFile(new Blob([fileText(file)], { type: "application/json" }), name);
  return "Saved as " + name + ". Open it with any text editor, change it, and publish it here.";
});

async function takeOff() {
  await change("PUT", "/api/admin/designs/" + design.slug, { isAway: true } satisfies PutAway);
}

/* ---------- other versions ---------- */

/** How many there are. After a backup was put back, a phone can also bring back one that is newer than this one. */
const known = computed(() => status.value!.designs.find(({ slug }) => slug === design.slug));

type Line = DesignFile["versions"][number];
const others = ref<Line[] | null>(null); // null until somebody wants to see them
const { busy: isLooking, outcome: looked, run: look } = useWork();
watch([() => design.live.id, isPublishing], () => { others.value = looked.value = null; }); // the list is an old one then

const heading = useTemplateRef<HTMLElement>("heading");
const show = () => look(async () => {
  const { base, versions } = await fetchFile();
  others.value = versions.filter(({ id }) => id !== base);
  void focusOn(() => heading.value);
});
/** Nothing goes live by this. The panel that publishes a file says first what it would change. */
const bring = ({ id, number }: Line) => look(async () => panel.value!.bring(await fetchFile(id), "version " + number));
</script>

<template>
  <div class="card stack" :class="{ wide: isPublishing }">
    <h3>{{ title }}</h3>
    <p>
      Version {{ design.live.number }}, published {{ moment(design.live.at, now) }} by {{ design.live.by }}.
      <small v-if="design.live.note" class="under">{{ design.live.note }}</small>
    </p>
    <Publish ref="panel" v-model:open="isPublishing" :slug="design.slug" :title="title">
      <button type="button" class="key" :aria-label="'Download file, ' + title" :aria-disabled="busy" @click="download">Download file</button>
      <a v-if="design.kind === 'form'" class="key" :href="'/print/' + design.slug" :aria-label="'Print sheets, ' + title">
        Print sheets
      </a>
    </Publish>
    <Said :outcome="isPublishing ? null : outcome" />
    <Ask
      v-if="!isPublishing && design.kind === 'form'" label="Take off the phones" :about="title" yes="Take it off" no="Keep it"
      :work="takeOff"
    >
      Take {{ title }} off the phones? Nobody can begin one any more. Its reports stay, and those that are still on a phone are accepted.
    </Ask>

    <div v-if="!isPublishing && known && known.versions > 1" class="stack others">
      <p v-if="known.hasNewer">A phone has brought back a newer version than this one. It is under Other versions.</p>
      <button v-if="!others" type="button" class="link" :aria-label="'Other versions, ' + title" :aria-disabled="isLooking" @click="show">
        Other versions
      </button>
      <template v-else>
        <h4 ref="heading" tabindex="-1">Other versions</h4>
        <ul class="rows">
          <li v-for="version in others" :key="version.id" class="stack">
            <span>
              <b>Version {{ version.number }}</b>, published {{ moment(version.at, now) }} by {{ version.by }}.
              <small v-if="version.note" class="under">{{ version.note }}</small>
            </span>
            <button
              type="button" class="key" :aria-label="'Go to version ' + version.number + ', ' + title" :aria-disabled="isLooking"
              @click="bring(version)"
            >
              Go to version {{ version.number }}
            </button>
          </li>
        </ul>
      </template>
      <Said :outcome="looked" />
    </div>
  </div>
</template>

<style scoped>
.others :is(.key, .link) { justify-self: start; }
</style>
