// Loads teams, matches and external analysis (COPR, OPR, climbs, prior events) from The Blue Alliance,
// and blends them with Statbotics EPA.
import { isOn } from "../shared/schedule.ts";
import { clean, isObject } from "../shared/text.ts";
import type { EventAnalysis, Match, PhasePoints, Team, TeamMetrics } from "../shared/types.ts";
import { activeEvent, eventAnalysis, eventInfo, loadedBefore, saveAnalysis, saveLoaded, type Loaded, type LoadedBefore } from "./db/events.ts";
import type { Db } from "./db/open.ts";
import { refuse } from "./errors.ts";
import { isDay, isMatchKey, isText, objectsIn, plain } from "./read.ts";
import { fetchEventEpa, type Statbotics } from "./statbotics.ts";

export const BLUE_ALLIANCE = "https://www.thebluealliance.com/api/v3";

export interface Tba {
  base: string; // another address in tests
  key: string | null;
}

/** null means: the same as last time. */
async function ask(tba: Tba, path: string, etag: string | undefined): Promise<{ data: unknown; etag: string } | null> {
  if (!tba.key) refuse(409, "This server has no key for The Blue Alliance. Set TBA_KEY on it, or type teams and matches by hand.");
  const headers = { "x-tba-auth-key": tba.key, ...(etag && { "if-none-match": etag }) };
  const answer = await fetch(tba.base + path, { headers, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (answer?.status === 304 && etag) return null;
  if (answer?.status === 401)
    refuse(502, "The Blue Alliance does not accept the key of this server. Make a new one and set it as TBA_KEY.");
  if (answer?.status === 404) refuse(404, "The Blue Alliance does not know this event. Check the key, for example 2027ilch.");
  const data: unknown = answer?.ok ? await answer.json().catch(() => null) : null;
  if (data === null) refuse(502, "The Blue Alliance does not answer. Try again in a minute, or type teams and matches by hand.");
  return { data, etag: answer!.headers.get("etag") ?? "" };
}

/** Best-effort TBA fetch for analysis endpoints (COPRs, OPRs, full breakdowns, prior events). Never throws. */
async function askOptional(
  tba: Tba,
  path: string,
  etag?: string,
  signal?: AbortSignal,
): Promise<{ unchanged: true } | { unchanged: false; data: unknown; etag: string } | null> {
  if (!tba.key || signal?.aborted) return null;
  const headers = { "x-tba-auth-key": tba.key, ...(etag && { "if-none-match": etag }) };
  const timeout = AbortSignal.timeout(20_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const answer = await fetch(tba.base + path, { headers, signal: combined }).catch(() => null);
  if (answer?.status === 304 && etag) return { unchanged: true };
  if (!answer?.ok) return null;
  const data: unknown = await answer.json().catch(() => null);
  if (data === null) return null;
  return { unchanged: false, data, etag: answer.headers.get("etag") ?? "" };
}

/* ---------- reading what came ---------- */

type Line = Record<string, unknown>;

const nonsense = () =>
  refuse(502, "The Blue Alliance sent something this server cannot read. Try again later, or type teams and matches by hand.");

function aboutOf(e: unknown): Pick<Loaded, "name" | "starts" | "ends"> {
  if (!isObject(e) || !isText(e.name) || !isDay(e.start_date) || !isDay(e.end_date)) return nonsense();
  return { name: plain(e.name), starts: e.start_date, ends: e.end_date };
}

/** Leaves out single lines that make no sense, so that they do not cost the others. When none of them does, something else is wrong. */
function linesOf<T>(data: unknown, read: (line: Line) => T | null): T[] {
  if (!Array.isArray(data)) return nonsense();
  const lines = objectsIn(data).map(read).filter(line => line !== null);
  return data.length && !lines.length ? nonsense() : lines;
}

/** "frc9980B" is robot 9980B. */
const teamIn = (key: unknown) => (isText(key) ? /^frc(\w{1,10})$/.exec(key)?.[1] : undefined);

function teamOf({ key, nickname, name }: Line): Team | null {
  const number = teamIn(key), called = [nickname, name].find((x): x is string => isText(x) && x !== "");
  return number ? { number, name: plain(called) } : null;
}

function matchOf({ key, predicted_time, time, alliances }: Line): Match | null {
  const name = isText(key) ? key.split("_").at(-1) : null; // "2027ilch_qm14" is qm14
  const red = sideOf(alliances, "red"), blue = sideOf(alliances, "blue");
  if (!isMatchKey(name) || !red || !blue) return null;
  const score = red.score !== null && blue.score !== null && { red: red.score, blue: blue.score };
  return {
    key: name,
    time: [predicted_time, time].find(x => typeof x === "number") ?? null,
    red: red.teams,
    blue: blue.teams,
    ...(score && { score }),
  };
}

function sideOf(alliances: unknown, color: "red" | "blue"): { teams: string[]; score: number | null } | null {
  const side = isObject(alliances) ? alliances[color] : null;
  if (!isObject(side) || !Array.isArray(side.team_keys)) return null;
  const teams = side.team_keys.map(teamIn).filter(team => team !== undefined);
  if (teams.length < side.team_keys.length) return null;
  return { teams, score: typeof side.score === "number" && side.score >= 0 ? side.score : null }; // -1 or nothing: not played yet
}

/** Asks for the three parts of an event. What has not changed is taken from the last time. */
async function askEvent(tba: Tba, key: string, before: LoadedBefore): Promise<LoadedBefore> {
  const known = before.loaded, etags = known ? { ...before.etags } : {};
  const part = async <T>(name: string, path: string, read: (data: unknown) => T, old: T | undefined): Promise<T> => {
    const answer = await ask(tba, "/event/" + key + path + "/simple", etags[name]);
    if (!answer) return old!;
    etags[name] = answer.etag;
    return read(answer.data);
  };
  const { name, starts, ends } = await part("event", "", aboutOf, known ?? undefined);
  const teams = await part("teams", "/teams", list => linesOf(list, teamOf), known?.teams);
  const matches = await part("matches", "/matches", list => linesOf(list, matchOf), known?.matches);
  // An empty list after a full one is a hiccup over there. Taking it would empty the schedule on every phone.
  const loaded: Loaded = {
    name,
    starts,
    ends,
    teams: teams.length || !known ? teams : known.teams,
    matches: matches.length || !known ? matches : known.matches,
  };
  return clean({ loaded, etags });
}

export async function loadEvent(db: Db, tba: Tba, key: string): Promise<void> {
  if (!/^\d{4}[a-z][a-z0-9]{1,15}$/.test(key)) refuse(400, "This is not the key of an event. It looks like 2027ilch.");
  await saveLoaded(db, key, await askEvent(tba, key, await loadedBefore(db, key)));
}

/** Called every five minutes. Teams, times and scores change all day while an event runs. */
export async function refreshEvent(db: Db, tba: Tba, now = Date.now()): Promise<void> {
  const event = await activeEvent(db);
  if (!tba.key || !event || !isOn(event, now)) return;
  if ((await loadedBefore(db, event.key)).loaded) await loadEvent(db, tba, event.key);
}

/* ---------- external analysis: COPRs, OPRs, match climbs, prior events & Statbotics EPA ---------- */

const AUTO_CLIMB_PTS: Record<string, number> = { Level1: 15, Level2: 15, Level3: 15 };
const ENDGAME_CLIMB_PTS: Record<string, number> = { Level1: 10, Level2: 20, Level3: 30 };

const finite = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** Turns a TBA `{ frc4607: 12.3 }` map into `{ "4607": 12.3 }`. */
function teamNumbersOf(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObject(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const team = teamIn(k), n = finite(v);
    if (team && n !== null) out[team] = n;
  }
  return out;
}

interface ParsedCoprs {
  phases: Record<string, PhasePoints>;
  fouls: Record<string, number>;
  /** True when the 2026 REBUILT Hub Fuel COPRs were used (which exclude per-robot tower climb points). */
  usesTowerClimbs: boolean;
}

/**
 * Extracts per-team auto/teleop/endgame COPR points and foulPoints.
 * Recognizes 2026 REBUILT Hub Fuel Count keys directly and falls back to generic season COPR keys for 2027+ / other seasons.
 */
export function parseCoprs(data: unknown): ParsedCoprs {
  if (!isObject(data)) return { phases: {}, fouls: {}, usesTowerClimbs: false };
  const byLower = new Map<string, unknown>();
  for (const [k, v] of Object.entries(data)) byLower.set(k.toLowerCase(), v);
  const pick = (names: string[]): Record<string, number> => {
    for (const name of names) {
      const found = byLower.get(name.toLowerCase());
      if (isObject(found)) return teamNumbersOf(found);
    }
    return {};
  };

  const fouls = pick(["foulPoints", "Foul Points"]);
  const hasRebuilt = ["Hub Auto Fuel Count", "Hub Teleop Fuel Count", "Hub Endgame Fuel Count"]
    .some(k => byLower.has(k.toLowerCase()));

  let autoMap: Record<string, number>, teleopMap: Record<string, number>, endgameMap: Record<string, number>;
  let usesTowerClimbs = false;
  if (hasRebuilt) {
    autoMap = pick(["Hub Auto Fuel Count"]);
    teleopMap = pick(["Hub Teleop Fuel Count"]);
    endgameMap = pick(["Hub Endgame Fuel Count"]);
    usesTowerClimbs = true;
  } else {
    autoMap = pick(["autoPoints", "Auto Points", "totalAutoPoints", "autoFuelPoints", "autoGamePiecePoints"]);
    teleopMap = pick(["teleopPoints", "Teleop Points", "totalTeleopPoints", "teleopGamePiecePoints"]);
    endgameMap = pick(["endGamePoints", "endgamePoints", "Endgame Points", "endGameBargePoints", "endGameClimbPoints", "endgameTowerPoints"]);
    const totalMap = pick(["totalPoints", "Total Points"]);
    // In many FRC seasons, TBA's teleopPoints includes endGamePoints. Avoid double-counting when total ≈ auto + teleop + fouls.
    const teamsWithAll = Object.keys(totalMap).filter(t => t in autoMap && t in teleopMap && t in endgameMap);
    if (teamsWithAll.length >= 3) {
      let inclErr = 0, exclErr = 0;
      for (const t of teamsWithAll) {
        const expected = totalMap[t]! - (fouls[t] ?? 0);
        inclErr += Math.abs(autoMap[t]! + teleopMap[t]! - expected);
        exclErr += Math.abs(autoMap[t]! + teleopMap[t]! + endgameMap[t]! - expected);
      }
      if (inclErr + 1 < exclErr) {
        const adjusted: Record<string, number> = {};
        for (const [t, val] of Object.entries(teleopMap)) adjusted[t] = Math.max(0, val - (endgameMap[t] ?? 0));
        teleopMap = adjusted;
      }
    }
  }

  const allTeams = new Set([...Object.keys(autoMap), ...Object.keys(teleopMap), ...Object.keys(endgameMap)]);
  const phases: Record<string, PhasePoints> = {};
  for (const team of allTeams) {
    phases[team] = {
      auto: Math.max(0, autoMap[team] ?? 0),
      teleop: Math.max(0, teleopMap[team] ?? 0),
      endgame: Math.max(0, endgameMap[team] ?? 0),
    };
  }
  return { phases, fouls, usesTowerClimbs };
}

interface ParsedOprs {
  oprs: Record<string, number>;
  dprs: Record<string, number>;
}

export function parseOprs(data: unknown): ParsedOprs {
  if (!isObject(data)) return { oprs: {}, dprs: {} };
  return { oprs: teamNumbersOf(data.oprs), dprs: teamNumbersOf(data.dprs) };
}

interface ParsedBreakdowns {
  playedQuals: number;
  totalQuals: number;
  autoClimb: Record<string, number>;
  endgameClimb: Record<string, number>;
}

/** Extracts qual match progress and 2026 per-robot auto/endgame tower climb averages from full TBA match breakdowns. */
export function parseMatchBreakdowns(data: unknown): ParsedBreakdowns {
  const autoSum: Record<string, number> = {}, autoCount: Record<string, number> = {};
  const endSum: Record<string, number> = {}, endCount: Record<string, number> = {};
  let totalQuals = 0, playedQuals = 0;

  if (Array.isArray(data)) {
    for (const row of objectsIn(data)) {
      const isQual = row.comp_level === "qm";
      if (isQual) totalQuals++;
      if (!isObject(row.score_breakdown) || !isObject(row.alliances)) continue;
      if (isQual) playedQuals++;

      for (const side of ["blue", "red"] as const) {
        const scores = row.score_breakdown[side], alliance = row.alliances[side];
        if (!isObject(scores) || !isObject(alliance) || !Array.isArray(alliance.team_keys)) continue;
        const hasAutoTower = "autoTowerRobot1" in scores || "autoTowerRobot2" in scores || "autoTowerRobot3" in scores;
        const hasEndTower = "endGameTowerRobot1" in scores || "endGameTowerRobot2" in scores || "endGameTowerRobot3" in scores;
        if (!hasAutoTower && !hasEndTower) continue;

        for (let idx = 0; idx < alliance.team_keys.length; idx++) {
          const team = teamIn(alliance.team_keys[idx]);
          if (!team) continue;
          if (hasAutoTower) {
            const val = scores["autoTowerRobot" + (idx + 1)];
            const pts = typeof val === "string" ? (AUTO_CLIMB_PTS[val] ?? 0) : 0;
            autoSum[team] = (autoSum[team] ?? 0) + pts;
            autoCount[team] = (autoCount[team] ?? 0) + 1;
          }
          if (hasEndTower) {
            const val = scores["endGameTowerRobot" + (idx + 1)];
            const pts = typeof val === "string" ? (ENDGAME_CLIMB_PTS[val] ?? 0) : 0;
            endSum[team] = (endSum[team] ?? 0) + pts;
            endCount[team] = (endCount[team] ?? 0) + 1;
          }
        }
      }
    }
  }

  const meanOf = (sum: Record<string, number>, count: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const [team, n] of Object.entries(count)) if (n > 0) out[team] = sum[team]! / n;
    return out;
  };
  return { playedQuals, totalQuals, autoClimb: meanOf(autoSum, autoCount), endgameClimb: meanOf(endSum, endCount) };
}

interface PriorResult {
  priorCopr?: PhasePoints;
  priorFouls?: number;
  priorDpr?: number;
  hasPrior: boolean;
}

/**
 * Looks up each team's most recent prior event in the same season with valid COPR/OPR data.
 * Memoizes per-prior-event fetches and runs with bounded concurrency so event loading stays responsive.
 */
async function fetchPriorEvents(
  tba: Tba,
  eventKey: string,
  currentStarts: string,
  teams: string[],
  signal?: AbortSignal,
): Promise<Record<string, PriorResult>> {
  const yearMatch = /^(\d{4})/.exec(eventKey);
  if (!yearMatch || !tba.key || !teams.length) return {};
  const year = yearMatch[1]!;

  const coprCache = new Map<string, Promise<ParsedCoprs | null>>();
  const oprCache = new Map<string, Promise<ParsedOprs | null>>();
  const getCoprs = (ek: string) => {
    let p = coprCache.get(ek);
    if (!p) {
      p = askOptional(tba, `/event/${ek}/coprs`, undefined, signal)
        .then(res => (res && !res.unchanged ? parseCoprs(res.data) : null));
      coprCache.set(ek, p);
    }
    return p;
  };
  const getOprs = (ek: string) => {
    let p = oprCache.get(ek);
    if (!p) {
      p = askOptional(tba, `/event/${ek}/oprs`, undefined, signal)
        .then(res => (res && !res.unchanged ? parseOprs(res.data) : null));
      oprCache.set(ek, p);
    }
    return p;
  };

  const results: Record<string, PriorResult> = {};
  let cursor = 0;
  const CONCURRENCY = 6;

  async function worker() {
    while (cursor < teams.length && !signal?.aborted) {
      const team = teams[cursor++]!;
      const res = await askOptional(tba, `/team/frc${encodeURIComponent(team)}/events/${year}/simple`, undefined, signal);
      if (!res || res.unchanged || !Array.isArray(res.data)) {
        results[team] = { hasPrior: false };
        continue;
      }
      const priorEvents = objectsIn(res.data)
        .filter(e => isText(e.key) && e.key !== eventKey && isDay(e.start_date) && e.start_date < currentStarts)
        .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));

      let priorCopr: PhasePoints | undefined, priorFouls: number | undefined, priorDpr: number | undefined;
      for (const prior of priorEvents) {
        if (signal?.aborted) break;
        const ek = prior.key as string;
        if (!priorCopr) {
          const parsed = await getCoprs(ek);
          if (parsed && team in parsed.phases) {
            priorCopr = parsed.phases[team];
            if (team in parsed.fouls) priorFouls = parsed.fouls[team];
          }
        }
        if (priorDpr === undefined) {
          const parsed = await getOprs(ek);
          const dpr = parsed?.dprs[team];
          if (dpr !== undefined && dpr !== 0) priorDpr = dpr;
        }
        if (priorCopr && priorDpr !== undefined) break;
      }
      results[team] = {
        ...(priorCopr && { priorCopr }),
        ...(priorFouls !== undefined && { priorFouls }),
        ...(priorDpr !== undefined && { priorDpr }),
        hasPrior: Boolean(priorCopr),
      };
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, teams.length) }, worker));
  return results;
}

