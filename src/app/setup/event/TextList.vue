<script setup lang="ts">
// A box for one thing in each line. Below it stands what was read, and which lines cannot be read.
import { computed, ref, useId } from "vue";
import { Icon } from "../../style/icons.ts";
import type { Doubt } from "./lists.ts";

const { doubts } = defineProps<{
  label: string;
  help: string;
  example: string;
  doubts: Doubt[];
}>();
const text = defineModel<string>({ required: true });

const MOST = 6; // sentences below the box; the next ones come when these are done
const shown = computed(() => [...doubts].sort((a, b) => Number(b.stops) - Number(a.stops)).slice(0, MOST));
const area = ref<HTMLTextAreaElement>();
const id = useId();

/** Marks the line in the box, because nobody counts lines. */
function mark(line: number) {
  const lines = text.value.split("\n"), start = lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0), box = area.value!;
  box.focus();
  box.setSelectionRange(start, start + lines[line - 1]!.length);
  box.scrollTop = (start / text.value.length) * box.scrollHeight - box.clientHeight / 2;
}
</script>

<template>
  <div class="stack">
    <div>
      <label :for="id"><b>{{ label }}</b></label>
      <small :id="id + '-help'" class="under">{{ help }}</small>
    </div>
    <div class="field">
      <textarea
        :id="id" ref="area" v-model="text" rows="7" :placeholder="example" :aria-describedby="id + '-help ' + id + '-read'"
        autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      />
    </div>
    <div :id="id + '-read'" class="stack" aria-live="polite">
      <p><slot /></p>
      <ul v-if="shown.length" class="doubts">
        <li v-for="{ line, says, why, stops } in shown" :key="line + why">
          <button type="button" :class="{ stops }" @click="mark(line)">
            <Icon v-if="stops" name="alert" :size="18" /><span><u>Line {{ line }}</u>, “{{ says }}”, {{ why }}.</span>
          </button>
        </li>
        <li v-if="doubts.length > shown.length">And {{ doubts.length - shown.length }} more.</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
textarea { display: block; min-height: 8em; max-height: 50vh; resize: vertical; field-sizing: content; }
.doubts { margin: 0; padding: 0; list-style: none; }
button {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 44px; padding: 4px 0; border: 0; background: none;
  text-align: start; overflow-wrap: anywhere; cursor: pointer; user-select: text; -webkit-user-select: text;
}
button span { min-width: 0; }
u { text-underline-offset: 3px; }
.stops { color: var(--wrong); font-weight: 600; }
.icon { flex: none; }
</style>
