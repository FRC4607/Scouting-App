<script setup lang="ts">
// Everything an admin sets up, on one long page. What is wrong right now stands on top, and every part works alone.
import "./setup.css"; // first, so that the styles of a part can change it
import { computed, onMounted, watch, type Component } from "vue";
import { rest } from "../common/rest.ts";
import ScreenHead from "../common/ScreenHead.vue";
import { keepFresh, load, now, status, trouble } from "../common/status.ts";
import { clockOf } from "../common/times.ts";
import { tryAgain } from "../common/work.ts";
import { go } from "../route.ts";
import { Icon } from "../style/icons.ts";
import Designs from "./Designs.vue";
import Event from "./event/Event.vue";
import Phones from "./Phones.vue";
import { notesOf, problemsOf, type PartId } from "./rightNow.ts";
import Safety from "./Safety.vue";
import Scouts from "./Scouts.vue";
import Tables from "./Tables.vue";

keepFresh();
const problems = computed(() => problemsOf(status.value!, now.value)), notes = computed(() => notesOf(status.value!, now.value));

/** In the order in which they stand there. Every part draws only its cards. */
const PARTS: Record<PartId, { title: string; cards: Component }> = {
  event: { title: "Event", cards: Event },
  scouts: { title: "Scouts", cards: Scouts },
  phones: { title: "Phones and admins", cards: Phones },
  forms: { title: "Forms and screens", cards: Designs },
  tables: { title: "Reports and tables", cards: Tables },
  safety: { title: "Safety", cards: Safety },
};

/** Scrolls to a part and puts the focus on its title, so that the keyboard and a screen reader go on from there. */
function show(part: PartId): void {
  const title = document.getElementById(part + "-title");
  title?.scrollIntoView();
  title?.focus({ preventScroll: true });
}
/** The way back from the editor names the form that was open there. */
function arrive(): void {
  const title = status.value && document.getElementById(location.hash.slice(1));
  if (!title) return;
  title.scrollIntoView();
  void rest(() => title);
}
onMounted(arrive);
watch(() => status.value !== null, arrive, { flush: "post" }); // the lists can come later than the screen
</script>

<template>
  <ScreenHead title="Setup" no-chip />
  <main class="screen-body">
    <div v-if="!status" class="setup">
      <div class="card stack">
        <p role="status">{{ trouble || "Asking the server" }}</p>
        <button v-if="trouble" type="button" class="key" @click="tryAgain(load)">Try again</button>
      </div>
    </div>
    <div v-else class="setup whole">
      <nav aria-label="Parts of this page">
        <a v-for="({ title }, part) in PARTS" :key="part" :href="'#' + part" @click.prevent="show(part)">{{ title }}</a>
      </nav>
      <div>
        <a class="link guide" href="/guide">Guide: an event, day by day</a>
        <section class="card right-now" aria-label="Right now">
          <div class="old" role="status">
            <template v-if="trouble">
              <Icon name="wifioff" /><span>{{ trouble }} This page shows how it was at {{ clockOf(new Date(now)) }}.</span>
              <button type="button" class="key" @click="tryAgain(load)">Try again</button>
            </template>
          </div>
          <p v-if="!problems.length && !trouble" class="line"><Icon name="check" /><b>Everything is in order.</b></p>
          <ul v-if="problems.length + notes.length" class="rows">
            <li v-for="{ icon, part, says, link } in [...problems, ...notes]" :key="says">
              <a class="line" :href="link?.[0] ?? '#' + part" @click.prevent="link ? go(link[0]) : show(part)">
                <Icon :name="icon" :class="{ broken: icon === 'alert' }" />
                <span>{{ says }} <u>{{ link?.[1] ?? PARTS[part].title }}</u></span>
              </a>
            </li>
          </ul>
        </section>

        <section v-for="({ title, cards }, id) in PARTS" :id="id" :key="id" class="part" :aria-labelledby="id + '-title'">
          <h2 :id="id + '-title'" tabindex="-1">{{ title }}</h2>
          <div class="cards"><component :is="cards" /></div>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
.guide { padding-inline: 2px; }
.right-now { padding-block: 4px; }
.right-now .rows > li { padding: 2px 0; }
.line, .old { display: flex; align-items: center; gap: 8px; min-height: 44px; text-decoration: none; }
.old { flex-wrap: wrap; padding: 4px 0; }
.old:empty { min-height: 0; padding: 0; } /* not absolute as in Outcome.vue, or the browser would not hold the page still when it fills */
.right-now .icon { flex: none; }
.broken { color: var(--wrong); }
.right-now span { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
u { font-weight: 650; text-underline-offset: 3px; }
</style>
