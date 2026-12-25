// Reports exactly as the scouts sent them, and beside them the values that results use, with every fix applied.
import { isEmpty } from "../../shared/answers.ts";
import type { Receipt } from "../../shared/api.ts";
import { checkAnswers } from "../../shared/form.ts";
import { SEATS } from "../../shared/schedule.ts";
import { canonical } from "../../shared/text.ts";
import type { Answer, Fix, FormDoc, Report, Seat } from "../../shared/types.ts";
import { refuse } from "../errors.ts";
import { sensibleTime } from "../read.ts";
import type { SentReport } from "../upload.ts";
import { shareLock, type Db, type Sql } from "./open.ts";

/**
 * Stores a report, or leaves everything as it is when it was here before. The receipt says what the server holds now.
 * Only the installation that made a report may replace it. For all others there is a sentence instead of a receipt.
 */
export async function keepReport(db: Db, installation: string, { report, hash, clockOff }: SentReport): Promise<Receipt | string> {
  const { id, form, version, revision, event, scout, outcome } = report;
  return db.tx(async tx => {
    await shareLock(tx, "versions"); // or its version could come back unnoticed while the report is being checked without it
    const [added] = await tx.query(`
      insert into app.reports (id, installation, form, version, revision, hash, sent, clock_off, event, scout, outcome)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (id) do nothing returning id`,
      [id, installation, form, version, revision, hash, JSON.stringify(report), clockOff, event, scout, outcome]);
    if (!added) {
      const [held] = await tx.query(`
        select installation, revision, hash, earlier @> jsonb_build_array(jsonb_build_object('hash', $2::text)) as was_replaced
        from app.reports where id = $1 for update`, [id, hash]);
      if (held!.installation !== installation) return "Another phone made this report.";
      const isRepeat = held!.hash === hash || held!.was_replaced;
      if (isRepeat || held!.revision > revision) return { id, revision: held!.revision, hash: held!.hash };
      await tx.query(`
        update app.reports set form = $2, version = $3, revision = $4, hash = $5, sent = $6, clock_off = $7, received_at = now(),
          earlier = earlier || jsonb_build_object('report', sent, 'hash', hash, 'receivedAt', received_at)
        where id = $1`, [id, form, version, revision, hash, JSON.stringify(report), clockOff]);
    }
    await workOut(tx, id);
    return { id, revision, hash };
  });
}

/**
 * Works out what results use: the report, its fixes over it, and without the answers that do not fit.
 * Must run in the transaction that changed the report or a fix, with the report locked.
 */
async function workOut(tx: Sql, id: string): Promise<void> {
  // A report can name a version this server lost. Until a phone hands it back, the live version of the same form is the best there is.
  const [row] = await tx.query<{ sent: Report; form: string; doc: FormDoc | null }>(`
    select r.sent, coalesce(own.design, r.form) as form, coalesce(own.doc, live.doc) as doc from app.reports r
    left join app.design_versions own on own.id = r.version
    left join app.designs d on d.id = r.form left join app.design_versions live on live.id = d.live
    where r.id = $1`, [id]);
  const { report, counted, asks } = withFixes(row!.sent, await fixesOf(tx, id));
  const problems = checkAnswers(row!.doc?.kind === "form" ? row!.doc : NO_FORM, report.answers);
  const fitting = Object.fromEntries(Object.entries(report.answers).filter(([question]) => !Object.hasOwn(problems, question)));
  const seat = SEATS.includes(report.seat as Seat) ? report.seat : null;
  if (report.seat !== seat) problems["report.seat"] = "There is no seat " + report.seat; // no question can have an id with a dot

  // The number comes last: from here on, every other upload of this event waits until this transaction ends.
  // That is what keeps the numbers in the order in which reports become visible.
  const [event] = await tx.query(`insert into app.events (key, counter) values ($1, 1)
    on conflict (key) do update set counter = app.events.counter + 1 returning counter`, [report.event]);
  await tx.query(`
    update app.reports set number = $2, event = $3, match = $4, team = $5, seat = $6, scout = $7, outcome = $8,
      counted = $9, answers = $10, problems = $11, asks = $12, untapped = $13, saved_at = $14, form = $15
    where id = $1`,
    [id, event!.counter, report.event, report.match, report.team, seat, report.scout, report.outcome,
      counted, JSON.stringify(fitting), JSON.stringify(problems), JSON.stringify(asks.map(f => f.id)), JSON.stringify(report.untapped),
      sensibleTime(report.savedAt), row!.form]);
}

const NO_FORM: FormDoc = { kind: "form", title: "", about: "robot", pages: [] };

/** Works out every report of a version again, for when the version has just come back. */
export async function workOutReports(tx: Sql, version: string): Promise<void> {
  const reports = await tx.query("select id from app.reports where version = $1 order by id for update", [version]);
  for (const { id } of reports) await workOut(tx, id);
}

