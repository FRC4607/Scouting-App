<script setup lang="ts">
// One picture of a report. In a form it has a button that takes it out. That asks first, because the picture is gone for good then.
import { nextTick, onUnmounted, ref, watch } from "vue";
import { online } from "../phone/api.ts";
import { Icon } from "../style/icons.ts";

const { id, name, picture, canChange = false } = defineProps<{
  id: string;
  name: string; // for screen readers; empty when the words beside it say the same
  picture(id: string): Promise<string | null>; // looks it up: an address for an <img>, or null when it cannot be had now
  canChange?: boolean; // in a form: it can be removed, and a lost one taken again
}>();
const emit = defineEmits<{ remove: [] }>();
defineSlots<{ default?(): unknown }>(); // what stands there when there is no picture

const address = ref<string | null>(); // undefined while it is looked up, null when there is no picture to show
const look = async () => { address.value = await picture(id).catch(() => null); };
void look();

watch(online, isBack => {
  if (!isBack || address.value !== null) return;
  address.value = undefined;
  void look();
});
const AGAIN = 20_000; // ms; another phone may have sent it by now
const clock = setInterval(() => { if (address.value === null) void look(); }, AGAIN);
onUnmounted(() => clearInterval(clock));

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
    <img v-if="address" :src="address" :alt="name" loading="lazy" @error="address = null">
    <p v-else-if="address === null" class="missing">
      <slot>
        <Icon name="alert" /><span>This photo is not on this phone.</span> <span v-if="canChange" class="to-do">Take it again.</span>
      </slot>
    </p>
    <div v-else class="blank" />
    <template v-if="canChange">
      <div v-if="asking" class="question" role="group" aria-label="Remove this photo?">
        <b>Remove this photo?</b>
        <button type="button" class="key" @click="emit('remove')">Remove</button>
        <button type="button" class="link keep" @click="ask(false)">Keep it</button>
      </div>
      <button v-else type="button" class="remove" :aria-label="'Remove ' + name" @click="ask(true)"><Icon name="x" /></button>
    </template>
  </figure>
</template>

<style scoped>
figure { position: relative; margin: 0; }
/* The frame shows where a picture will be while it is still on its way, also when the ground has the color of the panel. */
img, .blank, .missing {
  width: 100%; border: var(--edge) solid var(--line); border-radius: calc(var(--radius) * .6); background: var(--ground);
}
img, .blank { display: block; aspect-ratio: 4/3; object-fit: cover; }
.missing {
  display: grid; place-content: center; justify-items: center; min-height: 120px; padding: 10px 8px;
  font-size: .9em; font-weight: 600; text-align: center;
}
figure:has(.remove) .missing { padding-top: 46px; } /* below the button */
.remove {
  position: absolute; top: 0; right: 0; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; cursor: pointer;
  border: var(--edge) solid var(--line); border-radius: calc(var(--radius) * .6); background: var(--panel);
}
.question { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 6px; }
.question b { flex-basis: 100%; }
.question button { flex: 1 0 auto; text-align: center; } /* below each other rather than with broken words */
fieldset:disabled .remove { display: none; }
</style>
