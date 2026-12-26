<script setup lang="ts">
// Something that is good to know about what is open in the panel.
import { Icon, type IconName } from "../style/icons.ts";

defineProps<{ icon: IconName; now?: boolean }>(); // now: it comes from what was changed a moment ago
</script>

<template>
  <div class="note" :class="{ now }"><Icon :name="icon" :size="18" /><div class="stack"><slot /></div></div>
</template>

<style scoped>
.note {
  display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px; padding: 9px 10px; border-radius: calc(var(--radius) * .75);
  background: var(--ground); color: var(--soft); font-size: max(13px, .9em); overflow-wrap: anywhere;
}
/* With an edge, because the accent can be as light as the panel. */
.now { border: 2px solid; background: var(--accent); color: var(--on-accent); }
.icon { margin-top: .1em; }
</style>
