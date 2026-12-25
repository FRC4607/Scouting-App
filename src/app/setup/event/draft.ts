// Teams and matches while somebody types them, and what of it goes to the server in the end.
import type { TypeEvent } from "../../../shared/api.ts";
import { canonical } from "../../../shared/text.ts";
import type { EventInfo } from "../../../shared/types.ts";
import { matchesText, readMatches, readTeams, teamsText } from "./lists.ts";

interface Fields {
  name: string;
  starts: string;
  ends: string;
  practice: boolean;
  teams: string; // one in each line
  matches: string;
}
export interface Draft extends Fields {
  isNew: boolean;
  key: string; // of a new event: empty while the one made from the name is good enough
  blueFirst: boolean; // each line of the schedule begins with the blue robots
  before: Fields; // as everything was when somebody began to type
}

export function draftOf(event: EventInfo): Draft {
  const { key, name, starts, ends, practice } = event;
  const before = { name, starts, ends, practice, teams: teamsText(event.teams), matches: matchesText(event) };
  return { isNew: false, key, blueFirst: false, ...before, before };
}
export function newDraft(today: string): Draft {
  const before = { name: "", starts: today, ends: today, practice: false, teams: "", matches: "" };
  return { isNew: true, key: "", blueFirst: false, ...before, before };
}

/** "2027scrimmage" for the event "Scrimmage", or "2027scrimmage2" when that is taken. */
export function keyFor({ name, starts }: Draft, taken: string[]): string {
  const year = starts.slice(0, 4), plain = name.toLowerCase().replace(/[^a-z0-9]/g, "").replace(year, "").slice(0, 20);
  if (!plain) return "";
  let key = year + plain;
  for (let n = 2; taken.includes(key); n++) key = year + plain + n;
  return key;
}

export const isChanged = ({ before, ...now }: Draft): boolean =>
  (Object.keys(before) as (keyof Fields)[]).some(field => now[field] !== before[field]);
export const hasDays = ({ starts, ends }: Fields): boolean => starts !== "" && starts <= ends;

/** Without days there is no schedule, because a time needs a day. */
export function readFields(fields: Fields, blueFirst: boolean) {
  const teams = readTeams(fields.teams);
  return { teams, matches: hasDays(fields) ? readMatches(fields.matches, { ...fields, teams: teams.found }, blueFirst) : null };
}

/* ---------- what goes to the server ---------- */

/**
 * The server takes everything a screen sends as typed by hand, and that wins over The Blue Alliance from then on.
 * So whatever nobody changed here goes back as it is now, and not as it was when somebody began to type.
 */
function merge<T>(typed: T[], before: T[], now: T[], idOf: (one: T) => string): T[] {
  const old = new Map(before.map(one => [idOf(one), canonical(one)])), current = new Map(now.map(one => [idOf(one), one]));
  const mine = typed.map(one => (old.get(idOf(one)) === canonical(one) ? current.get(idOf(one)) ?? one : one)), ids = new Set(mine.map(idOf));
  return [...mine, ...now.filter(one => !old.has(idOf(one)) && !ids.has(idOf(one)))]; // these came in meanwhile
}

interface Wish {
  event: TypeEvent;
  gone: { teams: number; matches: number }; // how many are there now and would not be any more
}

/** now is the event as the server has it. It is null when the event is new. */
export function wishOf(draft: Draft, key: string, now: EventInfo | null): Wish {
  const mine = readFields(draft, draft.blueFirst), old = readFields(draft.before, false);
  const teams = now?.teams ?? [], matches = (now?.matches ?? []).map(({ key, time, red, blue }) => ({ key, time, red, blue })); // no scores
  const isUntouched = (field: keyof Fields) => now !== null && draft[field] === draft.before[field];
  const event: TypeEvent = {
    key,
    name: isUntouched("name") ? now!.name : draft.name,
    starts: isUntouched("starts") ? now!.starts : draft.starts,
    ends: isUntouched("ends") ? now!.ends : draft.ends,
    practice: isUntouched("practice") ? now!.practice : draft.practice,
    teams: merge(mine.teams.found, old.teams.found, teams, team => team.number),
    matches: merge(mine.matches?.found ?? [], old.matches?.found ?? [], matches, match => match.key),
  };
  const lost = <T>(from: T[], to: T[], idOf: (one: T) => string) => from.filter(one => !to.some(other => idOf(other) === idOf(one))).length;
  return { event, gone: { teams: lost(teams, event.teams, team => team.number), matches: lost(matches, event.matches, match => match.key) } };
}
