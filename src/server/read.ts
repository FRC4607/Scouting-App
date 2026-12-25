// Reads what comes from outside. Nothing here trusts a type, because anybody can send anything. What does not fit is refused
// with a sentence that says what to do. Only reports and published versions are never refused, see upload.ts.
import type { Context } from "hono";
import type { Begun, Held, Hello, Publish, SendFix, TypeEvent } from "../shared/api.ts";
import type { Sent } from "../shared/draft.ts";
import { SEATS } from "../shared/schedule.ts";
import { clean, isObject } from "../shared/text.ts";
import type { Seat } from "../shared/types.ts";
import { refuse } from "./errors.ts";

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

/** A short text that a person typed. When there is none, the sentence says what to do. */
export function typed(x: unknown, most: number, otherwise: string): string {
  const text = typeof x === "string" ? clean(x).replace(/\s+/g, " ").trim() : "";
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

/** Takes only what makes sense. A phone with an odd list still has to get an answer. name is the one the server knows so far. */
export function readHello(body: Body, name: string): Pick<Hello, "app" | "name" | "versions" | "reports" | "photos" | "begun"> {
  const text = (x: unknown) => (isText(x) ? x : ""), place = (x: unknown) => (isText(x) ? x : null);
  const begun = (r: Body): Begun => ({
    id: text(r.id),
    form: text(r.form),
    event: text(r.event),
    match: place(r.match),
    team: place(r.team),
    seat: place(r.seat) as Held["seat"],
  });
  const report = (r: Body): Held => ({
    ...begun(r),
    revision: Number.isInteger(r.revision) ? (r.revision as number) : 0,
    hash: text(r.hash),
    version: text(r.version),
  });
  return {
    app: text(body.app),
    name: (isText(body.name, 40) && body.name.trim()) || name,
    versions: Array.isArray(body.versions) ? body.versions.filter(id => isText(id)) : [],
    reports: objectsIn(body.reports).map(report),
    photos: objectsIn(body.photos).map(p => ({ id: text(p.id), report: text(p.report), sha256: text(p.sha256) })),
    begun: objectsIn(body.begun).map(begun),
  };
}

/* ---------- what admins send ---------- */

/** The document itself is checked where it is published, see doc.ts. */
export function readPublish({ doc, base, same, note, edits }: Body): Publish {
  const confirmed = objectsIn(same).filter((s): s is { key: string; now: string } => isText(s.key) && isText(s.now, 1000));
  return {
    doc: doc as Publish["doc"], base: isText(base) ? base : null, note: isText(note, 500) ? note : "", same: confirmed,
    edits: Array.isArray(edits) ? edits.filter(id => isText(id)) : [],
  };
}

/** Each needs an id of its own. What a change says is checked together with the whole draft, see db/drafts.ts. */
export function readEdits(edits: unknown): Sent[] {
  const all = objectsIn(edits), isGood = Array.isArray(edits) && all.length === edits.length && all.every(({ id }) => isText(id, 80) && /^[\w-]{8,}$/.test(id));
  return isGood ? (all as unknown as Sent[]) : refuse(400, "The server could not read this change.");
}

/** Only real seats, and only those that have a name. */
export function readSeats(given: unknown): Partial<Record<Seat, string>> {
  const out: Partial<Record<Seat, string>> = {};
  for (const seat of SEATS) {
    const name = isObject(given) ? given[seat] : null;
    if (isText(name, 40) && name.trim()) out[seat] = name.trim();
  }
  return out;
}

export function readEvent(body: Body): TypeEvent {
  const key = typed(body.key, 30, "Give the event a key, for example 2027scrimmage.").toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(key)) refuse(400, "The key of an event can only have letters, digits, - and _.");
  return {
    key,
    name: typed(body.name, 100, "Give the event a name."),
    starts: dayFrom(body.starts),
    ends: dayFrom(body.ends),
    ...(typeof body.practice === "boolean" && { practice: body.practice }),
    teams: objectsIn(body.teams).map(team => ({ number: teamFrom(team.number), name: nameFrom(team.name) })),
    matches: objectsIn(body.matches).map(matchFrom),
  };
}

const dayFrom = (x: unknown) => (isDay(x) ? x : refuse(400, "The event needs a first and a last day, for example 2027-03-14."));
const nameFrom = (x: unknown) => (typeof x === "string" ? x.trim().slice(0, 100) : ""); // half a long name is better than none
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
  if (!isValueFor(field, value)) refuse(400, "The new value does not fit. Reload the page and try again.");
  const fix = { id, report, field, value, was, reason: isText(reason, 500) ? reason : "", undone: undone === true };
  return fix as SendFix;
}

/** An answer can be anything here. It is checked against the form together with all others. */
function isValueFor(field: string, value: unknown): boolean {
  if (field.startsWith("answers.")) return true;
  if (field === "counted") return typeof value === "boolean";
  if (field === "outcome") return value === "played" || value === "no_show";
  if (field === "seat") return value === null || SEATS.includes(value as Seat);
  return (value === null && field !== "event") || (isText(value, 40) && value !== "");
}
