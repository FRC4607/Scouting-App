<script setup lang="ts">
// Blended TBA COPR + Statbotics EPA + live scouting Picklist, with alliance-selection picked-team cross-off.
import { computed, inject, onMounted, onUnmounted, ref, useTemplateRef } from "vue";
import { sentenceOf } from "../../app/common/said.ts";
import { clockOf } from "../../app/common/times.ts";
import { clearPicked, pickedTeams, refreshAnalysisNow, togglePicked } from "../../app/results/data.ts";
import { ON_PAGE, stays, SWIPE } from "../../app/results/onPage.ts";
import TeamLink from "../../app/results/TeamLink.vue";
import { Icon } from "../../app/style/icons.ts";
import { formatMetric, picklistFrom, tierOf, type MetricKey, type PicklistRow } from "../../shared/analysis.ts";
import { byNumber } from "../../shared/schedule.ts";
import { count } from "../../shared/text.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

type SortCol = "team" | "score" | "auto" | "teleop" | "endgame" | "fouls" | "dpr" | "driveRank" | "defenseRank" | "breakdowns";

const data = computed(() => picklistFrom(onPage.results, onPage.analysis));
const showFouls = computed(() => item.set.fouls !== false);
const sortState = stays<{ col: SortCol; asc: boolean }>(item.id + ":sort", { col: "score", asc: false });
const query = stays(item.id + ":query", "");
const showPicked = ref(false);
const expanded = ref<Record<string, boolean>>({});

const refreshing = ref(false);
const refreshError = ref("");
async function refreshNow() {
  if (refreshing.value) return;
  refreshing.value = true;
  refreshError.value = "";
  try {
    await refreshAnalysisNow();
  } catch (e) {
    refreshError.value = sentenceOf(e);
  } finally {
    refreshing.value = false;
  }
}

interface Column {
  key: SortCol;
  label: string;
  metric?: MetricKey;
  lowerIsBetter?: boolean;
}

const columns = computed<Column[]>(() => [
  { key: "score", label: "Score", metric: "total" },
  { key: "auto", label: "Auto", metric: "auto" },
  { key: "teleop", label: "Teleop", metric: "teleop" },
  { key: "endgame", label: "Endgame", metric: "endgame" },
  ...(showFouls.value
    ? [
        { key: "fouls" as const, label: "Fouls", metric: "fouls" as const, lowerIsBetter: true },
        { key: "dpr" as const, label: "DPR", metric: "dpr" as const, lowerIsBetter: true },
      ]
    : []),
  { key: "driveRank", label: "Drive", metric: "drive" },
  { key: "defenseRank", label: "Defense", metric: "defense" },
  { key: "breakdowns", label: "Brkdwn", lowerIsBetter: true },
]);

function sortBy(col: SortCol, lowerIsBetter = false) {
  if (sortState.value.col === col) {
    sortState.value = { col, asc: !sortState.value.asc };
  } else {
    sortState.value = { col, asc: col === "team" || lowerIsBetter };
  }
}

function ariaSort(col: SortCol): "ascending" | "descending" | undefined {
  if (sortState.value.col !== col) return undefined;
  return sortState.value.asc ? "ascending" : "descending";
}

/** Numeric team order for the alliance-selection cross-off chip list. */
const allTeamNumbers = computed(() =>
  [...data.value.teams].map(t => t.team).sort((a, b) => byNumber({ number: a }, { number: b })),
);

/** Overall rank by default sort (blended score), preserved while filtering or hiding picked teams. */
const rankByTeam = computed(() => new Map(data.value.teams.map((row, idx) => [row.team, idx + 1])));

const sortedRows = computed(() => {
  const { col, asc } = sortState.value;
  const rows = [...data.value.teams];
  rows.sort((a, b) => {
    if (col === "team") return asc ? byNumber({ number: a.team }, { number: b.team }) : byNumber({ number: b.team }, { number: a.team });
    const av = a[col], bv = b[col];
    if (av === null && bv === null) return byNumber({ number: a.team }, { number: b.team });
    if (av === null) return 1; // nulls always last
    if (bv === null) return -1;
    if (av !== bv) return asc ? av - bv : bv - av;
    return byNumber({ number: a.team }, { number: b.team });
  });
  return rows;
});

const visibleRows = computed(() => {
  const q = query.value.trim().toLowerCase();
  return sortedRows.value.filter(row => {
    if (pickedTeams.value.has(row.team)) return false;
    if (!q) return true;
    return row.team.toLowerCase().includes(q) || row.name.toLowerCase().includes(q) || row.commentsText.toLowerCase().includes(q);
  });
});

