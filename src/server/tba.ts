// Loads teams and matches from The Blue Alliance, which knows the schedule of every official event.
import { isOn } from "../shared/schedule.ts";
import { clean, isObject } from "../shared/text.ts";
import type { Match, Team } from "../shared/types.ts";
import { activeEvent, loadedBefore, saveLoaded, type Loaded, type LoadedBefore } from "./db/events.ts";
import type { Db } from "./db/open.ts";
import { refuse } from "./errors.ts";
import { isDay, isMatchKey, isText, objectsIn, plain } from "./read.ts";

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
