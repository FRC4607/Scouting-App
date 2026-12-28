// Events. What The Blue Alliance says and what a person typed are kept apart, and what was typed wins.
import type { Status, TypeEvent } from "../../shared/api.ts";
import { byNumber, byPlay } from "../../shared/schedule.ts";
import { canonical } from "../../shared/text.ts";
import type { EventAnalysis, EventInfo, Match, Team } from "../../shared/types.ts";
import { refuse } from "../errors.ts";
import type { Db, Sql } from "./open.ts";
import { noteChange, saveSetting, setting } from "./settings.ts";

export interface Loaded {
  name: string;
  starts: string;
  ends: string;
  teams: Team[];
  matches: Match[];
}
/** Only what a person wrote. Everything that is missing here follows The Blue Alliance. */
interface Typed {
  name?: string;
  starts?: string;
  ends?: string;
  teams: Team[];
  matches: (Pick<Match, "key" | "time"> & Partial<Match>)[];
}
interface EventRow {
  key: string;
  practice: boolean;
  loaded: Loaded | null;
  typed: Typed | null;
  updated_at: string | null;
}

function infoOf({ key, practice, loaded, typed, updated_at }: EventRow): EventInfo {
  const teams = new Map(loaded?.teams.map(t => [t.number, t])), matches = new Map(loaded?.matches.map(m => [m.key, m]));
  for (const team of typed?.teams ?? []) teams.set(team.number, team);
  for (const match of typed?.matches ?? []) {
    const known = matches.get(match.key);
    // Times are the exception: The Blue Alliance predicts them anew all day, so a typed one only fills a gap.
    matches.set(match.key, { red: [], blue: [], ...known, ...match, time: known?.time ?? match.time });
  }
  const plan = { name: key, starts: "", ends: "", ...loaded, ...typed };
  return {
    key, name: plan.name, starts: plan.starts, ends: plan.ends, practice,
    teams: [...teams.values()].sort(byNumber), matches: [...matches.values()].sort((a, b) => byPlay(a.key, b.key)), updatedAt: updated_at,
  };
}

/** A report can name any event, and gets a row for its numbers. Only what somebody has loaded or typed is an event. */
const IS_EVENT = "coalesce(loaded, typed) is not null";

export async function eventInfo(db: Sql, key: string | null): Promise<EventInfo | null> {
  const [row] = await db.query<EventRow>("select key, practice, loaded, typed, updated_at from app.events where key = $1 and " + IS_EVENT, [key]);
  return row ? infoOf(row) : null;
}

export const activeEvent = async (db: Sql): Promise<EventInfo | null> => eventInfo(db, await setting(db, "event"));

/** The latest first. Their teams and matches stay in the database: nobody can take an event away, and every look at Setup asks for all of them. */
export async function eventList(db: Sql): Promise<Status["events"]> {
  const part = (name: string) => `coalesce(typed->>'${name}', loaded->>'${name}')`;
  return db.query<Status["events"][number]>(`
    select key, coalesce(${part("name")}, key) as name, coalesce(${part("starts")}, '') as starts, coalesce(${part("ends")}, '') as ends, practice
    from app.events where ${IS_EVENT} order by starts desc, key`, []);
}

/** A form on a screen sends everything it shows. Only what differs from the loaded event was typed; the rest must follow the next load. */
function onlyTyped(given: TypeEvent, loaded: Loaded | null): Typed {
  const names = new Map(loaded?.teams.map(t => [t.number, t.name])), known = new Map(loaded?.matches.map(m => [m.key, m]));
  const typed: Typed = { teams: given.teams.filter(t => names.get(t.number) !== t.name), matches: [] };
  for (const part of ["name", "starts", "ends"] as const) if (given[part] !== loaded?.[part]) typed[part] = given[part];
  for (const { key, time, red, blue } of given.matches) {
    const old = known.get(key), match: Typed["matches"][number] = { key, time };
    if (canonical(red) !== canonical(old?.red)) match.red = red;
    if (canonical(blue) !== canonical(old?.blue)) match.blue = blue;
    if (!old || match.red || match.blue || (old.time === null && time !== null)) typed.matches.push(match);
  }
  return typed;
}

/** When forms, screens, the look, the active event, its teams or who plays in its matches have changed last. */
export async function lastNews(db: Sql): Promise<string | null> {
  const [row] = await db.query(`
    select greatest((select max(at) from app.design_versions where at <= now()), $1::timestamptz) as at`, [await setting(db, "changedAt")]);
  return row!.at;
}
/** The Blue Alliance has other times and scores all day. A phone without signal does well without them, so they are no news. */
const planOf = (loaded: Loaded | null): string =>
  canonical(loaded && { ...loaded, matches: loaded.matches.map(({ key, red, blue }) => ({ key, red, blue })) });

/** From now on all phones scout this one. */
export async function chooseEvent(db: Sql, key: string): Promise<void> {
  await saveSetting(db, "event", key);
  await noteChange(db);
}
export async function saveTyped(db: Db, given: TypeEvent): Promise<void> {
  await db.tx(async tx => {
    await tx.query("insert into app.events (key) values ($1) on conflict (key) do nothing", [given.key]);
    const [row] = await tx.query(`
      select loaded, practice and exists (select from app.reports where event = key) as was_tried
      from app.events where key = $1 for update`, [given.key]);
    if (row!.was_tried && given.practice === false)
      refuse(409, "There are reports in this event that were only practice, and they would count. Save it as a new event instead.");
    await tx.query("update app.events set typed = $2, practice = coalesce($3, practice), updated_at = now() where key = $1",
      [given.key, JSON.stringify(onlyTyped(given, row!.loaded)), given.practice ?? null]);
    if (given.key === (await setting(tx, "event"))) await noteChange(tx);
  });
}

export interface LoadedBefore {
  loaded: Loaded | null;
  etags: Record<string, string>; // The Blue Alliance only sends again what is new
}

export async function loadedBefore(db: Sql, key: string): Promise<LoadedBefore> {
  const [row] = await db.query<LoadedBefore>("select loaded, etags from app.events where key = $1", [key]);
  return row ?? { loaded: null, etags: {} };
}

export async function saveLoaded(db: Sql, key: string, { loaded, etags }: LoadedBefore): Promise<void> {
  if (planOf(loaded) !== planOf((await loadedBefore(db, key)).loaded)) await noteChange(db);
  await db.query(`insert into app.events (key, loaded, etags, updated_at) values ($1, $2, $3, now())
    on conflict (key) do update set loaded = excluded.loaded, etags = excluded.etags, updated_at = now()`,
    [key, JSON.stringify(loaded), JSON.stringify(etags)]);
}

export async function eventAnalysis(db: Sql, key: string): Promise<EventAnalysis | null> {
  const [row] = await db.query<{ analysis: EventAnalysis | null }>("select analysis from app.events where key = $1", [key]);
  return row?.analysis ?? null;
}

/** Keeps external analysis separate from the event schedule so five-minute COPR/EPA refreshes do not churn bundle tags. */
export async function saveAnalysis(db: Sql, key: string, analysis: EventAnalysis, etags: Record<string, string> = {}): Promise<void> {
  await db.query(`insert into app.events (key, analysis, etags) values ($1, $2, $3)
    on conflict (key) do update set analysis = excluded.analysis, etags = app.events.etags || excluded.etags`,
    [key, JSON.stringify(analysis), JSON.stringify(etags)]);
}
