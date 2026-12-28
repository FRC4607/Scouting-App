// Reads what comes from outside. Nothing here trusts a type, because anybody can send anything. What does not fit is refused
// with a sentence that says what to do. Only reports and published versions are never refused, see upload.ts.
import type { Context } from "hono";
import { AT_ONCE } from "../shared/api.ts";
import type { Begun, Held, Hello, Publish, SendEdits, SendFix, TypeEvent } from "../shared/api.ts";
import type { Sent } from "../shared/draft.ts";
import { SEATS } from "../shared/schedule.ts";
import { clean, isObject } from "../shared/text.ts";
import type { Seat } from "../shared/types.ts";
import { refuse } from "./errors.ts";
import { fingerprint } from "./signin.ts";

type Body = Record<string, unknown>;

export const isText = (x: unknown, most = 200): x is string => typeof x === "string" && x.length <= most;
export const objectsIn = (x: unknown): Body[] => (Array.isArray(x) ? x.filter(isObject) : []);

/** "2027-02-20", and a day that exists: JavaScript by itself makes 3 March of 31 February. */
export function isDay(x: unknown): x is string {
  if (!isText(x) || !/^\d{4}-\d\d-\d\d$/.test(x)) return false;
  return new Date(x + "T00:00Z").getUTCDate() === Number(x.slice(8));
}

/** Clocks can be wrong, and a phone can send any text as a time. What is far away from our days would not even fit into the database. */
export function sensibleTime(text: string): string | null {
  const at = new Date(text), year = at.getUTCFullYear();
  return year > 2000 && year < 2100 ? at.toISOString() : null;
}

/** "qm14", "sf3m1" or "f1m2", as The Blue Alliance calls them. */
export const isMatchKey = (x: unknown): x is string => isText(x, 20) && /^(p|qm|ef|qf|sf|f)\d+(m\d+)?$/.test(x);

/** JSON nested this deep is no work of ours, and it would exhaust the functions that walk through it. */
export const tooDeep = (x: unknown, levels = 20): boolean =>
  typeof x === "object" && x !== null && (levels === 0 || Object.values(x).some(inner => tooDeep(inner, levels - 1)));

/** The browser has exactly this from the last time. On the way through compress() or a proxy, an etag can get a W/ in front. */
export const hasAlready = (c: Context, etag: string): boolean => c.req.header("if-none-match")?.replace(/^W\//, "") === etag;

/** What a person typed, on one line and without signs that nobody sees. With those a name could look empty, or turn round the words behind it. */
export const plain = (x: unknown): string =>
  (typeof x === "string" ? clean(x).replace(/\s+/g, " ").replace(/[\p{C}\p{Default_Ignorable_Code_Point}]/gu, "").trim() : "");

/** The answer, or only that it is still the same. The browser keeps it and asks every time, so a screen that stays open needs little. */
export function sparing(c: Context, answer: object, tag = fingerprint(JSON.stringify(answer)).slice(0, 20)): Response {
  const headers = { "etag": '"' + tag + '"', "cache-control": "private, no-cache" };
  return hasAlready(c, headers.etag) ? c.body(null, 304, headers) : c.json(answer, 200, headers);
}

/** A short text that a person typed. When there is none, the sentence says what to do. */
export function typed(x: unknown, most: number, otherwise: string): string {
  const text = plain(x);
  if (!text || text.length > most) refuse(400, otherwise);
  return text;
}

/* ---------- what phones send ---------- */

/** Who joins, and with which phone. Its installation was made once on it. */
export function readPerson({ name, installation }: Body): { name: string; installation: string } {
  const person = typed(name, 40, "Type your first name.");
  if (isText(installation, 64) && /^[\w-]{8,}$/.test(installation)) return { name: person, installation };
  return refuse(400, "This browser did not say which phone it is. Reload the page and try again.");
}

const MOST = 5000; // in one list; all phones together do not hold so many at an event

/**
 * Takes only what makes sense. A phone with an odd list still has to get an answer. name is the one the server knows so far.
 * But no list is ever cut: what the answer does not name is stored here, as the phone understands it, and one day it deletes its own copy.
 */
export function readHello(body: Body, name: string): Hello {
  if ([body.reports, body.photos, body.versions, body.begun].some(all => Array.isArray(all) && all.length > MOST))
    refuse(413, "This phone lists more than the server can compare.");
  const text = (x: unknown) => (isText(x, 80) ? x : "");
  const begun = (r: Body): Begun => ({
    id: text(r.id),
    form: text(r.form),
    event: text(r.event),
    match: isMatchKey(r.match) ? r.match : null,
    team: isText(r.team, 10) ? r.team : null,
    seat: SEATS.find(seat => seat === r.seat) ?? null,
  });
  const report = (r: Body): Held => ({
    ...begun(r),
    revision: Number.isInteger(r.revision) ? (r.revision as number) : 0,
    hash: text(r.hash),
    version: text(r.version),
  });
  return {
    app: text(body.app),
    name: (isText(body.name, 40) && plain(body.name)) || name,
    versions: Array.isArray(body.versions) ? body.versions.filter(id => isText(id, 80)) : [],
    reports: objectsIn(body.reports).map(report),
    photos: objectsIn(body.photos).map(p => ({ id: text(p.id), report: text(p.report), sha256: text(p.sha256) })),
    begun: objectsIn(body.begun).map(begun),
  };
}

/* ---------- what admins send ---------- */

/** The document itself is checked where it is published, see doc.ts. */
export function readPublish({ doc, base, design, same, note, edits }: Body): Publish {
  const confirmed = objectsIn(same).filter((s): s is { key: string; now: string } => isText(s.key) && isText(s.now, 1000));
  return {
    doc: doc as Publish["doc"], base: isText(base) ? base : null, note: isText(note, 500) ? note : "", same: confirmed,
    design: isText(design) ? design : undefined, edits: Array.isArray(edits) ? edits.filter(id => isText(id)) : [],
  };
}

/** All there is in a change, by what it does. */
const EDITS = new Map<unknown, string[]>([
  ["set", ["part", "key", "to"]], ["add", ["value", "home", "after"]], ["move", ["part", "home", "after"]], ["remove", ["part"]],
]);

/** Each needs an id of its own. What a change says is checked together with the whole draft, see db/drafts.ts. */
export function readEdits({ edits, design, known }: Body): SendEdits {
  const isEdit = ({ id, do: what, ...rest }: Body) =>
    isText(id, 80) && /^[\w-]{8,}$/.test(id) && Object.keys(rest).every(key => EDITS.get(what)?.includes(key));
  const all = objectsIn(edits), isWhole = Array.isArray(edits) && all.length === edits.length && all.length <= AT_ONCE;
  if (!isWhole || !all.every(isEdit)) return refuse(400, "The server could not read this change.");
  return { edits: all as unknown as Sent[], design: isText(design) ? design : undefined, known: isText(known) ? known : undefined };
}

/** Only real seats, and only those that have a name. */
export function readSeats(given: unknown): Partial<Record<Seat, string>> {
  const out: Partial<Record<Seat, string>> = {};
  for (const seat of SEATS) {
    const name = plain(isObject(given) && given[seat]);
    if (name && name.length <= 40) out[seat] = name;
  }
  return out;
}

const MOST_TEAMS = 200, MOST_MATCHES = 500; // every phone keeps all of them, and no event has half as many

export function readEvent(body: Body): TypeEvent {
  const key = typed(body.key, 30, "Give the event a key, for example 2027scrimmage.").toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(key)) refuse(400, "The key of an event can only have letters, digits, - and _.");
  const teams = objectsIn(body.teams), matches = objectsIn(body.matches);
  if (teams.length > MOST_TEAMS || matches.length > MOST_MATCHES)
    refuse(400, `An event can have ${MOST_TEAMS} teams and ${MOST_MATCHES} matches at most.`);
  return {
    key,
    name: typed(body.name, 100, "Give the event a name."),
    starts: dayFrom(body.starts),
    ends: dayFrom(body.ends),
    ...(typeof body.practice === "boolean" && { practice: body.practice }),
    teams: teams.map(team => ({ number: teamFrom(team.number), name: nameFrom(team.name) })),
    matches: matches.map(matchFrom),
  };
}

