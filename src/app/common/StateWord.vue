<script setup lang="ts">
// How far a report is, as an icon and a word.
import { computed } from "vue";
import type { Kept } from "../phone/queue.ts";
import { Icon, type IconName } from "../style/icons.ts";

const { report } = defineProps<{ report: Kept }>();

const STATES: Record<Kept["state"], [words: string, icon: IconName]> = {
  draft: ["Not finished", "pencil"],
  waiting: ["Waiting", "clock"],
  sending: ["Sending", "send"],
  sent: ["Sent", "check"],
  trouble: ["Needs attention", "alert"],
};
const state = computed(() => (report.draft ? "draft" : report.state));
const words = computed(() => (report.draft && report.report ? "Change not saved" : STATES[state.value][0]));
</script>

<template>
  <span class="state" :class="state"><Icon :name="STATES[state][1]" :size="14" />{{ words }}</span>
</template>

<style scoped>
.state {
  display: inline-flex; flex: none; align-items: center; gap: 4px; padding: 3px 9px; border: var(--edge) solid var(--line); border-radius: 99px;
  font-size: max(13px, .86em); font-weight: 650; white-space: nowrap;
}
.draft { border-style: dashed; border-color: var(--ink); }
.waiting { background: var(--ink); color: var(--panel); border-color: var(--ink); }
.sending { background: var(--accent); color: var(--on-accent); }
.trouble { background: var(--red); color: #fff; border-color: var(--red); }
</style>
