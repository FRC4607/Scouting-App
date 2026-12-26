// Which robots of which matches have a report, where the missing ones are, and which phones somebody has to find. For the lead scout, who
// has to get them while the match is fresh.
import type { NewResults, Row } from "./api.ts";
import { byPlay, DAY, LASTS, SEATS, seatOf, sideOf, teamIn } from "./schedule.ts";
import { isSame } from "./text.ts";
import type { EventInfo, Match, Seat } from "./types.ts";

export type State =
  | "in"
  | "twice" // several reports about the same robot
  | "other robot" // the report from this seat has a number that does not play there
  | "other side" // the report about this robot says the other alliance, for example because the number was typed in another event
  | "on a phone" // a phone has said that it holds it
  | "being written" // the match has only just ended
  | "silent" // the phone of this scout has not been heard of since the match, so it is most likely there
  | "begun" // a phone has said that somebody fills it in there and has not saved it yet
  | "missing"
  | "not played";
const NOT_IN: State[] = ["on a phone", "being written", "silent", "begun", "missing"];

export interface Cell {
  match: string;
  seat: Seat;
  team: string | null; // from the schedule. It can know a match of the playoffs before its teams
  state: State;
  scout: string; // who has it or should have it, "Noor or Jonah" when it can be either; empty for everybody who is not an admin
  since: string | null; // when the phone was last heard of, for "silent"
  reports: Row[];
}

interface Known {
  event: Pick<EventInfo, "matches">;
  rows: Row[];
  forms: string[]; // ids: the match form first, then those about robots that are off the phones by now
  held: NewResults["held"];
  phones: NewResults["phones"];
  seats: Partial<Record<Seat, string>>; // the plan, only for admins
  asOf?: number; // ms, when the server said all this. Without it nothing counts as being written
}

export interface Coverage {
  matches: { key: string; cells: Cell[] }[]; // in the order they are played, six cells each
  played: number; // so many of them are over
  notIn: Cell[]; // the last match first
  strange: Cell[]; // "twice", "other robot" and "other side"
}

const WRITING = 5 * 60_000; // ms after the first report about a match. Until then the other scouts may still be writing theirs
const NIGHT = 8 * 60 * 60_000; // ms; no break during a day is as long

