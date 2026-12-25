<script setup lang="ts">
// What a panel is about. The frame keeps this line in sight, and puts the button that closes the panel at its end.
import { Icon, type IconName } from "../style/icons.ts";

defineProps<{ title: string; icon?: string }>(); // the icon of a widget
</script>

<template>
  <h2><span v-if="icon"><Icon :name="icon as IconName" /></span>{{ title }}</h2>
</template>

<style scoped>
h2 { gap: 9px; margin-bottom: 10px; padding-inline-end: 44px; overflow-wrap: anywhere; }
span {
  flex: none; display: grid; place-items: center; width: 34px; height: 34px; border-radius: calc(var(--radius) * .6);
  background: var(--accent); color: var(--on-accent);
}
</style>
