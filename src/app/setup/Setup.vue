<script setup lang="ts">
// Everything an admin sets up, on one long page. What is wrong right now stands on top, and every part works alone.
import "./setup.css"; // first, so that the styles of a part can change it
import { computed, type Component } from "vue";
import ScreenHead from "../common/ScreenHead.vue";
import { keepFresh, now, status, trouble, tryAgain } from "../common/status.ts";
import { clockOf } from "../common/times.ts";
import { go } from "../route.ts";
import { Icon } from "../style/icons.ts";
import Designs from "./Designs.vue";
import Event from "./event/Event.vue";
import Phones from "./Phones.vue";
import { problemsOf, type PartId } from "./rightNow.ts";
import Safety from "./Safety.vue";
import Scouts from "./Scouts.vue";
import Tables from "./Tables.vue";

keepFresh();
const problems = computed(() => problemsOf(status.value!, now.value));

/** In the order in which they stand there. Every part draws only its cards. */
const PARTS: Record<PartId, { title: string; cards: Component }> = {
  event: { title: "Event", cards: Event },
  scouts: { title: "Scouts", cards: Scouts },
  phones: { title: "Phones and admins", cards: Phones },
  forms: { title: "Forms and screens", cards: Designs },
  tables: { title: "Tables", cards: Tables },
  safety: { title: "Safety", cards: Safety },
};

/** Scrolls to a part and puts the focus on its title, so that the keyboard and a screen reader go on from there. */
function show(part: PartId): void {
  const title = document.getElementById(part + "-title");
  title?.scrollIntoView();
  title?.focus({ preventScroll: true });
}
</script>

<template>
  <ScreenHead title="Setup" no-chip />
  <main class="screen-body">
    <div v-if="!status" class="setup">
      <div class="card stack">
        <p role="status">{{ trouble || "Asking the server" }}</p>
        <button v-if="trouble" type="button" class="key" @click="tryAgain">Try again</button>
      </div>
    </div>
    <div v-else class="setup whole">
      <nav aria-label="Parts of this page">
        <a v-for="({ title }, part) in PARTS" :key="part" :href="'#' + part" @click.prevent="show(part)">{{ title }}</a>
      </nav>
      <div>
        <section class="card right-now" aria-label="Right now">
          <div class="old" role="status">
            <template v-if="trouble">
              <Icon name="wifioff" /><span>{{ trouble }} This page shows how it was at {{ clockOf(new Date(now)) }}.</span>
              <button type="button" class="key" @click="tryAgain">Try again</button>
            </template>
          </div>
          <ul v-if="problems.length" class="rows">
            <li v-for="{ part, says, address } in problems" :key="says">
              <a class="line" :href="address ?? '#' + part" @click.prevent="address ? go(address) : show(part)">
                <Icon name="alert" /><span>{{ says }} <u>{{ address ? "Reports" : PARTS[part].title }}</u></span>
              </a>
            </li>
          </ul>
          <p v-else-if="!trouble" class="line"><Icon name="check" /><b>Everything is in order.</b></p>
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
.right-now { padding-block: 4px; }
.right-now .rows > li { padding: 2px 0; }
.line, .old { display: flex; align-items: center; gap: 8px; min-height: 44px; text-decoration: none; }
.old { flex-wrap: wrap; padding: 4px 0; }
.old:empty { display: none; }
.right-now .icon { flex: none; }
li .icon { color: var(--wrong); }
.right-now span { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
u { font-weight: 650; text-underline-offset: 3px; }
</style>
