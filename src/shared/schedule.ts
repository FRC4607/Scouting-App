// Matches, seats, the days of an event, the match on the field, and what a scout should do next.
import type { EventInfo, Match, Seat, Team } from "./types.ts";

export const SEATS: Seat[] = ["red1", "red2", "red3", "blue1", "blue2", "blue3"];
/** "red2" is shown as "Red 2". The word is always there, because color alone does not work for everyone. */
export const seatName = (s: Seat) => (s.startsWith("red") ? "Red " : "Blue ") + s.at(-1);
export const sideOf = (s: Seat) => (s.startsWith("red") ? "red" : "blue") as "red" | "blue";
export const teamIn = (m: Match, s: Seat): string | null => m[sideOf(s)][Number(s.at(-1)) - 1] ?? null;
export const seatOf = (m: Match, team: string): Seat | null => SEATS.find(s => teamIn(m, s) === team) ?? null;

const KEY = /^(p|qm|ef|qf|sf|f)(\d+)(?:m(\d+))?$/;
const LEVEL = ["p", "qm", "ef", "qf", "sf", "f"];

/** "qm14" is "Q14", "sf3m1" is "Semifinal 3", "f1m2" is "Final 2". */
export function matchName(key: string, short = false): string {
  const [, level, set, game] = KEY.exec(key) ?? [];
  if (!level) return key;
  if (level === "p") return (short ? "P" : "Practice ") + set;
  if (level === "qm") return "Q" + set;
  if (level === "f") return (short ? "F" : "Final ") + (game ?? set);
  const name = { ef: ["E", "Eighthfinal "], qf: ["QF", "Quarterfinal "], sf: ["SF", "Semifinal "] }[level]!;
  return name[short ? 0 : 1] + set! + (game && game !== "1" ? (short ? "-" : ", game ") + game : "");
}

/**
 * Sorts keys of matches in the order they are played. In a best of three the second games come after the first games of all pairs.
 * What has no match, such as a report from the pits, comes first.
 */
export function byPlay(a: string | null, b: string | null): number {
  const [, la, sa, ga] = KEY.exec(a ?? "") ?? [], [, lb, sb, gb] = KEY.exec(b ?? "") ?? [];
  return LEVEL.indexOf(la ?? "") - LEVEL.indexOf(lb ?? "") || Number(ga ?? 1) - Number(gb ?? 1) || Number(sa ?? 0) - Number(sb ?? 0);
}

/** Sorts teams by their numbers, and 9980B behind 9980. */
export const byNumber = (a: Pick<Team, "number">, b: Pick<Team, "number">): number =>
  (Number.parseInt(a.number) || 0) - (Number.parseInt(b.number) || 0) || a.number.localeCompare(b.number);

/* ---------- days ---------- */

export const DAY = 24 * 60 * 60 * 1000; // ms

/** The last day of an event ends everywhere on earth within two days after it began in Greenwich. now is in milliseconds. */
export const isOver = ({ ends }: Pick<EventInfo, "ends">, now: number): boolean => now >= Date.parse(ends) + 2 * DAY;
type Days = Pick<EventInfo, "starts" | "matches">;
/** So many ms before its first match, or its first day as long as no match has a time. */
function beforeFirst({ starts, matches }: Days, ms: number): number {
  const times = matches.flatMap(({ time }) => time ?? []);
  return times.length ? Math.min(...times) * 1000 - ms : Date.parse(starts);
}
const HOUR = 60 * 60 * 1000;
/** When it begins, in ms. */
export const beganAt = (event: Days): number => beforeFirst(event, 2 * HOUR);
/**
 * From when on, in ms, a report that lies in another event may belong to this one. The pits are open from the first day on. About a match it is
 * a quarter of an hour before the first one: whoever has saved it earlier has only tried the form, or was at another event that day.
 */
export const straysFrom = (event: Days, isAboutMatch: boolean): number =>
  (isAboutMatch ? beforeFirst(event, HOUR / 4) : Date.parse(event.starts));
/** From the day before to the day after, because the dates are those of the place where the event is. */
export const isOn = ({ starts, ends }: Pick<EventInfo, "starts" | "ends">, now: number): boolean =>
  now > Date.parse(starts) - DAY && now < Date.parse(ends) + 2 * DAY;

/* ---------- the match on the field ---------- */

export const LASTS = 8 * 60; // seconds from the planned time of a match until it is over
const BEFORE = 2 * 60; // seconds; by then the robots stand on the field

/** The match on the field, probably, because the times are planned ones. A match with a score is over. now is in milliseconds. */
export const playedNow = (matches: Match[], now: number): Match | undefined =>
  matches.findLast(({ time, score }) => time !== null && !score && now / 1000 > time - BEFORE && now / 1000 < time + LASTS);

/* ---------- what comes next ---------- */

interface Next {
  match: Match | null; // the one big button
  after: Match[]; // the two that follow
  likely: Match[]; // offered instead of the big button when the phone cannot know where the event is
}
const BREAK = 25 * 60; // seconds; whoever has begun no report for so long has missed something, or the field had a break

/**
 * The next match is the one after the last match this phone saved or skipped, not the first gap:
 * a scout who missed one match must not be sent back to it all day. lastStart and now are in seconds.
 */
export function nextMatch(matches: Match[], last: string | null, lastStart: number, now: number): Next {
  const at = matches.findIndex(m => m.key === last), next = matches[at + 1] ?? null, isOpen = (m: Match) => m.time! > now - LASTS;
  const isInTheFlow = at >= 0 && now - lastStart < BREAK; // then the event is late, and not the scout
  if (!next || next.time === null || isOpen(next) || isInTheFlow) return { match: next, after: matches.slice(at + 2, at + 4), likely: [] };
  // This phone has joined while the event is running, or it comes back after a break. A guess would put reports under the wrong match.
  const open = matches.findIndex(m => m.time !== null && isOpen(m)), from = open < 0 ? matches.length : open;
  const around = matches.slice(Math.max(0, from - 1), from + 3);
  return { match: null, after: [], likely: at < 0 ? around : [...new Set([next, ...around])] };
}
