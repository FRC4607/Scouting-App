<script setup lang="ts">
// The top of every screen: the mark, the title and how sending is going.
import { bundle } from "../phone/bundle.ts";
import { chip } from "../phone/queue.ts";
import { path } from "../route.ts";
import { Icon, type IconName } from "../style/icons.ts";
import Mark from "../style/Mark.vue";
import { appName, nameWindow } from "./lookup.ts";

const { title, noChip = false } = defineProps<{
  title: string;
  noChip?: boolean; // on Setup, where "All sent" on this device would be read as the state of all phones
}>();
nameWindow(() => title);

const icons: Record<typeof chip.value.tone, IconName> = { ok: "check", wait: "clock", send: "send", stop: "alert" };
</script>

<template>
  <header>
    <Mark />
    <div class="words">
      <small>{{ appName }}</small>
      <h1 tabindex="-1">{{ title }}</h1>
    </div>
    <a v-if="bundle && !noChip" class="chip" :class="chip.tone" href="/mine" :aria-current="path === '/mine' ? 'page' : undefined">
      <Icon :name="chip.text === 'No signal' ? 'wifioff' : icons[chip.tone]" :size="16" />{{ chip.text }}
    </a>
  </header>
</template>

<style scoped>
header {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; width: 100%; max-width: var(--screen); margin-inline: auto;
  padding: 10px 12px 6px;
}
.words { flex: 1 1 110px; min-width: 0; }
small { display: block; line-height: 1.15; }
h1 { overflow-wrap: anywhere; }
</style>