const hasAnyMetric = (m: TeamMetrics): boolean =>
  Boolean(m.copr || m.priorCopr || m.epa || m.fouls !== undefined || m.priorFouls !== undefined
    || m.dpr !== undefined || m.priorDpr !== undefined || m.opr !== undefined);

/**
 * Refreshes external TBA (COPR, OPR, match climbs, once-per-event prior events) and Statbotics (EPA) analysis for an event.
 * Best-effort: failures never throw or break scouting.
 */
export async function refreshAnalysis(
  db: Db,
  tba: Tba,
  statbotics: Statbotics,
  key: string,
  signal?: AbortSignal,
): Promise<EventAnalysis | null> {
  const event = await eventInfo(db, key);
  if (!event || signal?.aborted) return null;
  const existing = await eventAnalysis(db, key);
  const { etags: storedEtags } = await loadedBefore(db, key);

  const epaPromise = fetchEventEpa(statbotics, key, signal);
  const newEtags: Record<string, string> = {};

  let breakdowns: ParsedBreakdowns | null = null;
  let coprs: ParsedCoprs | null = null;
  let oprs: ParsedOprs | null = null;
  let matchesUnchanged = false, coprsUnchanged = false, oprsUnchanged = false;

  if (tba.key && /^\d{4}[a-z][a-z0-9]{1,15}$/.test(key)) {
    const matchesRes = await askOptional(tba, `/event/${key}/matches`, existing ? storedEtags.analysisMatches : undefined, signal);
    if (matchesRes?.unchanged) {
      matchesUnchanged = true;
    } else if (matchesRes && !matchesRes.unchanged) {
      if (matchesRes.etag) newEtags.analysisMatches = matchesRes.etag;
      breakdowns = parseMatchBreakdowns(matchesRes.data);
    }

    // Only use ETags on COPR/OPR when matches also did not change, so tower climbs and fuel COPRs never go out of sync.
    const [coprsRes, oprsRes] = await Promise.all([
      askOptional(tba, `/event/${key}/coprs`, matchesUnchanged && existing ? storedEtags.analysisCoprs : undefined, signal),
      askOptional(tba, `/event/${key}/oprs`, matchesUnchanged && existing ? storedEtags.analysisOprs : undefined, signal),
    ]);
    if (coprsRes?.unchanged) coprsUnchanged = true;
    else if (coprsRes && !coprsRes.unchanged) {
      if (coprsRes.etag) newEtags.analysisCoprs = coprsRes.etag;
      coprs = parseCoprs(coprsRes.data);
    }
    if (oprsRes?.unchanged) oprsUnchanged = true;
    else if (oprsRes && !oprsRes.unchanged) {
      if (oprsRes.etag) newEtags.analysisOprs = oprsRes.etag;
      oprs = parseOprs(oprsRes.data);
    }
  }

  const epa = await epaPromise;
  if (signal?.aborted) return existing;

  // Prior-event lookups happen once per event and are cached on the event row.
  let priors: Record<string, PriorResult> | null = null;
  let priorsLoaded = existing?.priorsLoaded ?? false;
  if (tba.key && !priorsLoaded && isDay(event.starts) && event.teams.length > 0 && /^\d{4}[a-z][a-z0-9]{1,15}$/.test(key)) {
    priors = await fetchPriorEvents(tba, key, event.starts, event.teams.map(t => t.number), signal);
    if (!signal?.aborted) priorsLoaded = true;
  }

  const qualMatches = event.matches.filter(m => /^qm\d+$/.test(m.key));
  const fallbackPlayed = qualMatches.filter(m => m.score != null).length;
  const totalQuals = breakdowns?.totalQuals || (matchesUnchanged && existing ? existing.totalQuals : qualMatches.length);
  const playedQuals = breakdowns ? breakdowns.playedQuals : (matchesUnchanged && existing ? existing.playedQuals : fallbackPlayed);

  const allTeamNumbers = new Set<string>([
    ...event.teams.map(t => t.number),
    ...Object.keys(existing?.teams ?? {}),
    ...Object.keys(coprs?.phases ?? {}),
    ...Object.keys(coprs?.fouls ?? {}),
    ...Object.keys(oprs?.oprs ?? {}),
    ...Object.keys(oprs?.dprs ?? {}),
    ...Object.keys(epa ?? {}),
    ...Object.keys(breakdowns?.autoClimb ?? {}),
    ...Object.keys(breakdowns?.endgameClimb ?? {}),
  ]);

  const teams: Record<string, TeamMetrics> = {};
  for (const team of allTeamNumbers) {
    const prev = existing?.teams[team];
    const next: TeamMetrics = {};

    // Current event COPR (+ per-robot tower climb points for 2026 REBUILT).
    if (coprsUnchanged && prev?.copr) {
      next.copr = prev.copr;
    } else if (coprs && (team in coprs.phases || (coprs.usesTowerClimbs && (team in (breakdowns?.autoClimb ?? {}) || team in (breakdowns?.endgameClimb ?? {}))))) {
      const base = coprs.phases[team] ?? { auto: 0, teleop: 0, endgame: 0 };
      const autoClimb = coprs.usesTowerClimbs ? (breakdowns?.autoClimb[team] ?? 0) : 0;
      const endClimb = coprs.usesTowerClimbs ? (breakdowns?.endgameClimb[team] ?? 0) : 0;
      next.copr = { auto: base.auto + autoClimb, teleop: base.teleop, endgame: base.endgame + endClimb };
    } else if (!coprs && !tba.key && prev?.copr) {
      next.copr = prev.copr;
    }

    // Current fouls
    if (coprsUnchanged && prev?.fouls !== undefined) next.fouls = prev.fouls;
    else if (coprs && team in coprs.fouls) next.fouls = coprs.fouls[team];

    // Current OPR / DPR
    if (oprsUnchanged && prev?.opr !== undefined) next.opr = prev.opr;
    else if (oprs && team in oprs.oprs) next.opr = oprs.oprs[team];
    if (oprsUnchanged && prev?.dpr !== undefined) next.dpr = prev.dpr;
    else if (oprs && team in oprs.dprs) next.dpr = oprs.dprs[team];

    // Statbotics EPA (preserve previous if Statbotics temporarily timed out)
    if (epa && team in epa) next.epa = epa[team];
    else if (!epa && prev?.epa) next.epa = prev.epa;

    // Prior event COPR / fouls / DPR
    const prior = priors?.[team];
    if (prior) {
      if (prior.priorCopr) next.priorCopr = prior.priorCopr;
      if (prior.priorFouls !== undefined) next.priorFouls = prior.priorFouls;
      if (prior.priorDpr !== undefined) next.priorDpr = prior.priorDpr;
      next.hasPrior = prior.hasPrior;
    } else if (prev) {
      if (prev.priorCopr) next.priorCopr = prev.priorCopr;
      if (prev.priorFouls !== undefined) next.priorFouls = prev.priorFouls;
      if (prev.priorDpr !== undefined) next.priorDpr = prev.priorDpr;
      if (prev.hasPrior !== undefined) next.hasPrior = prev.hasPrior;
    }

    if (hasAnyMetric(next) || next.hasPrior !== undefined) teams[team] = next;
  }

  const anyUseful = Object.values(teams).some(hasAnyMetric);
  if (!anyUseful && !existing) return null;

  const analysis: EventAnalysis = {
    playedQuals,
    totalQuals,
    priorsLoaded,
    teams,
    updatedAt: new Date().toISOString(),
  };
  await saveAnalysis(db, key, analysis, newEtags);
  return analysis;
}

/** Called every five minutes alongside refreshEvent while an event is running. */
export async function refreshActiveAnalysis(
  db: Db,
  tba: Tba,
  statbotics: Statbotics,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<void> {
  const event = await activeEvent(db);
  if (!event || event.practice) return;
  if (!isOn(event, now) && (await eventAnalysis(db, event.key))) return;
  if ((await loadedBefore(db, event.key)).loaded) await refreshAnalysis(db, tba, statbotics, event.key, signal);
}
