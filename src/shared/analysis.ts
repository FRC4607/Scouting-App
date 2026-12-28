// Picklist and Match Planner analysis: blends TBA COPR/OPR/prior-event metrics, Statbotics EPA,
// and live scout reports on-device, matching FRC4607/Scouting-Analysis.
import { byNumber, byPlay, matchName } from "./schedule.ts";
import { NA, type EventAnalysis, type PhasePoints, type TeamMetrics } from "./types.ts";
import type { Question, Results } from "./results.ts";

/** Maximum combined TBA COPR weight once all qualification matches have been played. */
export const MAX_COPR_WEIGHT = 0.75;

export interface BlendInfo {
  playedQuals: number;
  totalQuals: number;
  alpha: number;
  currentCoprWeight: number;
  priorCoprWeight: number;
  epaWeight: number;
  coprPct: number;
  priorCoprPct: number;
  epaPct: number;
  hasExternal: boolean;
}

export interface Quantiles {
  p25: number;
  p75: number;
}

export type MetricKey = "auto" | "teleop" | "endgame" | "total" | "fouls" | "dpr" | "drive" | "defense";
export type Distribution = Partial<Record<MetricKey, Quantiles>>;
export type Tier = "top" | "mid" | "low" | "";

/** Optional explicit question ids from widget settings; omitted fields auto-detect by column name. */
export interface ScoutingMapping {
  drive?: string;
  defense?: string;
  breakdown?: string;
  comments?: string;
}

export interface ScoutNote {
  match: string | null;
  text: string;
}

export interface PicklistRow {
  team: string;
  name: string;
  score: number | null;
  auto: number | null;
  teleop: number | null;
  endgame: number | null;
  fouls: number | null;
  dpr: number | null;
  opr: number | null;
  driveRank: number | null;
  defenseRank: number | null;
  breakdowns: number;
  scouted: number;
  comments: ScoutNote[];
  commentsText: string;
  isFirstEvent: boolean;
}

export interface PicklistData {
  blend: BlendInfo;
  teams: PicklistRow[];
  distribution: Distribution;
  updatedAt: string | null;
}

export interface PlannerTeam {
  team: string;
  isFirstEvent: boolean;
  auto: number | null;
  teleop: number | null;
  endgame: number | null;
  total: number | null;
  fouls: number | null;
  dpr: number | null;
  drive: number | null;
  defense: number | null;
}

export interface PlannerMatch {
  key: string;
  label: string;
  isQual: boolean;
  alliance: "blue" | "red" | null;
  played: boolean;
  blueTotal: number | null;
  redTotal: number | null;
  blueActual: number | null;
  redActual: number | null;
  winner: "blue" | "red" | "tie" | null;
  blue: PlannerTeam[];
  red: PlannerTeam[];
}

export interface PlannerData {
  blend: BlendInfo;
  matches: PlannerMatch[];
  distribution: Distribution;
  updatedAt: string | null;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Dynamic blend weights based on qual progress (0% -> 75% current COPR; 25% EPA fixed when prior COPR exists). */
export function blendWeights(analysis: EventAnalysis | null): BlendInfo {
  const totalQuals = analysis?.totalQuals ?? 0;
  const playedQuals = Math.min(analysis?.playedQuals ?? 0, totalQuals || Infinity);
  const alpha = totalQuals > 0 ? Math.max(0, Math.min(1, playedQuals / totalQuals)) : 0;
  const currentCoprWeight = alpha * MAX_COPR_WEIGHT;
  const teamValues = analysis ? Object.values(analysis.teams) : [];
  const hasAnyPrior = teamValues.some(t => Boolean(t.priorCopr));
  const hasExternal = teamValues.some(t => Boolean(t.copr || t.priorCopr || t.epa));
  const priorCoprWeight = hasAnyPrior ? (1 - alpha) * MAX_COPR_WEIGHT : 0;
  const epaWeight = hasAnyPrior ? 1 - MAX_COPR_WEIGHT : 1 - currentCoprWeight;
  return {
    playedQuals,
    totalQuals,
    alpha,
    currentCoprWeight,
    priorCoprWeight,
    epaWeight,
    coprPct: Math.round(currentCoprWeight * 100),
    priorCoprPct: Math.round(priorCoprWeight * 100),
    epaPct: Math.round(epaWeight * 100),
    hasExternal,
  };
}

/** Linear-interpolated quantile matching pandas.Series.quantile(q). */
export function quantile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  const val = sorted[lo]! + (pos - lo) * (sorted[hi]! - sorted[lo]!);
  return round1(val);
}

