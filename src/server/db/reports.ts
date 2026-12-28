// Reports exactly as the scouts sent them, and beside them the values that results use, with every fix applied.
import type { Receipt, ReportFile, ReportLine, Status } from "../../shared/api.ts";
import { withFixes } from "../../shared/fixes.ts";
import { checkAnswers } from "../../shared/form.ts";
import { SEATS, straysFrom } from "../../shared/schedule.ts";
import type { EventInfo, Fix, FormDoc, Report, Seat, Version } from "../../shared/types.ts";
import { refuse } from "../errors.ts";
import { sensibleTime } from "../read.ts";
import type { SentReport } from "../upload.ts";
import { VERSION } from "./designs.ts";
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
          earlier = (select coalesce(jsonb_agg(item order by n), '[]') from (
            select item, n from jsonb_array_elements(earlier || jsonb_build_object('report', sent, 'hash', hash, 'receivedAt', received_at))
              with ordinality as list(item, n) order by n desc limit 50
          ) kept)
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

/** For admins: every report of an event, also those that do not count, the newest first. */
export async function reportList(db: Sql, event: string): Promise<ReportLine[]> {
  return db.query<ReportLine>(`
    select id, form, match, team, seat, scout, outcome, counted, sent->'takenBack' is not null as "takenBack",
      ${TIME} as "savedAt", sent->>'event' as "savedIn",
      (select count(*) from jsonb_object_keys(problems)) as unfit, jsonb_array_length(asks) as asks,
      (select count(distinct field) from app.fixes f where f.report = r.id and not f.undone) as fixes
    from app.reports r where event = $1 order by "savedAt" desc, id`, [event]);
}
/** By the clock of the server, because phones can be hours off. And no report was saved after it had come, whatever its phone says. */
export const TIME = "least(saved_at - make_interval(secs => coalesce(clock_off, 0)), received_at)";

/** How many reports of an event a person should look at: answers that do not fit, and corrections the scout has contradicted. */
export async function countOdd(db: Sql, event: string): Promise<number> {
  const [row] = await db.query("select count(*) as n from app.reports where event = $1 and counted and (asks <> '[]' or problems <> '{}')", [event]);
  return row!.n;
}

/**
 * The other event in which most reports lie that were saved since this one has begun: some phone had not heard of it. The pits are open from
 * the first day on. And as long as there is no match here, whoever has filled in one in the practice event has only tried it.
 */
export async function countStrays(db: Sql, event: EventInfo): Promise<Status["strays"]> {
  if (event.practice) return null;
  const [pits, matches] = [false, true].map(isAboutMatch => new Date(straysFrom(event, isAboutMatch)).toISOString());
  const [most] = await db.query<{ event: string; count: number }>(`
    select event, count(*) as count from app.reports where event <> $1 and counted and case when match is null then ${TIME} >= $2
      else ${TIME} >= $3 and ($4 or exists (select from app.reports where event = $1 and match is not null)) end
    group by event order by 2 desc limit 1`, [event.key, pits, matches, event.matches.length > 0]);
  return most ?? null;
}

/** Everything that is known about one report. null when it is not here. */
export async function reportFile(db: Sql, id: string): Promise<ReportFile | null> {
  const [row] = await db.query<Omit<ReportFile, "now" | "version" | "fixes"> & { form: string }>(`
    select sent, form, counted, problems, asks, ${TIME} as "savedAt",
      (select coalesce(jsonb_agg(e->'report' order by (e->'report'->>'revision')::int), '[]') from jsonb_array_elements(earlier) e) as earlier
    from app.reports where id = $1`, [id]);
  if (!row) return null;
  const { sent, form, counted, problems, asks, earlier, savedAt } = row, fixes = await fixesOf(db, id);
  // Its own version can have been lost with a restored backup. Until a phone brings it back, the live one is the best there is.
  const [version = null] = await db.query<Version<FormDoc>>("select " + VERSION + ` from app.design_versions
    where id = $1 or id = (select live from app.designs where id = $2) order by id = $1 desc limit 1`, [sent.version, form]);
  return { sent, now: withFixes(sent, fixes).report, savedAt, version, counted, problems, asks, fixes, earlier };
}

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
  form_version: number;
  problems: Record<string, string>; // answers that do not fit, by question id
  report: Report; // with the corrections applied, and with the time of the server
}

/** The reports of an event that count, with the fixes applied, for a table. Result screens on phones have their own way, see results.ts. */
export async function resultsOf(db: Sql, event: string, form: string): Promise<ResultRow[]> {
  const rows = await db.query(`
    select r.sent, r.event, r.match, r.team, r.seat, r.outcome, r.answers, r.untapped, ${TIME} as "savedAt", r.problems,
      coalesce(v.number, 0) as form_version
    from app.reports r left join app.design_versions v on v.id = r.version
    where r.event = $1 and r.form = $2 and r.counted order by r.number`, [event, form]);
  return rows.map(({ sent, problems, form_version, ...now }) => ({ form_version, problems, report: { ...sent, ...now } }));
}