function tierClass(col: Column, row: PicklistRow): string {
  if (!col.metric) return "";
  const val = row[col.key] as number | null;
  const tier = tierOf(col.metric, val, data.value.distribution);
  return tier ? "tier-" + tier : "";
}

function previewNote(text: string, isExpanded: boolean): string {
  if (isExpanded || text.length <= 42) return text;
  return text.slice(0, 41).trimEnd() + "…";
}

function toggleNote(team: string) {
  expanded.value = { ...expanded.value, [team]: !expanded.value[team] };
}

const updatedClock = computed(() => {
  if (!data.value.updatedAt) return "";
  const d = new Date(data.value.updatedAt);
  return Number.isNaN(d.getTime()) ? "" : clockOf(d);
});

/* ---------- horizontal scroll hint ---------- */

const box = useTemplateRef("box"), hidden = ref(0);
function look() {
  if (!box.value) return;
  const { left } = box.value.getBoundingClientRect(), end = left + box.value.clientWidth, words = document.createRange();
  hidden.value = [...box.value.querySelectorAll("thead span")].filter(title => {
    words.selectNodeContents(title);
    return words.getBoundingClientRect().right > end;
  }).length;
}
const observer = new ResizeObserver(look);
onMounted(() => {
  if (box.value?.firstElementChild) {
    observer.observe(box.value);
    observer.observe(box.value.firstElementChild);
  }
});
onUnmounted(() => observer.disconnect());
</script>

<template>
  <div class="picklist">
    <div class="info-strip">
      <template v-if="data.blend.hasExternal">
        <span>
          EPA <b>{{ data.blend.epaPct }}%</b> · COPR <b>{{ data.blend.coprPct }}%</b>
          <template v-if="data.blend.priorCoprPct > 0"> · Prior <b>{{ data.blend.priorCoprPct }}%</b></template>
        </span>
        <span><b>{{ data.blend.playedQuals }}</b>/{{ data.blend.totalQuals }} quals</span>
        <span v-if="updatedClock">Updated <b>{{ updatedClock }}</b></span>
      </template>
      <span v-else>Scouted data only. Load an official event for TBA COPR and Statbotics EPA.</span>
      <button
        v-if="onPage.isAdmin" type="button" class="key compact" :aria-disabled="refreshing" @click="refreshNow"
      >
        {{ refreshing ? "Refreshing" : "Refresh analysis" }}
      </button>
    </div>
    <p v-if="refreshError" class="wrong" role="alert">{{ refreshError }}</p>

    <div class="toolbar">
      <span class="field search">
        <input v-model="query" type="search" aria-label="Search teams" placeholder="Search team…" autocomplete="off">
      </span>
      <button type="button" class="key" :aria-pressed="showPicked" @click="showPicked = !showPicked">
        Picked ({{ pickedTeams.size }})
      </button>
    </div>

    <div v-if="showPicked" class="picked-panel">
      <div class="picked-head">
        <small>Cross off teams already picked in alliance selection.</small>
        <button type="button" class="key compact" :disabled="!pickedTeams.size" @click="clearPicked">Clear all</button>
      </div>
      <div class="picked-grid">
        <button
          v-for="num in allTeamNumbers" :key="num" type="button" class="key pick-chip"
          :aria-pressed="pickedTeams.has(num)" @click="togglePicked(num)"
        >
          {{ num }}
        </button>
      </div>
    </div>

    <div ref="box" class="sideways" @scroll.passive="look">
      <table :aria-label="item.label || 'Picklist'">
        <thead>
          <tr>
            <th scope="col" :aria-sort="ariaSort('team')">
              <button type="button" @click="sortBy('team')">
                <span>Team</span>
                <small v-if="ariaSort('team')"><Icon :name="ariaSort('team') === 'ascending' ? 'up' : 'down'" :size="15" /></small>
              </button>
            </th>
            <th v-for="col in columns" :key="col.key" scope="col" :aria-sort="ariaSort(col.key)">
              <button type="button" @click="sortBy(col.key, col.lowerIsBetter)">
                <span>{{ col.label }}</span>
                <small v-if="ariaSort(col.key)"><Icon :name="ariaSort(col.key) === 'ascending' ? 'up' : 'down'" :size="15" /></small>
              </button>
            </th>
            <th scope="col" class="notes-col"><span>Comments</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!visibleRows.length">
            <td :colspan="columns.length + 2" class="empty-msg">
              <template v-if="!data.teams.length">No teams at this event yet.</template>
              <template v-else-if="pickedTeams.size === data.teams.length">All {{ data.teams.length }} teams are marked picked.</template>
              <template v-else>No teams match "{{ query }}".</template>
            </td>
          </tr>
          <tr v-for="row in visibleRows" :key="row.team" :class="{ broken: row.breakdowns > 0 }">
            <th scope="row">
              <div class="team-cell">
                <small class="rank">#{{ rankByTeam.get(row.team) }}</small>
                <TeamLink :team="row.team">
                  <template v-if="row.isFirstEvent"><span class="first-badge">1st</span></template>
                </TeamLink>
              </div>
            </th>
            <td v-for="col in columns" :key="col.key" class="num">
              <template v-if="col.key === 'breakdowns'">
                <span v-if="row.breakdowns > 0" class="brkdwn-badge">{{ row.breakdowns }}x</span>
                <span v-else class="tier-mid">—</span>
              </template>
              <span v-else :class="tierClass(col, row)">{{ formatMetric(row[col.key] as number | null) }}</span>
            </td>
            <td class="notes-cell">
              <button
                v-if="row.commentsText" type="button" class="note-btn"
                :aria-expanded="!!expanded[row.team]" @click="toggleNote(row.team)"
              >
                {{ previewNote(row.commentsText, !!expanded[row.team]) }}
              </button>
              <span v-else class="tier-mid">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <small class="under">
      <template v-if="hidden">{{ SWIPE }} for {{ count(hidden, "more column") }}. </template>Tap a title to sort.
    </small>
  </div>