export function coverageOf({ event, rows: all, forms, held: everywhere, phones, seats, asOf = NaN }: Known): Coverage {
  const counting = matchFormsIn(all, forms), isOne = ({ form }: { form: string }) => counting.has(form);
  const rows = all.filter(isOne), held = everywhere.filter(isOne);
  const matches = matchesOf(event, rows), reports = matches.map(({ key }) => rows.filter(({ match }) => match === key));
  const played = playedSoFar(matches, reports);

  /** When a match was over, in ms: its first report tells, or else that of the next match. The plan comes last, because events run late. */
  const endOf = (n: number): number => {
    if (reports[n]!.length) return Math.min(...reports[n]!.map(row => Date.parse(row.savedAt)));
    return n + 1 < played ? endOf(n + 1) : (matches[n]!.time ?? 0) * 1000;
  };
  const ends = matches.map((_, n) => endOf(n));
  /** Who sat at this seat, match by match. Whoever fills in a missing one an hour later, from the video or a sheet, did not. */
  const sat = (seat: Seat) => reports.map((all, n) => all.find(row => row.seat === seat && Date.parse(row.savedAt) - ends[n]! < HOUR)?.scout);

  const cellOf = (match: Match, n: number, seat: Seat): Cell => {
    const team = teamIn(match, seat), from = reports[n]!.filter(row => row.seat === seat);
    // As long as the schedule has no team for this seat, whatever number its scout has typed is right.
    const about = team ? reports[n]!.filter(row => row.team === team) : from;
    const cell = (state: State, more: Partial<Cell> = {}): Cell =>
      ({ match: match.key, seat, team, state, scout: "", since: null, reports: about.length ? about : from, ...more });
    // What names a robot that does not play here counts for that robot. Nobody would find it once the right one has a report as well.
    const wrong = team ? from.filter(row => !seatOf(match, row.team ?? "")) : [];
    if (about.length && wrong.length) return cell("other robot", { scout: wrong[0]!.scout, reports: [...wrong, ...about] });
    if (about.length > 1) return cell("twice", { scout: about.map(row => row.scout).filter(Boolean).join(", ") });
    // Only the alliance matters. In playoffs a new schedule can bring the three robots of an alliance in another order.
    if (about[0]) return cell(about[0].seat && sideOf(about[0].seat) !== sideOf(seat) ? "other side" : "in", { scout: about[0].scout });
    if (from.length) return cell("other robot", { scout: from[0]!.scout });
    const isNobody = !team && match[sideOf(seat)].length > 0; // in this alliance are only two robots
    if (n >= played || isNobody) return cell("not played", { scout: seats[seat] ?? "" });
    const there = held.filter(one => one.match === match.key && (one.seat === seat || (team && one.team === team)));
    const saved = there.find(({ begun }) => !begun), begun = there.find(one => one.begun);
    if (saved) return cell("on a phone", { scout: saved.name });

    const names = begun?.name ? [begun.name] : whoHasIt(sat(seat), ends, n, seats[seat]);
    if (reports[n]!.length && asOf - ends[n]! < WRITING) return cell("being written", { scout: names.join(" or ") });
    // When it can be either, the last one who reported may have gone home. Then only the phone of the other one tells something. When the
    // server knows none of that one, a tablet has most likely changed hands without a signal, and the server has only the name from before.
    const scout = names.findLast(name => phoneOf(phones, name)) ?? names.at(-1) ?? "", phone = phoneOf(phones, scout);
    if (Date.parse(phone?.seenAt ?? "") < ends[n]!) return cell("silent", { scout, since: phone!.seenAt });
    return cell(begun ? "begun" : "missing", { scout: names.join(" or ") });
  };
  const board = matches.map((match, n) => ({ key: match.key, cells: SEATS.map(seat => cellOf(match, n, seat)) }));
  const pick = (states: State[]) => board.toReversed().flatMap(({ cells }) => cells.filter(({ state }) => states.includes(state)));
  return { matches: board, played, notIn: pick(NOT_IN), strange: pick(["twice", "other robot", "other side"]) };
}

/**
 * A robot has one match report, and it can lie on another form than the one that is the match form now, because an admin has replaced that
 * during the event or has taken all forms off the phones in the evening. Without those a whole day would be missing. An extra form is
 * different: most of its reports are about robots that have a match report as well, and it must not hide that others have none.
 */
function matchFormsIn(rows: Row[], [now = "", ...away]: string[]): Set<string> {
  const placesOn = (form: string) => rows.filter(row => row.form === form).map(({ match, team }) => match + " " + team);
  const forms = new Set([now]), known = new Set(placesOn(now));
  const others = away.map(form => ({ form, places: placesOn(form) })).sort((a, b) => b.places.length - a.places.length);
  for (const { form, places } of others) {
    if (places.filter(place => known.has(place)).length * 2 > places.length) continue;
    forms.add(form);
    for (const place of places) known.add(place);
  }
  return forms;
}

const isPlayoff = (key: string) => !/^(p|qm)\d/.test(key);
/**
 * The schedule, and what scouts have typed because it was not in there. Many teams stop scouting when the alliances are picked, so the
 * playoffs are left out until somebody has reported one of them.
 */
function matchesOf({ matches }: Known["event"], rows: Row[]): Match[] {
  const reported = [...new Set(rows.flatMap(({ match }) => match ?? []))], hasPlayoffs = reported.some(isPlayoff);
  const typed = reported.filter(key => !key.startsWith("p") && !matches.some(match => match.key === key));
  return [...matches, ...typed.map((key): Match => ({ key, time: null, red: [], blue: [] }))]
    .filter(({ key }) => hasPlayoffs || !isPlayoff(key)).sort((a, b) => byPlay(a.key, b.key));
}

/**
 * How many matches are over. The planned time is no measure, because events run late. A match is over when it has a score or reports about
 * two robots, and so are all before it. One report is not enough, because a scout may have picked the wrong match. When two later matches
 * have one as well, it is: then only one phone has signal, and all others have to be found.
 */