const LOWER_IS_BETTER = new Set<MetricKey>(["fouls", "dpr"]);

/** Returns quartile tier for coloring ("top" = green, "mid" = neutral, "low" = red). */
export function tierOf(metric: MetricKey, value: number | null, distribution: Distribution): Tier {
  const d = distribution[metric];
  if (!d || value === null || !Number.isFinite(value) || d.p25 === d.p75) return "";
  if (LOWER_IS_BETTER.has(metric)) {
    if (value <= d.p25) return "top";
    if (value >= d.p75) return "low";
    return "mid";
  }
  if (value >= d.p75) return "top";
  if (value <= d.p25) return "low";
  return "mid";
}

/** Formats a numeric metric cleanly: whole numbers without ".0", decimals to 1 place, null as "—". */
export function formatMetric(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (Math.abs(value - Math.round(value)) < 0.001) return String(Math.round(value));
  return value.toFixed(1);
}

/* ---------- auto-detecting scouted columns ---------- */

function findQuestion(
  questions: readonly Question[],
  explicit: string | undefined,
  columns: string[],
  kinds: Question["kind"][],
): string | null {
  if (explicit && questions.some(q => q.id === explicit)) return explicit;
  const all = questions.filter(q => kinds.includes(q.kind));
  for (const col of columns) {
    const exact = all.find(q => q.column.toLowerCase() === col);
    if (exact) return exact.id;
  }
  for (const col of columns) {
    const partial = all.find(q => q.column.toLowerCase().includes(col) || q.label.toLowerCase().includes(col.replaceAll("_", " ")));
    if (partial) return partial.id;
  }
  return null;
}

/** Blends one scoring phase (auto, teleop, or endgame) for a single team. */
function blendPhase(
  phase: keyof PhasePoints,
  metrics: TeamMetrics | undefined,
  blend: BlendInfo,
): number | null {
  if (!metrics) return null;
  const hasCur = metrics.copr !== undefined;
  const hasPri = metrics.priorCopr !== undefined;
  const hasEpa = metrics.epa !== undefined;
  if (!hasCur && !hasPri && !hasEpa) return null;

  const curVal = hasCur ? Math.max(0, metrics.copr![phase]) : 0;
  const priVal = hasPri ? Math.max(0, metrics.priorCopr![phase]) : 0;
  const rawEpa = hasEpa ? metrics.epa![phase] : 0;
  const epaVal = phase === "endgame" ? Math.max(0, rawEpa) : rawEpa;

  // Match FRC4607/Scouting-Analysis: teams without prior COPR redistribute prior weight to EPA.
  const wCur = blend.currentCoprWeight;
  const wPri = hasPri ? blend.priorCoprWeight : 0;
  const wEpa = blend.epaWeight + (hasPri ? 0 : blend.priorCoprWeight);

  // If EPA is unavailable (e.g. Statbotics unreachable or rookie team missing from Statbotics),
  // renormalize over the sources we actually have instead of dragging the score toward zero.
  const activeCur = hasCur ? wCur : 0;
  const activePri = hasPri ? wPri : 0;
  const activeEpa = hasEpa ? wEpa : 0;
  const totalWeight = activeCur + activePri + activeEpa;

  if (totalWeight > 0) {
    // When EPA is present alongside COPR/prior (or when playedQuals === 0 with only EPA/prior),
    // totalWeight is 1.0 unless current COPR hasn't arrived yet after matches started.
    if (hasEpa && (!hasCur && wCur > 0)) {
      // Matches started but TBA COPR not computed yet: fall back cleanly to prior + EPA.
      return (activePri * priVal + activeEpa * epaVal) / totalWeight;
    }
    return (activeCur * curVal + activePri * priVal + activeEpa * epaVal) / totalWeight;
  }
  // Early in event (alpha = 0) when only current COPR exists (unusual, e.g. manual tests without EPA/prior).
  return hasCur ? curVal : hasPri ? priVal : epaVal;
}

/** Blends fouls or DPR linearly across qual progress (alpha * current + (1 - alpha) * prior). */
function blendPair(current: number | undefined, prior: number | undefined, alpha: number): number | null {
  const hasCur = finite(current), hasPri = finite(prior);
  if (hasCur && hasPri) return alpha * current + (1 - alpha) * prior;
  if (hasCur) return current;
  if (hasPri) return prior;
  return null;
}

