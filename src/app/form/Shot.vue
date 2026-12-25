<script setup lang="ts">
// One picture of a report, with the button that takes it out. It asks first, because the picture is gone for good then.
import { inject, nextTick, ref } from "vue";
import { Icon } from "../style/icons.ts";
import { AROUND } from "./around.ts";

const { id, name } = defineProps<{ id: string; name: string }>();
const emit = defineEmits<{ remove: [] }>();

const address = ref<string | null>(); // undefined while it is looked up, null when there is no picture to show
void inject(AROUND)!.picture(id).catch(() => null).then(found => {
  address.value = found;
});

const root = ref<HTMLElement>();
const asking = ref(false);

/** The button that was pressed is gone then, so the keyboard needs a new place to stand. */
async function ask(now: boolean) {
  asking.value = now;
  await nextTick();
  root.value?.querySelector<HTMLElement>(now ? ".keep" : ".remove")?.focus();
}
</script>

<template>
  <figure ref="root" @keydown.esc="asking && ask(false)">
    <img v-if="address" :src="address" :alt="name" @error="address = null">
    <p v-else-if="address === null" class="missing">
      <Icon name="alert" /><span>This photo is not on this phone.</span> <span class="to-do">Take it again.</span>
    </p>
    <div v-else class="blank" />
    <div v-if="asking" class="question" role="group" aria-label="Remove this photo?">
      <b>Remove this photo?</b>
      <button type="button" class="key" @click="emit('remove')">Remove</button>
      <button type="button" class="link keep" @click="ask(false)">Keep it</button>
    </div>
    <button v-else type="button" class="remove" :aria-label="'Remove ' + name" @click="ask(true)"><Icon name="x" /></button>
  </figure>
</template>

<style scoped>
figure { position: relative; margin: 0; }
img, .blank, .missing { width: 100%; border-radius: calc(var(--radius) * .6); background: var(--ground); }
img, .blank { display: block; aspect-ratio: 4/3; object-fit: cover; }
.missing {
  display: grid; place-content: center; justify-items: center; min-height: 120px; padding: 46px 8px 10px; /* below the remove button */
  font-size: .9em; font-weight: 600; text-align: center;
}
.remove {
  position: absolute; top: 0; right: 0; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; cursor: pointer;
  border: var(--edge) solid var(--line); border-radius: calc(var(--radius) * .6); background: var(--panel);
}
.question { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 6px; }
.question b { flex-basis: 100%; }
.question button { flex: 1 0 auto; text-align: center; } /* below each other rather than with broken words */
fieldset:disabled .remove { display: none; }
</style>
