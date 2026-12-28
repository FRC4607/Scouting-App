// Reads reports and versions as phones sent them. What cannot be read is not refused:
// it is set aside for a person, because it may be the only copy of an hour of work.
import type { HandBack, SendReport } from "../shared/api.ts";
import { readDoc } from "../shared/doc.ts";
import { clean, hashOf, isObject, UUID } from "../shared/text.ts";
import type { Report, Version } from "../shared/types.ts";
import { isText, tooDeep } from "./read.ts";
import { fingerprint } from "./signin.ts";

/** What came, as far as it can be read. The phone gets its own revision and hash back in any case, so that it stops sending. */
interface Upload<T> {
  good: T | null;
  why: string; // when good is null: why it cannot be taken
  revision: number;
  hash: string;
}
export interface SentReport {
  report: Report;
  hash: string; // of the report as it was sent, before clean() took anything out
  clockOff: number | null; // seconds the clock of the phone is ahead
}

const isName = (x: unknown) => isText(x) && x !== "";
/** 1, 2, 3 and so on, and small enough for a column in the database. */
const isCount = (x: unknown) => Number.isInteger(x) && (x as number) > 0 && (x as number) < 1e9;

/** The fingerprint the phone gave, or one of our own when there is none. */
function hashFrom(given: unknown, raw: Uint8Array): string {
  return isText(given) && /^[0-9a-f]{64}$/.test(given) ? given : fingerprint(new TextDecoder().decode(raw));
}

function parse(raw: Uint8Array): Record<string, unknown> {
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(raw));
    return isObject(body) && !tooDeep(body) ? body : {};
  } catch {
    return {};
  }
}

/** The first part of a report that has the wrong type. Team, match and seat are text: a robot can be called 9980B. */
function damagedPart(r: Record<string, unknown>, id: string): string | null {
  const place = (x: unknown) => x === null || isText(x);
  const good: Record<string, boolean> = {
    id: r.id === id && UUID.test(id),
    form: isName(r.form),
    version: isName(r.version),
    revision: isCount(r.revision),
    event: isName(r.event),
    match: place(r.match),
    team: place(r.team),
    seat: place(r.seat),
    scout: typeof r.scout === "string",
    outcome: r.outcome === "played" || r.outcome === "no_show",
    takenBack: r.takenBack === undefined || r.takenBack === true,
    answers: isObject(r.answers),
    untapped: Array.isArray(r.untapped) && r.untapped.length <= 500 && r.untapped.every(x => typeof x === "string"),
    startedAt: typeof r.startedAt === "string",
    savedAt: typeof r.savedAt === "string",
  };
  return Object.keys(good).find(part => !good[part]) ?? null;
}

export async function readReport(id: string, raw: Uint8Array): Promise<Upload<SentReport>> {
  const body = parse(raw) as Partial<SendReport>, hash = hashFrom(body.hash, raw);
  const report = isObject(body.report) ? body.report : null;
  const revision = Number.isInteger(report?.revision) ? (report!.revision as number) : 0;
  const bad = (why: string) => ({ good: null, why, revision, hash });
  if (!report) return bad("This is not a report.");
  const part = damagedPart(report, id);
  if (part) return bad("The " + part + " of this report is damaged.");
  if ((await hashOf(report)) !== hash) return bad("This report changed on the way to the server.");
  const clock = isText(body.clock) ? Math.round((Date.parse(body.clock) - Date.now()) / 1000) : NaN;
  const good = { report: clean(report) as unknown as Report, hash, clockOff: Math.abs(clock) < 2e9 ? clock : null };
  return { good, why: "", revision, hash };
}

export async function readVersion(id: string, raw: Uint8Array): Promise<Upload<Version>> {
  const body = parse(raw) as Partial<HandBack>, v: Record<string, unknown> = isObject(body.version) ? body.version : {};
  const hash = hashFrom(v.hash, raw), bad = (why: string) => ({ good: null, why, revision: 0, hash });
  const isVersion = v.id === id && isName(v.design) && isCount(v.number) && isText(v.note, 500) && isText(v.by) && isText(v.at)
    && isText(v.seal ?? "");
  if (!isVersion) return bad("This is not a published version.");
  const doc = readDoc(v.doc);
  if (typeof doc === "string") return bad(doc + ".");
  if ((await hashOf(v.doc)) !== hash) return bad("The content of this version does not fit its fingerprint.");
  return { good: v as unknown as Version, why: "", revision: 0, hash }; // all of it as it was sent, because the seal is over all of it
}
