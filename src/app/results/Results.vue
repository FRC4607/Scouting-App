<script setup lang="ts">
// The result screens: what all scouts have seen, in the tiles an admin has arranged. Each one is about all teams or about one.
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, useTemplateRef } from "vue";
import type { Item, PageDoc } from "../../shared/types.ts";
import { nameWindow } from "../common/lookup.ts";
import ScreenHead from "../common/ScreenHead.vue";
import { isAdmin } from "../phone/bundle.ts";
import { go, path } from "../route.ts";
import { Icon } from "../style/icons.ts";
import { addressOf, coverageFrom, refreshResults, results, screensAbout } from "./data.ts";
import { stays } from "./onPage.ts";
import TeamHead from "./TeamHead.vue";
import TilePage from "./TilePage.vue";
import { stateOf, whyNothing } from "./words.ts";

const { slug = "", team: written = "" } = defineProps<{
  slug?: string; // which screen; the first one when it is empty
  team?: string; // that it is about, as it stands in the address
}>();
const team = plain(written);

const screens = computed(() => screensAbout(team ? "team" : "event"));
const shown = computed(() => screens.value.find(screen => screen.slug === slug) ?? screens.value[0]);
const title = computed(() => shown.value?.doc.title ?? "Results");
if (team) nameWindow(() => team + ", " + title.value);
/** A tile whose question nobody asks any more would only stand in the way, and so would the phones for a scout. The editor shows both. */
const isOfUse = ({ type, set }: Item) => (type !== "phones" || isAdmin.value) && (!set.question || results.value.question(set.question));
const doc = computed((): PageDoc | undefined => shown.value && { ...shown.value.doc, items: shown.value.doc.items.filter(isOfUse) });
const coverage = computed(() => coverageFrom(results.value));

function plain(part: string): string {
  try { return decodeURIComponent(part); } catch { return part; }
}

void refreshResults();
const clock = setInterval(() => { if (!document.hidden) void refreshResults(); }, 30_000);
onUnmounted(() => clearInterval(clock));

/** Why there is nothing to see. */
const nothing = computed(() => {
  if (shown.value) return whyNothing(team, coverage.value);
  return "There is no result screen yet. " + (isAdmin.value ? "Add one in Setup." : "An admin can add one.");
});

/* ---------- to a team and back ---------- */

const wayBack = stays("way back", "/results");
if (!team) wayBack.value = path.value;

const main = useTemplateRef<HTMLElement>("main"), places = stays<[left: number, top: number][]>("places on " + path.value, []);
/** The screen, and every table on it that scrolls by itself. */
const scrolling = () => [main.value!, ...main.value!.querySelectorAll(".sideways")];
onMounted(async () => {
  await nextTick(); // the tiles have their widths now
  places.value.forEach(([left, top], n) => scrolling()[n]?.scrollTo(left, top));
});
onBeforeUnmount(() => {
  if (!team) places.value = scrolling().map(({ scrollLeft, scrollTop }) => [scrollLeft, scrollTop]);
});
</script>

<template>
  <ScreenHead v-if="!team" :title="title" />
  <main ref="main" class="screen-body" :class="{ team }">
    <template v-if="team">
      <h1 class="hidden-text" tabindex="-1">Team {{ team }}, {{ title }}</h1>
      <TeamHead :team="team" :results="results" :coverage="coverage">
        <a :href="wayBack" aria-label="Back"><Icon name="left" :size="26" /></a>
      </TeamHead>
    </template>
    <nav v-if="screens.length > 1" class="tabs" aria-label="Result screens">
      <button
        v-for="screen in screens" :key="screen.slug" type="button" :aria-current="screen === shown ? 'page' : undefined"
        @click="go(addressOf(screen.slug, team))"
      >
        {{ screen.doc.title }}
      </button>
    </nav>
    <div class="state">
      <span>{{ stateOf(coverage, team) }}</span>
      <a v-if="isAdmin && shown" class="link" :href="'/edit/' + shown.slug">Edit this screen</a>
    </div>
    <p v-if="nothing" class="card nothing">{{ nothing }}</p>
    <TilePage v-else :doc="doc!" :results="results" :coverage="coverage" :team="team || null" />
  </main>
</template>

<style scoped>
main { --wide: var(--screen); } /* here the tiles are as wide as the header */
.team { scroll-padding-top: 5em; } /* what the keyboard reaches must not lie under the number of the team */
.tabs { flex: none; }
.state {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 12px; width: 100%; max-width: var(--wide);
  margin-inline: auto; padding: 6px 12px 0; color: var(--soft);
}
.state .link { color: var(--ink); }
.nothing { width: calc(min(var(--wide), 100%) - 20px); margin: 10px auto; }
</style>
