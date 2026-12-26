<script setup lang="ts">
// One thing that can be set, with the control for its kind. No widget is named here: whatever it lists as a setting is drawn.
import { computed, ref, useId, watch } from "vue";
import { checkSetting } from "../../shared/check.ts";
import type { Question } from "../../shared/results.ts";
import type { Setting } from "../../widgets/widget.ts";
import Either from "../common/Either.vue";
import { numberFrom } from "../common/typed.ts";
import { afterPress } from "../common/work.ts";
import QuestionPicker from "./QuestionPicker.vue";
import TextBox from "./TextBox.vue";

const { setting, value, questions = [], placeholder = "", longest = 80, isNeeded = false } = defineProps<{
  setting: Setting;
  value: unknown; // null: nobody has changed it
  questions?: Question[]; // that a tile can show
  placeholder?: string;
  longest?: number; // letters
  isNeeded?: boolean; // while it is empty, nothing goes live
}>();
/** What equals the start value comes as null. isTyped: one letter more or less in the same box. */
const emit = defineEmits<{ change: [to: unknown, isTyped?: boolean] }>();

/** A new kind does not compile before it has a control here. They are drawn in the template below. */
const CONTROLS: Record<Setting["is"], "box" | "segments" | "picker"> = {
  text: "box", number: "box", yesno: "segments", pick: "segments", question: "picker", questions: "picker",
};
const control = computed(() => CONTROLS[setting.is]), id = useId();
const shown = computed(() => value ?? setting.start);

function put(to: unknown, isTyped?: boolean) {
  if (to !== shown.value) emit("change", to === setting.start ? null : to, isTyped);
}
const answers = computed((): [unknown, string][] =>
  (setting.is === "pick" ? setting.from.map(word => [word, word]) : [[false, "No"], [true, "Yes"]]));

/* ---------- what is typed ---------- */

const typed = ref<string | null>(null); // the words in the box of a number, while somebody types and as long as they cannot be stored
const complaint = ref("");

function type(words: string) {
  if (setting.is !== "number") return put(words, true);
  typed.value = words;
  complaint.value = ""; // not yet: "1" may be on its way to 15
  if (!checkSetting(setting, numberFrom(words))) put(numberFrom(words) ?? setting.start, true);
}
/** What cannot be stored stays in the box, and below it stands why. */
function leave() {
  const problem = typed.value === null ? null : checkSetting(setting, numberFrom(typed.value));
  if (problem) complaint.value = problem[0]!.toUpperCase() + problem.slice(1) + ". It is still " + (shown.value ?? "empty") + ".";
  else typed.value = null;
}
// Undo or somebody else has set another number. The box must not go on showing what was typed before.
watch(shown, now => {
  if (typed.value === null || now === (numberFrom(typed.value) ?? setting.start)) return;
  typed.value = null;
  complaint.value = "";
});

/** What stands in an empty box, in pale letters. */
const empty = computed(() => placeholder || (setting.is === "number" && setting.start !== null ? String(setting.start) : "None"));
/** On an iPhone only the keyboard for text has a minus. */
const keyboard = computed(() => (setting.is !== "number" || setting.min === undefined ? "text" : setting.decimals ? "decimal" : "numeric"));
</script>

<template>
  <div class="setting">
    <Either
      v-if="control === 'segments'" :label="setting.label" :about="id + '-help'" :answers="answers" :model-value="shown"
      @update:model-value="put($event)"
    />
    <template v-else>
      <label v-if="setting.is !== 'questions'" :for="id">{{ setting.label }}</label>
      <span v-if="control === 'box'" class="field">
        <TextBox
          :id="id" :model-value="typed ?? String(shown ?? '')" :placeholder="empty" :maxlength="longest" :inputmode="keyboard"
          :aria-invalid="!!complaint || (isNeeded && !shown)" :aria-describedby="id + '-help ' + id + '-complaint'"
          @update:model-value="type" @blur="afterPress(leave)"
        />
      </span>
      <QuestionPicker
        v-else-if="'kinds' in setting" :id="id" :setting="setting" :value="value" :questions="questions" @change="put($event)"
      />
    </template>
    <small v-if="setting.help" :id="id + '-help'">{{ setting.help }}</small>
    <p :id="id + '-complaint'" class="wrong" role="status">{{ complaint }}</p>
    <slot />
  </div>
</template>

<style scoped>
.setting { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
label { font-weight: 650; }
.setting :deep(:is(textarea, select)) { scroll-margin-top: calc(1.35em + 14px); } /* its name above it is in sight too */
</style>