/** Computes the full ranked Picklist and event distribution from live scout results + external TBA/Statbotics analysis. */
export function picklistFrom(
  results: Results,
  analysis: EventAnalysis | null,
  mapping: ScoutingMapping = {},
): PicklistData {
  const blend = blendWeights(analysis);
  const driveId = findQuestion(results.questions, mapping.drive, ["driver_rank", "drive_rank", "driver", "driving"], ["number"]);
  const defenseId = findQuestion(results.questions, mapping.defense, ["defense_rank", "defense", "defence"], ["number"]);
  const breakdownId = findQuestion(results.questions, mapping.breakdown, ["breakdown", "broke_down", "disabled"], ["yesno"]);
  const commentsId = findQuestion(results.questions, mapping.comments, ["comments", "notes", "comment"], ["text"]);

  // Gather all teams from event roster, scouted rows, and external analysis.
  const names = new Map<string, string>();
  for (const team of results.event?.teams ?? []) names.set(team.number, team.name);
  for (const row of results.rows) if (row.team && !names.has(row.team)) names.set(row.team, "");
  for (const num of Object.keys(analysis?.teams ?? {})) if (!names.has(num)) names.set(num, "");

  // Aggregate human scouting data per team in a single pass.
  const driveSum = new Map<string, { sum: number; n: number }>();
  const defSum = new Map<string, { sum: number; n: number }>();
  const breakdowns = new Map<string, number>();
  const scouted = new Map<string, number>();
  const notes = new Map<string, ScoutNote[]>();

  for (const row of results.rows) {
    if (!row.team || !row.counted) continue;
    const team = row.team;
    if (row.match) scouted.set(team, (scouted.get(team) ?? 0) + 1);

    if (driveId && Object.hasOwn(row.answers, driveId)) {
      const v = row.answers[driveId];
      if (finite(v)) {
        const cur = driveSum.get(team) ?? { sum: 0, n: 0 };
        cur.sum += v;
        cur.n += 1;
        driveSum.set(team, cur);
      }
    }
    if (defenseId && Object.hasOwn(row.answers, defenseId)) {
      const v = row.answers[defenseId];
      if (finite(v)) {
        const cur = defSum.get(team) ?? { sum: 0, n: 0 };
        cur.sum += v;
        cur.n += 1;
        defSum.set(team, cur);
      }
    }
    if (breakdownId && Object.hasOwn(row.answers, breakdownId) && row.answers[breakdownId] === true) {
      breakdowns.set(team, (breakdowns.get(team) ?? 0) + 1);
    }
    if (commentsId && Object.hasOwn(row.answers, commentsId)) {
      const v = row.answers[commentsId];
      if (typeof v === "string" && v !== NA && v.trim()) {
        const list = notes.get(team) ?? [];
        list.push({ match: row.match, text: v.trim() });
        notes.set(team, list);
      }
    }
  }

  const teams: PicklistRow[] = [];
  for (const [team, name] of names.entries()) {
    const ext = analysis?.teams[team];
    const autoRaw = blendPhase("auto", ext, blend);
    const teleopRaw = blendPhase("teleop", ext, blend);
    const endgameRaw = blendPhase("endgame", ext, blend);
    const hasScore = autoRaw !== null || teleopRaw !== null || endgameRaw !== null;
    const auto = autoRaw !== null ? round1(autoRaw) : null;
    const teleop = teleopRaw !== null ? round1(teleopRaw) : null;
    const endgame = endgameRaw !== null ? round1(endgameRaw) : null;
    const score = hasScore ? round1((autoRaw ?? 0) + (teleopRaw ?? 0) + (endgameRaw ?? 0)) : null;

    const foulsRaw = blendPair(ext?.fouls, ext?.priorFouls, blend.alpha);
    const dprRaw = blendPair(ext?.dpr, ext?.priorDpr, blend.alpha);
    const drive = driveSum.get(team);
    const def = defSum.get(team);
    const teamNotes = (notes.get(team) ?? []).sort((a, b) => byPlay(a.match, b.match));
    const isFirstEvent = Boolean(analysis?.priorsLoaded && ext?.hasPrior === false);

    teams.push({
      team,
      name,
      score,
      auto,
      teleop,
      endgame,
      fouls: foulsRaw !== null ? round1(foulsRaw) : null,
      dpr: dprRaw !== null ? round1(dprRaw) : null,
      opr: finite(ext?.opr) ? round1(ext.opr) : null,
      driveRank: drive ? round1(drive.sum / drive.n) : null,
      defenseRank: def ? round1(def.sum / def.n) : null,
      breakdowns: breakdowns.get(team) ?? 0,
      scouted: scouted.get(team) ?? 0,
      comments: teamNotes,
      commentsText: teamNotes.map(n => n.text).join(" | "),
      isFirstEvent,
    });
  }

  // Default order: highest blended score first, falling back to driver rank then team number.
  teams.sort((a, b) => {
    if (a.score !== null || b.score !== null) {
      if (a.score === null) return 1;
      if (b.score === null) return -1;
      if (b.score !== a.score) return b.score - a.score;
    }
    if (a.driveRank !== null || b.driveRank !== null) {
      if (a.driveRank === null) return 1;
      if (b.driveRank === null) return -1;
      if (b.driveRank !== a.driveRank) return b.driveRank - a.driveRank;
    }
    return byNumber({ number: a.team }, { number: b.team });
  });

  const distribution: Distribution = {};
  const collect = (key: MetricKey, pick: (row: PicklistRow) => number | null) => {
    const vals = teams.map(pick).filter((v): v is number => v !== null && Number.isFinite(v));
    if (vals.length >= 2) {
      const p25 = quantile(vals, 0.25), p75 = quantile(vals, 0.75);
      if (p25 !== null && p75 !== null) distribution[key] = { p25, p75 };
    }
  };
  collect("auto", r => r.auto);
  collect("teleop", r => r.teleop);
  collect("endgame", r => r.endgame);
  collect("total", r => r.score);
  collect("fouls", r => r.fouls);
  collect("dpr", r => r.dpr);
  collect("drive", r => r.driveRank);
  collect("defense", r => r.defenseRank);

  return {
    blend,
    teams,
    distribution,
    updatedAt: analysis?.updatedAt ?? null,
  };
}