function playedSoFar(matches: Match[], reports: Row[][]): number {
  const robots = reports.map(all => new Set(all.map(row => row.team)).size), oneAtLeast = robots.flatMap((count, n) => (count ? n : []));
  return Math.max(matches.findLastIndex(({ score }, n) => score !== undefined || robots[n]! > 1), oneAtLeast.at(-3) ?? -1) + 1;
}

/**
 * Scouts take turns, so the plan of now says little about this morning. The report from the same seat that is nearest in time tells more.
 * When none has come since, somebody may have taken over. Then it is with the last one who reported or with the one of the plan, who comes
 * second here, and after a night only the plan counts. was: who has reported from this seat, match by match. ends: when each was over.
 */
function whoHasIt(was: (string | undefined)[], ends: number[], n: number, planned = ""): string[] {
  const far = (at: number) => Math.abs(ends[at]! - ends[n]!), known = [...was.keys()].filter(at => was[at]).sort((a, b) => far(a) - far(b));
  const nearest = known.length ? was[known[0]!]! : "";
  if (known.some(at => at > n)) return [nearest];
  const last = planned && far(known[0] ?? n) > NIGHT ? "" : nearest;
  return [last, isSame(last, planned) ? "" : planned].filter(Boolean);
}

/** Somebody can have a phone and a tablet. The one that was heard of last is in use. */
const phoneOf = (phones: Known["phones"], name: string) =>
  phones.filter(phone => isSame(phone.name, name)).sort((a, b) => (b.seenAt ?? "").localeCompare(a.seenAt ?? ""))[0];

/* ---------- phones ---------- */

const HOUR = 60 * 60_000; // ms
/** ms; whoever was heard of since then is there, because an app that is open looks at the server every five minutes. */
export const CURRENT = 15 * 60_000;
/** likely: so many missing reports are probably on it. */
export type Phone = NewResults["phones"][number] & { seenAt: string; likely: number };

/**
 * Phones that somebody has to take to a signal, the longest silent first. Before the others come those that hold something for sure, or
 * most likely do because reports of their scout are missing. off: these are silent too, but since another day. Many of them are only
 * switched off, because their scouts have gone home. Still nobody may read that they have sent everything: the server knows only what a
 * phone has said last. notIn: what the board misses, which Setup does not know.
 */
export function phonesToFind(
  phones: NewResults["phones"], event: Pick<EventInfo, "starts" | "matches"> | null, asOf: number, notIn: Cell[] = [],
): { found: Phone[]; off: Phone[] } {
  const dayBefore = Date.parse(event?.starts ?? "") - DAY, until = silentBefore(event?.matches ?? [], asOf);
  const likelyOn = (name: string) => notIn.filter(({ state, scout }) => state === "silent" && isSame(scout, name)).length;
  const all = phones.flatMap((phone): Phone[] => (phone.seenAt ? [{ ...phone, seenAt: phone.seenAt, likely: likelyOn(phone.name) }] : []))
    .sort((a, b) => a.seenAt.localeCompare(b.seenAt));
  const holding = all.filter(({ waiting, likely }) => waiting + likely > 0); // also from the event before, or nobody ever gets it
  const others = all.filter(phone => !holding.includes(phone) && !(Date.parse(phone.seenAt) < dayBefore));
  const silent = others.filter(({ seenAt }) => Date.parse(seenAt) < until);
  const isToday = ({ seenAt }: Phone) => new Date(seenAt).toDateString() === new Date(asOf).toDateString();
  return { found: [...holding, ...silent.filter(isToday)], off: silent.filter(phone => !isToday(phone)) };
}

/**
 * Whoever was last heard of before that, in ms, may well have saved something since. That takes an hour of silence. During a break between
 * matches nobody has anything new, so nobody is silent. Before the first match is over scouts are in the pits, and only the hour counts.
 */
function silentBefore(matches: Match[], asOf: number): number {
  const last = matches.findLast(({ time }) => time !== null && asOf / 1000 > time + LASTS)?.time;
  return Math.min(asOf - HOUR, last ? last * 1000 : Infinity);
}
