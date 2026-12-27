<script setup lang="ts">
// An event with its teams and matches, typed or pasted by hand: for events The Blue Alliance does not know and for days without internet.
import { computed, ref, useTemplateRef } from "vue";
import { matchName } from "../../../shared/schedule.ts";
import { count, list } from "../../../shared/text.ts";
import type { Match } from "../../../shared/types.ts";
import Ask from "../../common/Ask.vue";
import Confirm from "../../common/Confirm.vue";
import Either from "../../common/Either.vue";
import Outcome from "../../common/Outcome.vue";
import { change, status } from "../../common/status.ts";
import { clockOf, zoneOf } from "../../common/times.ts";
import { focusOn, useWork } from "../../common/work.ts";
import { sizeOf } from "../words.ts";
import { hasDays, isChanged, keyFor, readFields, wishOf, type Draft } from "./draft.ts";
import TextList from "./TextList.vue";

const draft = defineModel<Draft>({ required: true });
const emit = defineEmits<{ close: [said?: string] }>();

const read = computed(() => readFields(draft.value, draft.value.blueFirst));
const matches = computed(() => read.value.matches?.found ?? []);
const wrong = computed(() => [...read.value.teams.doubts, ...(read.value.matches?.doubts ?? [])].filter(doubt => doubt.stops).length);

const taken = computed(() => status.value!.events.map(event => event.key));
const suggested = computed(() => keyFor(draft.value, taken.value));
/** The one that was written, or the one the event gets when nobody writes another. */
const key = computed(() => (draft.value.isNew ? draft.value.key.trim().toLowerCase() || suggested.value : draft.value.key));

function nameAndTime({ key, time }: Match): string {
  if (time === null) return matchName(key);
  const date = new Date(time * 1000), day = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return matchName(key) + " on " + day + " at " + clockOf(date);
}

/** Somebody may type the schedule far away from the event. */
const zone = computed(() => {
  const time = matches.value.find(match => match.time !== null)?.time;
  return time ? "Times are " + zoneOf(new Date(time * 1000)) + "." : "";
});

/* ---------- from practice to a real event ---------- */

const wasPractice = computed(() => !draft.value.isNew && draft.value.before.practice);
/** What is typed stays. Only the key is a new one, so that the reports of the old event stay where they are. */
function makeNew() {
  draft.value = { ...draft.value, isNew: true, key: "" };
  void focusOn(() => title.value);
}

/* ---------- saving ---------- */

const { busy, outcome, run } = useWork();
const losing = ref(""); // what would be gone, while the question about it is open
/** The event as the server has it now. A new one is not there yet. */
const current = () => (status.value!.event?.key === key.value ? status.value!.event : null);

/** What stops saving, in a sentence. */
function complaint(): string {
  if (!draft.value.name.trim()) return "Give the event a name.";
  if (!hasDays(draft.value)) return "The last day comes before the first one, or a day is missing.";
  if (wrong.value) return count(wrong.value, "line") + " cannot be read. Correct or delete what is marked, then save again.";
  if (!draft.value.isNew || !taken.value.includes(key.value)) return "";
  return "There is already an event with the key " + key.value + ". Make that one active and change it, or use another key.";
}

async function trySave() {
  const text = complaint(), { teams, matches } = wishOf(draft.value, key.value, current()).gone;
  outcome.value = text ? { good: false, text } : null;
  if (text) return;
  losing.value = list([teams && count(teams, "team"), matches && count(matches, "match", "matches")].filter(part => part !== 0));
  if (!losing.value && (await run(save))) emit("close", outcome.value?.text);
}

const isSaving = ref(false); // this form is gone afterwards, and with it whatever would be typed until then
async function save(): Promise<string> {
  isSaving.value = true;
  const { event } = wishOf(draft.value, key.value, current());
  const { event: active } = await change("PUT", "/api/admin/event", event).finally(() => { isSaving.value = false; });
  if (active?.key !== event.key) return event.name + " is saved. Tap Use this event when the phones should switch to it.";
  const stayed = active.teams.map(team => team.number).filter(number => !event.teams.some(team => team.number === number));
  return "Saved. " + active.name + " has " + sizeOf(active) + "."
    + (stayed.length ? " " + list(stayed) + " cannot be taken out, because The Blue Alliance lists them." : "");
}
const button = useTemplateRef<HTMLButtonElement>("button"), title = useTemplateRef<HTMLElement>("title");
function answered(said?: string) {
  losing.value = "";
  if (said) emit("close", said);
  else void focusOn(() => button.value);
}
const throwAway = async () => emit("close");
</script>

