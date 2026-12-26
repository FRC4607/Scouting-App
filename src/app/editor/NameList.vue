<script setup lang="ts">
// Names one below the other, to type, to sort and to take out: the pages of a form, the options of a question, the columns of a table.
// An empty box below them takes the next name, so five options are five words and Enter.
import { inject, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { ignoreClicks } from "../common/rest.ts";
import { afterPress, focusOn } from "../common/work.ts";
import { Icon } from "../style/icons.ts";
import { EDITING } from "./editing.ts";
import TextBox from "./TextBox.vue";

const { one, add = "", names, least = 0, needs = 0 } = defineProps<{
  title: string;
  one: string; // "Option": what each of them is called
  add?: string; // "Add an option", in the empty box. Without it these are names of something else, and nobody types them here
  names: { id: string; label: string }[];
  least?: number; // the last ones cannot be taken out
  needs?: number; // with fewer it cannot go live
}>();
const emit = defineEmits<{
  rename: [id: string, label: string]; up: [id: string]; remove: [id: string]; add: [label: string]; enter: [id: string];
}>();
const { said } = inject(EDITING)!;

const LONGEST = 80; // letters
const nameOf = (n: number) => names[n]!.label.trim() || one + " " + (n + 1);

/* ---------- the next one ---------- */

const next = ref(""), nextBox = ref<HTMLElement>();
function take() {
  const label = next.value.trim();
  next.value = "";
  if (!label) return;
  emit("add", label);
  said.value = label + " is added";
}
onBeforeUnmount(take); // the panel was closed with a word in the box

/* ---------- where the keyboard stands ---------- */

const heading = ref<HTMLElement>();
defineExpose({ heading, nextBox });

/** The browser forgets the focus when the line with the button moves. */
function moveUp(n: number, event: MouseEvent) {
  const button = event.currentTarget as HTMLElement;
  said.value = nameOf(n) + " is now " + n + " of " + names.length;
  emit("up", names[n]!.id);
  void focusOn(() => button);
}
/** The next one moves up under the finger, and a double tap must not take off both. */
function takeOut(n: number) {
  if (names.length <= least) return;
  ignoreClicks();
  emit("remove", names[n]!.id);
}
watch(() => names, async (now, before) => {
  if (now.length === before.length) return;
  const gone = before.find(({ id }) => !now.some(other => other.id === id));
  if (gone) said.value = (gone.label.trim() || one) + " is removed";
  await nextTick();
  const { activeElement } = document;
  if (activeElement === document.body) heading.value!.focus(); // the button went away together with its line
  if (activeElement === nextBox.value) nextBox.value!.scrollIntoView({ block: "nearest" }); // or the keyboard of the phone hides it
});
</script>

<template>
  <div class="names">
    <h3 ref="heading" tabindex="-1">{{ title }}</h3>
    <ul>
      <li v-for="({ id, label }, n) in names" :key="id">
        <span v-if="add" class="field">
          <TextBox
            :model-value="label" :data-part="id" :aria-label="one + ' ' + (n + 1)" :aria-invalid="!label.trim()" :maxlength="LONGEST"
            @update:model-value="emit('rename', id, $event)" @click="emit('enter', id)"
          />
        </span>
        <span v-else>{{ label }}</span>
        <button type="button" class="key" :aria-label="'Move ' + nameOf(n) + ' up'" :aria-disabled="!n" @click="n && moveUp(n, $event)">
          <Icon name="up" :size="18" />
        </button>
        <button
          type="button" class="key" :aria-label="'Remove ' + nameOf(n)" :aria-disabled="names.length <= least"
          @click="takeOut(n)"
        >
          <Icon name="archive" :size="18" />
        </button>
      </li>
    </ul>
    <span v-if="add" class="field">
      <Icon name="plus" :size="18" />
      <input
        ref="nextBox" v-model="next" type="text" :aria-label="add" :aria-invalid="names.length < needs" :placeholder="add"
        :maxlength="LONGEST" autocomplete="off" enterkeyhint="next" @keydown.enter.prevent="take" @blur="afterPress(take)"
      >
    </span>
  </div>
</template>

<style scoped>
.names, ul { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; }
ul { margin: 0; padding: 0; list-style: none; }
ul:empty { display: none; }
h3 { font: 650 1em/1.35 var(--words); }
h3:focus { outline: 0; } /* it only holds the place for the keyboard */
li { display: flex; align-items: center; gap: 5px; }
li > :first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.key { flex: none; padding: 0; }
.icon { flex: none; }
input { scroll-margin: 10px; } /* its frame is seen as well */
</style>