const dayFrom = (x: unknown) => (isDay(x) ? x : refuse(400, "The event needs a first and a last day, for example 2027-03-14."));
const nameFrom = (x: unknown) => plain(x).slice(0, 100); // half a long name is better than none
const teamFrom = (x: unknown) => typed(x, 10, "Every team needs a number, for example 9980 or 9980B.").toUpperCase();

function matchFrom({ key, time, red, blue }: Body): TypeEvent["matches"][number] {
  if (!isMatchKey(key))
    refuse(400, "A match is called qm14, sf3m1 or f1m2" + (isText(key) ? ", not " + key.slice(0, 20) : "") + ".");
  return { key, time: Number.isFinite(time) ? (time as number) : null, red: allianceFrom(red), blue: allianceFrom(blue) };
}

function allianceFrom(x: unknown): string[] {
  if (!Array.isArray(x) || x.length > 4) refuse(400, "Every match needs the teams of both alliances.");
  return x.map(teamFrom);
}

const FIELD = /^(event|match|team|seat|outcome|counted|answers\.[a-z][\w-]{2,60})$/i;

export function readFix(id: string, { report, field, value = null, was = null, reason, undone }: Body): SendFix {
  if (!/^[\w-]{8,80}$/.test(id) || !isText(report, 80) || !isText(field) || !FIELD.test(field))
    refuse(400, "The server could not read this correction. Reload the page and try again.");
  const normalized = field === "team" && typeof value === "string" ? plain(value).toUpperCase() : value;
  if (!isValueFor(field, normalized)) refuse(400, "The new value does not fit. Reload the page and try again.");
  const fix = { id, report, field, value: normalized, was, reason: isText(reason, 500) ? reason : "", undone: undone === true };
  return fix as SendFix;
}

/** An answer can be anything here. It is checked against the form together with all others. */
function isValueFor(field: string, value: unknown): boolean {
  if (field.startsWith("answers.")) return true;
  if (field === "counted") return typeof value === "boolean";
  if (field === "outcome") return value === "played" || value === "no_show";
  if (field === "seat") return value === null || SEATS.includes(value as Seat);
  if (field === "match") return value === null || isMatchKey(value);
  if (field === "team") return value === null || (isText(value, 10) && value !== "");
  return isText(value, 40) && value !== "";
}