</template>

<style scoped>
.picklist { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.info-strip {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px;
  font-size: max(13px, .85em); color: var(--soft);
}
.info-strip b { color: var(--ink); }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.search { flex: 1 1 160px; min-width: 0; }
.compact { min-height: 44px; padding: 6px 12px; font-size: max(13px, .9em); }

.picked-panel {
  display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px;
  padding: 10px; border: var(--edge) solid var(--line); border-radius: var(--radius); background: var(--ground);
}
.picked-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.picked-grid { display: flex; flex-wrap: wrap; gap: 6px; }
.pick-chip { min-width: 60px; min-height: 44px; font-variant-numeric: tabular-nums; }

.sideways {
  max-height: 65dvh; margin: 0 -10px; border-bottom: 1px solid var(--line); scroll-padding: 5em 0 0 8.5em;
}
:where(.cell:only-child) .sideways { max-height: max(240px, 100dvh - 142px - 17em); }

table { border-spacing: 0; min-width: 100%; }
th, td { padding: 4px 8px; border-top: 1px solid var(--line); text-align: start; vertical-align: middle; }
thead th {
  position: sticky; top: 0; z-index: 1; padding-block: 0; border: 0; border-bottom: 1px solid var(--soft);
  background: var(--panel); vertical-align: bottom; white-space: nowrap;
}
thead th.notes-col { padding: 10px 8px; font-weight: 650; }
tbody tr:first-child > * { border-top: 0; }
th:first-child {
  position: sticky; left: 0; z-index: 1; min-width: 7.5em; padding-inline-start: 10px; background: var(--panel);
}
thead th:first-child { z-index: 2; }

.team-cell { display: flex; align-items: center; gap: 6px; }
.rank { min-width: 2.2em; font-variant-numeric: tabular-nums; }
.first-badge {
  display: inline-block; padding: 0 5px; border: 1px solid var(--warn); border-radius: 4px;
  color: var(--warn); font-size: max(13px, .82em); font-weight: 700; line-height: 1.2;
}

.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 4.5em; }
.tier-top { color: var(--good); font-weight: 700; }
.tier-low { color: var(--wrong); font-weight: 600; }
.tier-mid { color: var(--soft); }

.broken th:first-child { box-shadow: inset 3px 0 0 var(--wrong); }
.brkdwn-badge {
  display: inline-block; padding: 1px 6px; border: 1px solid var(--wrong); border-radius: 4px;
  color: var(--wrong); font-size: max(13px, .85em); font-weight: 700;
}

.notes-cell { min-width: 11em; max-width: 22em; }
.note-btn {
  display: block; width: 100%; min-height: 44px; padding: 6px 4px; border: 0; background: none;
  color: var(--ink); text-align: start; line-height: 1.3; cursor: pointer; overflow-wrap: break-word;
}
.empty-msg { padding: 16px 10px; color: var(--soft); }

thead button {
  display: inline-flex; align-items: center; gap: 3px; width: 100%; min-height: 44px; padding: 6px 2px;
  border: 0; background: none; font-weight: 650; line-height: 1.2; text-align: start; cursor: pointer;
}
thead th:not(:first-child) button { justify-content: flex-end; }
thead button span { text-decoration: underline 1px; text-underline-offset: 3px; }
thead [aria-sort] small { color: inherit; }
@media (forced-colors: active) { thead :is(button, [aria-sort]) small { forced-color-adjust: none; color: ButtonText; } }
</style>