/* ---------- corrections ---------- */

interface Counted {
  report: Report; // with every correction applied
  counted: boolean; // false when the scout took it back or an admin left it out
  asks: Fix[]; // the scout changed the same answer after it was corrected, so a person has to choose
}

const valueOf = (r: Report, field: Fix["field"]): Answer =>
  field === "counted" ? true : field === "team" || field === "match" || field === "seat" ? r[field] : r.answers[field.slice(8)] ?? null;

/** Fixes must be given in the order they arrived on the server. The scout's own report is never changed. */
function withFixes(report: Report, fixes: Fix[]): Counted {
  const latest = new Map(fixes.filter(f => f.report === report.id && !f.undone).map(f => [f.field, f]));
  const out: Counted = { report: { ...report, answers: { ...report.answers } }, counted: !report.takenBack, asks: [] };
  for (const [field, fix] of latest) {
    const now = canonical(valueOf(report, field));
    if (field !== "counted" && now !== canonical(fix.was) && now !== canonical(fix.value)) out.asks.push(fix);
    if (field === "counted") out.counted = fix.value !== false;
    else if (field === "team" || field === "match") out.report[field] = fix.value as string | null;
    else if (field === "seat") out.report.seat = fix.value as Report["seat"];
    else {
      const id = field.slice(8);
      out.report.answers[id] = isEmpty(fix.value) ? null : fix.value;
      out.report.untapped = out.report.untapped.filter(x => x !== id);
    }
  }
  return out;
}

/** In the order they arrived, because the latest counts. */
async function fixesOf(db: Sql, report: string): Promise<Fix[]> {
  return db.query<Fix>(`
    select id, report, field, value, was, reason, by, at, undone from app.fixes where report = $1 order by place`, [report]);
}

/**
 * Stores a correction beside the report. The same one again changes nothing, only undone can still be set or taken back.
 * null when the report is not here.
 */
export async function keepFix(db: Db, fix: Omit<Fix, "at">): Promise<Fix | null> {
  return db.tx(async tx => {
    await shareLock(tx, "versions");
    const [report] = await tx.query("select id from app.reports where id = $1 for update", [fix.report]);
    if (!report) return null;
    const [before] = (await fixesOf(tx, fix.report)).filter(f => f.id === fix.id), undone = fix.undone === true;
    if (before?.undone === undone) return before;
    const [kept] = await tx.query(`
      insert into app.fixes (id, report, field, value, was, reason, by, undone) values ($1, $2, $3, $4, $5, $6, $7, $8)
      on conflict (id) do update set undone = excluded.undone where fixes.report = excluded.report returning id`,
      [fix.id, fix.report, fix.field, JSON.stringify(fix.value), JSON.stringify(fix.was), fix.reason, fix.by, undone]);
    if (!kept) refuse(409, "This correction belongs to another report. Reload the page and try again.");
    await workOut(tx, fix.report);
    return (await fixesOf(tx, fix.report)).find(f => f.id === fix.id)!;
  });
}

/* ---------- what others read ---------- */

/** How many there are, and when the last one came. */
export async function countReports(db: Sql): Promise<{ count: number; last: string | null }> {
  const [row] = await db.query("select count(*) as count, max(received_at) as last from app.reports");
  return { count: row!.count, last: row!.last };
}

/** By form: what has a report at this event, from any phone. "qm14 red2" is a robot, "qm14" a whole match and "9971" a team in the pits. */
export async function placesReported(db: Sql, event: string): Promise<Record<string, string[]>> {
  const rows = await db.query(`
    select form, json_agg(distinct coalesce(match || coalesce(' ' || seat, ''), team)) as places from app.reports
    where event = $1 and counted and coalesce(match, team) is not null group by form order by form`, [event]);
  return Object.fromEntries(rows.map(({ form, places }) => [form, places]));
}

export interface ResultRow {
  number: number;
  counted: boolean; // false when it does not count any more; it still comes, so that who had it before knows
  form_version: number;
  problems: Record<string, string>; // answers that do not fit, by question id
  report: Report; // with the corrections applied
}

/** The reports of an event with the fixes applied. after is the last number the asker has seen: whatever changed since has a higher one. */
export async function resultsOf(db: Sql, event: string, form: string, after = 0): Promise<ResultRow[]> {
  const rows = await db.query(`
    select r.number, r.counted, r.sent, r.match, r.team, r.seat, r.answers, r.untapped, r.problems, coalesce(v.number, 0) as form_version
    from app.reports r left join app.design_versions v on v.id = r.version
    where r.event = $1 and r.form = $2 and r.number > $3 order by r.number`, [event, form, after]);
  return rows.map(({ number, counted, sent, match, team, seat, answers, untapped, problems, form_version }) =>
    ({ number, counted, form_version, problems, report: { ...sent, match, team, seat, answers, untapped } }));
}
