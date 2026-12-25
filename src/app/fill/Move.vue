<script setup lang="ts">
// Another match, robot, team or event for an open report. When this phone has a report about that one already, it asks which one is meant.
import { ref } from "vue";
import type { About, Report } from "../../shared/types.ts";
import { placeName } from "../common/lookup.ts";
import PlacePicker from "../common/PlacePicker.vue";
import { reportFor, tellIfReported } from "../common/reports.ts";
import Sheet from "../common/Sheet.vue";
import type { Place } from "../phone/queue.ts";
import { go } from "../route.ts";

const { report, about } = defineProps<{ report: Report; about: About }>();
const emit = defineEmits<{ change: [part: Partial<Report>]; close: [] }>();

type Where = Place & { event: string };
const twice = ref<{ where: Where; other: string } | null>(null); // the id of the other report

function pick(where: Where) {
  const other = reportFor({ id: report.form }, where, where.event);
  if (other && other.id !== report.id) twice.value = { where, other: other.id };
  else move(where);
}
function move(where: Where) {
  emit("change", where);
  emit("close");
  tellIfReported({ id: report.form }, about, where);
}
</script>

<template>
  <Sheet v-if="twice" title="You have a report about this already" @close="emit('close')">
    <p>{{ placeName(twice.where) }} is on this phone. Two reports about the same are easily a mistake.</p>
    <button type="button" class="key" @click="go('/fill/' + twice.other)">Open that one</button>
    <button type="button" class="key" @click="move(twice.where)">Keep both</button>
    <button type="button" class="link" @click="emit('close')">Leave this one as it is</button>
  </Sheet>
  <Sheet v-else title="What is this report about?" @close="emit('close')">
    <PlacePicker :about="about" :place="report" :event="report.event" action="Change to" @pick="pick" />
    <button type="button" class="link" @click="emit('close')">Leave it as it is</button>
  </Sheet>
</template>