/** Builds Match Planner match cards (blue vs red 6-robot breakdowns) using the same blended metrics as Picklist. */
export function plannerFrom(
  results: Results,
  analysis: EventAnalysis | null,
  ourTeam: string,
  mapping: ScoutingMapping = {},
): PlannerData {
  const { blend, teams, distribution, updatedAt } = picklistFrom(results, analysis, mapping);
  const byTeam = new Map(teams.map(t => [t.team, t]));
  const mine = ourTeam.trim().toUpperCase();

  const teamEntry = (num: string): PlannerTeam => {
    const row = byTeam.get(num);
    return {
      team: num,
      isFirstEvent: row?.isFirstEvent ?? false,
      auto: row?.auto ?? null,
      teleop: row?.teleop ?? null,
      endgame: row?.endgame ?? null,
      total: row?.score ?? null,
      fouls: row?.fouls ?? null,
      dpr: row?.dpr ?? null,
      drive: row?.driveRank ?? null,
      defense: row?.defenseRank ?? null,
    };
  };

  const sumOf = (side: PlannerTeam[]): number | null => {
    const known = side.filter(t => t.total !== null);
    if (!known.length) return null;
    return round1(known.reduce((acc, t) => acc + t.total!, 0));
  };

  const schedule = [...(results.event?.matches ?? [])].sort((a, b) => byPlay(a.key, b.key));
  const matches: PlannerMatch[] = schedule.map(m => {
    const qualMatch = /^qm(\d+)$/.exec(m.key);
    const isQual = qualMatch !== null;
    const qualNum = qualMatch ? Number(qualMatch[1]) : null;
    const blue = m.blue.map(teamEntry);
    const red = m.red.map(teamEntry);
    const alliance = mine && m.blue.includes(mine) ? "blue" : mine && m.red.includes(mine) ? "red" : null;
    const blueActual = m.score?.blue ?? null;
    const redActual = m.score?.red ?? null;
    const hasActual = blueActual !== null && redActual !== null;
    const played = hasActual || (isQual && qualNum !== null && analysis !== null && qualNum <= analysis.playedQuals);
    const winner = hasActual ? (blueActual > redActual ? "blue" : redActual > blueActual ? "red" : "tie") : null;

    return {
      key: m.key,
      label: matchName(m.key),
      isQual,
      alliance,
      played,
      blueTotal: sumOf(blue),
      redTotal: sumOf(red),
      blueActual,
      redActual,
      winner,
      blue,
      red,
    };
  });

  return { blend, matches, distribution, updatedAt };
}
