<script setup lang="ts">
// Reports that are in the same place: where that is, which robots they are about, what to do now, and for admins the way to it.
import { computed, inject } from "vue";
import type { Cell } from "../../shared/coverage.ts";
import { matchName, seatName, sideOf } from "../../shared/schedule.ts";
import { startReport } from "../common/reports.ts";
import { attempt } from "../common/said.ts";
import { matchForm } from "../phone/bundle.ts";
import { Icon } from "../style/icons.ts";
import { STATES } from "./board.ts";
import "./board.css";
import { ON_PAGE } from "./onPage.ts";
import TeamLink from "./TeamLink.vue";

const { cells } = defineProps<{ cells: Cell[] }>(); // never empty, all from the same seat, the last match first
const onPage = inject(ON_PAGE)!;

const look = computed(() => STATES[cells[0]!.state]), says = computed(() => look.value.says(cells[0]!, onPage));
const FEW = 6; // matches. When there are many more, the others can be opened
const parts = computed(() => (cells.length > FEW + 2 ? [cells.slice(0, FEW), cells.slice(FEW)] : [cells]));
/** The one report that an admin can open, or fill in when nobody has it. */
const only = computed(() => (onPage.isAdmin && cells.length === 1 ? cells[0]! : null));
function fillIn({ match, seat, team }: Cell): void {
  void attempt(() => startReport(matchForm.value!, { match, seat, team }));
}
const name = computed(() => (cells.length > 1 ? "" : onPage.results.teams.find(({ number }) => number === cells[0]!.team)?.name));
</script>

<template>
  <div class="where">
    <span class="mark" :class="look.mark"><Icon v-if="look.icon" :name="look.icon" :size="18" /></span>
    <div class="words">
      <b>{{ says[0] }}</b>
      <component :is="n ? 'details' : 'div'" v-for="(those, n) in parts" :key="n">
        <summary v-if="n">{{ those.length }} more</summary>
        <p class="those">
          <span v-if="!n" class="pill" :class="sideOf(cells[0]!.seat)">{{ seatName(cells[0]!.seat) }}</span>
          <span v-for="{ match, team } in those" :key="match" class="one">
            {{ matchName(match, true) }} <TeamLink v-if="team" :team="team" />
          </span>
          <span v-if="name" class="name">{{ name }}</span>
        </p>
      </component>
      <small v-if="says[1]">{{ says[1] }}</small>
      <div v-if="only && (only.state === 'missing' || only.reports.length)" class="keys">
        <template v-if="only.state === 'missing'">
          <button v-if="matchForm" type="button" class="key" @click="fillIn(only)">Fill it in</button>
          <small v-else>For that, put the match form back on the phones in Setup.</small>
        </template>
        <a v-for="{ id, scout } in only.reports" :key="id" class="link" :href="'/reports/' + id">Open {{ scout }}’s report</a>
      </div>
    </div>
  </div>
</template>

<style scoped>
.where { display: flex; gap: 10px; }
.words { flex: 1; min-width: 0; line-height: 1.25; }
b { display: block; text-wrap: balance; } /* no word stands alone in the second line */
.those { display: flex; flex-wrap: wrap; align-items: center; gap: 0 12px; min-height: 44px; }
.one { display: inline-flex; align-items: center; gap: 4px; }
.name { flex: 1 1 80px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--soft); }
.key { margin-top: 8px; }
summary { min-height: 44px; padding: 10px 0; font-weight: 600; cursor: pointer; }
</style>
