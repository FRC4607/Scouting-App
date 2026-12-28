<script setup lang="ts">
// Match Planner: collapsible match cards with 6-robot blue vs red comparisons using blended COPR, EPA and live scouting.
import { computed, inject, ref, watch } from "vue";
import { sentenceOf } from "../../app/common/said.ts";
import { clockOf } from "../../app/common/times.ts";
import { refreshAnalysisNow } from "../../app/results/data.ts";
import { ON_PAGE, stays } from "../../app/results/onPage.ts";
import TeamLink from "../../app/results/TeamLink.vue";
import { Icon } from "../../app/style/icons.ts";
import { formatMetric, plannerFrom, tierOf, type MetricKey, type PlannerTeam } from "../../shared/analysis.ts";
import type { Item } from "../../shared/types.ts";

const { item } = defineProps<{ item: Item }>();
const onPage = inject(ON_PAGE)!;

const team = computed(() => String(item.set.team ?? "").trim().toUpperCase() || onPage.ourTeam || "4607");
const data = computed(() => plannerFrom(onPage.results, onPage.analysis, team.value));

const myMatches = computed(() => data.value.matches.filter(m => m.alliance !== null));
const mode = stays<"mine" | "all">(item.id + ":mode", "mine");
const effectiveMode = computed(() => (mode.value === "mine" && myMatches.value.length > 0 ? "mine" : "all"));
const shownMatches = computed(() => (effectiveMode.value === "mine" ? myMatches.value : data.value.matches));

/** Tracks explicitly toggled cards; by default the next unplayed match opens automatically. */
const openMap = stays<Record<string, boolean>>(item.id + ":open", {});

watch(
  () => [effectiveMode.value, shownMatches.value.map(m => m.key).join(",")],
  () => {
    const list = shownMatches.value;
    if (!list.length) return;
    if (list.some(m => m.key in openMap.value)) return;
    const next = list.find(m => !m.played) ?? list[0]!;
    openMap.value = { ...openMap.value, [next.key]: true };
  },
  { immediate: true },
);

const isOpen = (key: string) => Boolean(openMap.value[key]);
function toggle(key: string) {
  openMap.value = { ...openMap.value, [key]: !openMap.value[key] };
}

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

const METRICS: { key: MetricKey; label: string; emphasize?: boolean }[] = [
  { key: "auto", label: "Auto" },
  { key: "teleop", label: "Teleop" },
  { key: "endgame", label: "Endgame" },
  { key: "total", label: "Total", emphasize: true },
  { key: "fouls", label: "Fouls" },
  { key: "dpr", label: "DPR" },
  { key: "drive", label: "Drive" },
  { key: "defense", label: "Defense" },
];

function tierClass(metric: MetricKey, entry: PlannerTeam): string {
  const tier = tierOf(metric, entry[metric], data.value.distribution);
  return tier ? "tier-" + tier : "";
}

const updatedClock = computed(() => {
  if (!data.value.updatedAt) return "";
  const d = new Date(data.value.updatedAt);
  return Number.isNaN(d.getTime()) ? "" : clockOf(d);
});
</script>

