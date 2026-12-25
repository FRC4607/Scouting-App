<script setup lang="ts">
// Pictures of one named part of the robot. around.keep() makes them smaller, stores them on the phone and puts them into the answer.
import { computed, inject, nextTick, ref, shallowRef } from "vue";
import { AROUND } from "../app/form/around.ts";
import { Icon } from "../app/style/icons.ts";
import Shot from "../app/form/Shot.vue";
import type { Item } from "../shared/types.ts";

/** A picture that is still being made smaller. */
interface Coming {
  file: File;
  preview: string;
}

const { item } = defineProps<{ item: Item }>();
const answer = defineModel<string[] | null>({ required: true });
const around = inject(AROUND)!;

const root = ref<HTMLElement>();
const kept = computed(() => (Array.isArray(answer.value) ? answer.value : []));
const coming = shallowRef<Coming[]>([]);
const trouble = ref("");
const room = computed(() => item.set.most - kept.value.length - coming.value.length);

function take(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = ""; // so the same picture can be picked again
  trouble.value = files.length > room.value ? "Only " + room.value + " more can be added." : "";
  const next = files.slice(0, room.value).map(file => ({ file, preview: URL.createObjectURL(file) }));
  coming.value = [...coming.value, ...next];
  for (const one of next) void keep(one); // all at once, so that Save knows how many are still to come
}

async function keep(one: Coming) {
  try {
    await around.keep(one.file, item.id);
  } catch (error) {
    trouble.value = error instanceof Error ? error.message : "This picture could not be stored. Take it again.";
  }
  coming.value = coming.value.filter(other => other !== one);
  URL.revokeObjectURL(one.preview);
}

async function remove(id: string) {
  const others = kept.value.filter(other => other !== id);
  answer.value = others.length ? others : null;
  await nextTick();
  root.value?.querySelector("input")?.focus(); // the button that was pressed is gone
}
</script>

<template>
  <div ref="root" class="photos">
    <div v-if="kept.length || coming.length" class="shots">
      <Shot
        v-for="(id, n) in kept" :id="id" :key="id" :name="'photo ' + (n + 1) + ', ' + item.label" :picture="around.picture" can-change
        @remove="remove(id)"
      />
      <figure v-for="one in coming" :key="one.preview" class="coming">
        <img :src="one.preview" alt="">
        <figcaption>Making it smaller</figcaption>
      </figure>
    </div>

    <template v-if="room > 0">
      <label class="take" :class="{ low: kept.length || coming.length }">
        <Icon name="camera" :size="24" /><span>Take photo</span>
        <input class="hidden-text" type="file" accept="image/*" capture="environment" :aria-label="'Take photo, ' + item.label" @change="take">
      </label>
      <label class="choose link">
        Choose photo
        <input class="hidden-text" type="file" accept="image/*" :multiple="room > 1" :aria-label="'Choose photo, ' + item.label" @change="take">
      </label>
    </template>
    <small v-else class="to-do">There is room for {{ item.set.most }}. Remove one to add another.</small>

    <p v-if="trouble" class="trouble" role="alert">{{ trouble }}</p>
    <p class="hidden-text" role="status">{{ coming.length ? "Making the photo smaller" : "" }}</p>
  </div>
</template>

<style scoped>
.photos { position: relative; display: grid; gap: 6px; margin-top: 0; } /* right below its words, also beside three photos */
.shots { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 120px), 1fr)); gap: 6px; }

.coming { display: grid; margin: 0; border-radius: calc(var(--radius) * .6); overflow: hidden; }
.coming > * { grid-area: 1 / 1; } /* the words lie over the lower edge of the picture */
.coming img { width: 100%; aspect-ratio: 4/3; object-fit: cover; opacity: .55; }
figcaption {
  align-self: end; z-index: 1; padding: 4px 6px; background: var(--ink); color: var(--panel); font-size: .9em; text-align: center;
}

.take {
  position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px 6px;
  min-height: 64px; padding: 6px 2px; border: 2px dashed var(--line); border-radius: calc(var(--radius) * .75);
  font-weight: 650; text-align: center; cursor: pointer;
}
.take.low { flex-flow: row wrap; min-height: 46px; }
.choose { position: relative; display: grid; place-items: center; margin-block: -4px -6px; }
.take:has(:focus-visible), .choose:has(:focus-visible) { outline: 3px solid var(--ink); outline-offset: 2px; }
.trouble { color: var(--wrong); font-size: .9em; font-weight: 600; }

fieldset:disabled .take, fieldset:disabled .choose { display: none; }
</style>
