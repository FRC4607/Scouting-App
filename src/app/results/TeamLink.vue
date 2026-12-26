<script setup lang="ts">
// The number of a team, wherever it stands on a result screen. A tap opens the first screen about one team.
// Words about the team can stand below it. They belong to the link, so that there is more to hit than four digits.
import { computed } from "vue";
import { addressOf, screensAbout } from "./data.ts";

const { team } = defineProps<{ team: string }>();
defineSlots<{ default?(): unknown }>();

const screen = computed(() => screensAbout("team")[0]); // none when an admin has taken all of them off the phones
</script>

<template>
  <component :is="screen ? 'a' : 'span'" class="team" :href="screen && addressOf(screen.slug, team)">
    <b>{{ team }}</b>
    <small v-if="$slots.default"><slot /></small>
  </component>
</template>

<style scoped>
.team { display: inline-grid; align-content: center; min-width: 44px; min-height: 44px; text-decoration: none; }
b { font: 700 1.15em/1.15 var(--display); font-variant-numeric: tabular-nums; }
a b { text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; }
small { font-weight: 400; line-height: 1.2; text-wrap: pretty; } /* so that no number stands alone in the next line */
</style>
