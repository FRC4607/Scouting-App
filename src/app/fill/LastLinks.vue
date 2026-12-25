<script setup lang="ts">
// Below the last page: what can be wrong about a report as a whole. The robot did not play, it is another robot, or somebody else has seen it.
import { computed, ref } from "vue";
import type { About, Report } from "../../shared/types.ts";
import JoinForm from "../common/JoinForm.vue";
import Sheet from "../common/Sheet.vue";
import { firstName } from "../phone/bundle.ts";

const { report, about } = defineProps<{ report: Report; about: About; whatElse: string }>();
const emit = defineEmits<{ change: [part: Partial<Report>]; move: []; away: [] }>();

const hasPlayed = computed(() => report.outcome === "played");
const isNaming = ref(false);
/** For this report only. Whoever takes over the phone for good changes the name under My reports. */
const nameScout = async (name: string) => emit("change", { scout: firstName(name) });
</script>

<template>
  <div class="last">
    <button v-if="about === 'robot' && hasPlayed" type="button" class="link" @click="emit('away')">It did not play</button>
    <button v-if="hasPlayed" type="button" class="link" @click="emit('move')">Wrong {{ whatElse }}? Change it</button>
    <p class="who">
      Scout: {{ report.scout }}
      <button type="button" class="link" @click="isNaming = true">Change<span class="hidden-text"> the scout</span></button>
    </p>
  </div>
  <Sheet v-if="isNaming" title="Who has filled this in?" @close="isNaming = false">
    <JoinForm :rename="nameScout" action="Change name" @joined="isNaming = false" />
    <button type="button" class="link" @click="isNaming = false">Keep {{ report.scout }}</button>
  </Sheet>
</template>

<style scoped>
.last { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 24px; padding: 0 12px 10px; }
.who { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; min-width: 0; overflow-wrap: anywhere; }
</style>