<template>
  <div class="planner">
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

    <div v-if="myMatches.length > 0" class="segments" role="group" aria-label="Which matches to show">
      <button type="button" :aria-pressed="effectiveMode === 'mine'" @click="mode = 'mine'">
        Team {{ team }} ({{ myMatches.length }})
      </button>
      <button type="button" :aria-pressed="effectiveMode === 'all'" @click="mode = 'all'">
        All matches ({{ data.matches.length }})
      </button>
    </div>

    <p v-if="!shownMatches.length" class="empty-msg">
      No match schedule yet. Load an event from The Blue Alliance or type a schedule in Setup.
    </p>

    <div v-else class="matches">
      <section v-for="m in shownMatches" :key="m.key" class="match-card" :class="{ played: m.played }">
        <button
          type="button" class="match-head" :aria-expanded="isOpen(m.key)"
          :aria-label="m.label + (m.alliance ? ', ' + m.alliance : '') + (m.played ? ', played' : '')"
          @click="toggle(m.key)"
        >
          <span class="match-num">{{ m.label }}</span>
          <span v-if="m.alliance" class="pill" :class="m.alliance">{{ m.alliance === "blue" ? "Blue" : "Red" }}</span>
          <span v-if="m.winner === 'blue'" class="status-tag blue-tag">Blue win</span>
          <span v-else-if="m.winner === 'red'" class="status-tag red-tag">Red win</span>
          <span v-else-if="m.winner === 'tie'" class="status-tag">Tie</span>
          <span v-else-if="m.played" class="status-tag">Played</span>

          <span class="totals">
            <span class="score-blue" :class="{ actual: m.blueActual !== null }">
              {{ m.blueActual !== null ? m.blueActual : formatMetric(m.blueTotal) }}
            </span>
            <small class="vs">vs</small>
            <span class="score-red" :class="{ actual: m.redActual !== null }">
              {{ m.redActual !== null ? m.redActual : formatMetric(m.redTotal) }}
            </span>
          </span>
          <Icon :name="isOpen(m.key) ? 'up' : 'down'" :size="18" />
        </button>

        <div v-if="isOpen(m.key)" class="match-body sideways">
          <table :aria-label="m.label + ' breakdown'">
            <thead>
              <tr>
                <th scope="col" class="metric-col">Metric</th>
                <th v-for="(_, i) in m.blue" :key="'b' + i" scope="col" class="blue-col">B{{ i + 1 }}</th>
                <th scope="col" class="sep" aria-hidden="true" />
                <th v-for="(_, i) in m.red" :key="'r' + i" scope="col" class="red-col">R{{ i + 1 }}</th>
              </tr>
            </thead>
            <tbody>
              <tr class="team-row">
                <th scope="row">Team</th>
                <td v-for="entry in m.blue" :key="'bt' + entry.team" :class="{ ours: entry.team === team }">
                  <TeamLink :team="entry.team">
                    <template v-if="entry.isFirstEvent"><span class="first-badge">1st</span></template>
                  </TeamLink>
                </td>
                <td class="sep" aria-hidden="true" />
                <td v-for="entry in m.red" :key="'rt' + entry.team" :class="{ ours: entry.team === team }">
                  <TeamLink :team="entry.team">
                    <template v-if="entry.isFirstEvent"><span class="first-badge">1st</span></template>
                  </TeamLink>
                </td>
              </tr>
              <tr v-for="row in METRICS" :key="row.key" :class="{ total: row.emphasize }">
                <th scope="row">{{ row.label }}</th>
                <td v-for="entry in m.blue" :key="'b' + row.key + entry.team" class="num">
                  <span :class="tierClass(row.key, entry)">{{ formatMetric(entry[row.key]) }}</span>
                </td>
                <td class="sep" aria-hidden="true" />
                <td v-for="entry in m.red" :key="'r' + row.key + entry.team" class="num">
                  <span :class="tierClass(row.key, entry)">{{ formatMetric(entry[row.key]) }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.planner { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.info-strip {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px;
  font-size: max(13px, .85em); color: var(--soft);
}
.info-strip b { color: var(--ink); }
.compact { min-height: 44px; padding: 6px 12px; font-size: max(13px, .9em); }
.empty-msg { color: var(--soft); }

.matches { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.match-card {
  border: var(--edge) solid var(--line); border-radius: var(--radius); background: var(--panel);
}
.match-card.played { border-style: dashed; }

.match-head {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
  width: 100%; min-height: 48px; padding: 8px 10px; border: 0; background: none;
  text-align: start; cursor: pointer;
}
.match-num { font: 700 1.15em/1.1 var(--display); font-variant-numeric: tabular-nums; min-width: 2.8em; }
.status-tag {
  padding: 2px 7px; border: 1px solid var(--soft); border-radius: 4px;
  font-size: max(13px, .82em); font-weight: 700; color: var(--soft);
}
.status-tag.blue-tag { color: var(--blue-ink); border-color: var(--blue-ink); }
.status-tag.red-tag { color: var(--red-ink); border-color: var(--red-ink); }

.totals {
  margin-inline-start: auto; display: inline-flex; align-items: baseline; gap: 6px;
  font: 700 1.05em/1.1 var(--display); font-variant-numeric: tabular-nums;
}
.score-blue { color: var(--blue-ink); }
.score-red { color: var(--red-ink); }
.totals .actual { font-size: 1.15em; }

.match-body { border-top: 1px solid var(--line); }
table { border-spacing: 0; min-width: 100%; }
th, td { padding: 5px 8px; border-top: 1px solid var(--line); text-align: center; vertical-align: middle; }
thead th {
  border-top: 0; border-bottom: 1px solid var(--soft); font-size: max(13px, .85em); font-weight: 700; white-space: nowrap;
}
.metric-col, tbody th {
  position: sticky; left: 0; z-index: 1; text-align: start; background: var(--panel);
  color: var(--soft); font-size: max(13px, .88em); font-weight: 650; min-width: 5em;
}
.blue-col { color: var(--blue-ink); }
.red-col { color: var(--red-ink); }
.sep { width: 8px; min-width: 8px; padding: 0; background: var(--ground); border-top-color: var(--ground); }

.team-row td { padding-block: 2px; }
.ours { box-shadow: inset 0 -3px 0 var(--ink); }
.first-badge {
  display: inline-block; padding: 0 5px; border: 1px solid var(--warn); border-radius: 4px;
  color: var(--warn); font-size: max(13px, .8em); font-weight: 700; line-height: 1.2;
}

.num { font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 3.8em; }
.total th, .total td { border-top: 2px solid var(--soft); border-bottom: 2px solid var(--soft); font-weight: 700; }
.total th { color: var(--ink); }

.tier-top { color: var(--good); font-weight: 700; }
.tier-low { color: var(--wrong); font-weight: 600; }
.tier-mid { color: var(--soft); }
</style>