<template>
  <div class="card stack wide">
    <h3 id="by-hand" ref="title" tabindex="-1">{{ draft.isNew ? "A new event" : "Change " + draft.before.name }}</h3>
    <div class="fields" :inert="isSaving">
      <label class="name">
        Name<span class="field"><input v-model="draft.name" type="text" maxlength="100" autocomplete="off"></span>
      </label>
      <label>First day<span class="field"><input v-model="draft.starts" type="date"></span></label>
      <label>Last day<span class="field"><input v-model="draft.ends" type="date" :min="draft.starts"></span></label>
      <div v-if="draft.isNew" class="name">
        <label for="event-key-new">Key</label>
        <small id="event-key-new-help">
          Leave it empty, unless The Blue Alliance knows the event. Then write the key it has there, such as 2027ilch.
        </small>
        <span class="field"><input
          id="event-key-new" v-model="draft.key" type="text" maxlength="30" :placeholder="suggested" aria-describedby="event-key-new-help"
          autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
        ></span>
      </div>
      <Either v-model="draft.practice" label="Only for practice" :answers="[[false, 'No'], [true, 'Yes']]" />
    </div>
    <p v-if="wasPractice && !draft.practice">
      Whatever was tried in it would count then. <button type="button" class="link" @click="makeNew">Make it a new event</button>
    </p>

    <div class="lists" :inert="isSaving">
      <TextList
        v-model="draft.teams" label="Teams" help="One in each line: the number, then the name. You can paste them from a spreadsheet."
        example="9980 Bolt Brigade" :doubts="read.teams.doubts"
      >
        {{ count(read.teams.found.length, "team") }}
      </TextList>

      <div class="stack">
        <TextList
          v-model="draft.matches" label="Schedule"
          help="One match in each line: its name, the time, then the six robots. When a new day begins, write the day in front of the time."
          example="Q1 Fri 9:30 AM 9971 9972 9973 9974 9975 9976" :doubts="read.matches?.doubts ?? []"
        >
          <template v-if="!read.matches">Give the event its first and last day, then the schedule can be read.</template>
          <template v-else-if="!matches.length">0 matches</template>
          <template v-else>
            {{ count(matches.length, "match", "matches") }}, from {{ nameAndTime(matches[0]!) }} to {{ nameAndTime(matches.at(-1)!) }}.
            {{ zone }} In {{ matchName(matches[0]!.key) }}, red is <span class="pill red">{{ matches[0]!.red.join(" ") || "open" }}</span>
            and blue is <span class="pill blue">{{ matches[0]!.blue.join(" ") || "open" }}</span>.
          </template>
        </TextList>
        <Either
          v-if="read.matches && read.matches.blueFirst === null" v-model="draft.blueFirst" label="First in each line"
          :answers="[[false, 'Red'], [true, 'Blue']]"
        />
      </div>
    </div>

    <Confirm v-if="losing" yes="Save it" no="Keep typing" :work="save" @close="answered">
      This takes out {{ losing }} that phones have now. Reports about them are kept.
    </Confirm>
    <div v-else class="keys">
      <button ref="button" type="button" class="main" :aria-disabled="busy" @click="trySave">{{ busy ? "One moment" : "Save" }}</button>
      <Ask v-if="isChanged(draft)" label="Throw away" yes="Throw it away" no="Keep typing" :work="throwAway">
        Throw away what you typed here?
      </Ask>
      <button v-else type="button" class="key" @click="emit('close')">Close</button>
    </div>
    <Outcome :outcome="outcome" />
  </div>
</template>

<style scoped>
.fields { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; }
.fields > * { flex: 1 1 140px; min-width: 0; }
.fields > .name { flex: 2 1 240px; }
.fields > .either { flex: 1 1 auto; }
.fields label { font-weight: 650; }
.fields small { display: block; }
.fields label .field { font-weight: 400; }

.lists { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 370px), 1fr)); gap: 10px 14px; }
.main { flex: 2 1 160px; width: auto; }
.keys :deep(.key) { min-height: 54px; }
</style>
