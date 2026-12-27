<script lang="ts">
/** Width by height of every picture that was shown, by its id. So the place for a large one has its shape before the picture is there. */
const shapes = new Map<string, number>();
</script>

<script setup lang="ts">
// One picture of a report. In a form it has a button that takes it out. That asks first, because the picture is gone for good then.
import { onMounted, onUnmounted, ref, watch } from "vue";
import { focusOn } from "../common/work.ts";
import { online } from "../phone/api.ts";
import { Icon } from "../style/icons.ts";

const { id, name, picture, canChange = false } = defineProps<{
  id: string;
  name: string; // for screen readers; empty when the words beside it say the same
  picture(id: string): Promise<string | null>; // looks it up: an address for an <img>, or null when there is none
  canChange?: boolean; // in a form: it can be removed, and a lost one taken again
}>();
const emit = defineEmits<{ remove: [] }>();
/** What stands there when there is no picture. isNotSent: our server has said that it does not have it. */
defineSlots<{ default?(props: { isNotSent: boolean }): unknown }>();

const address = ref<string | null>(); // undefined until the picture can be drawn, null when there is none to show
const isLost = ref(false); // the answer or the picture did not get through, so it may well be on the server
const look = async () => {
  const found = await picture(id).then(loaded).catch(() => undefined);
  if (address.value) return; // a look that began later was faster
  isLost.value = found === undefined;
  address.value = found ?? null;
};
/** An <img> without its picture has no height, and a sheet around it would open, fall shut and open again. */
async function loaded(address: string | null): Promise<string | null> {
  if (!address) return null;
  const image = Object.assign(new Image(), { src: address });
  await image.decode();
  shapes.set(id, image.naturalWidth / image.naturalHeight);
  return address;
}
const root = ref<HTMLElement>();
/** Only when somebody gets there. A browser loads pictures far below the screen as well, and a weak signal is needed for the reports. */
const observer = new IntersectionObserver(seen => {
  if (!seen.at(-1)!.isIntersecting) return;
  observer.disconnect();
  void look();
});
onMounted(() => observer.observe(root.value!));

watch(online, isBack => {
  if (!isBack || address.value !== null) return;
  address.value = undefined;
  void look();
});
const AGAIN = 20_000; // ms; another phone may have sent it by now
const clock = setInterval(() => { if (address.value === null) void look(); }, AGAIN);
onUnmounted(() => {
  clearInterval(clock);
  observer.disconnect();
});

const asking = ref(false);

function ask(now: boolean) {
  asking.value = now;
  void focusOn(() => root.value?.querySelector<HTMLElement>(now ? ".keep" : ".remove"));
}
</script>

<template>
  <figure ref="root" @keydown.esc="asking && ask(false)">
    <img v-if="address" :src="address" :alt="name">
    <p v-else-if="address === null" class="missing">
      <slot :is-not-sent="online && !isLost">
        <Icon name="alert" /><span>This photo is not on this phone.</span> <span v-if="canChange" class="to-do">Take it again.</span>
      </slot>
    </p>
    <div v-else class="blank" :style="{ '--shape': shapes.get(id) }" />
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
