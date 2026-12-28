// The tables for outside tools such as Tableau, Power BI or Python: one view in schema public for each form, such as match_reports.
// They can only be changed while nobody reads them, so they are brought up to date after a publish and never during it.
// At the end stands the role "tools", with which these programs sign in. It can read the views and nothing else.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import type { Asked } from "../../shared/types.ts";
import { logProblem } from "../errors.ts";
import { fingerprint } from "../signin.ts";
import { isBusy, lock, type Db, type Sql } from "./open.ts";
import { TIME } from "./reports.ts";
import { saveSetting, setting } from "./settings.ts";

const name = (s: string) => '"' + s.replaceAll('"', '""') + '"';
const text = (s: string) => "'" + s.replaceAll("'", "''") + "'";

/** What a column holds. given is the answer as JSON. Only answers that fit get here, but the type is looked at all the same. */
function valueSql(q: Asked, given: string): string {
  const plain = given + " #>> '{}'"; // the same as text
  const only = (type: string, sql: string) => `case when jsonb_typeof(${given}) = ${text(type)} then ${sql} end`;
  const words = (id: string) => `case ${id} ${q.options.map(o => `when ${text(o.id)} then ${text(o.label)}`).join(" ")} end`;
  const list = (one: string, between: string) => only("array", `(
    select string_agg(${one}, ${text(between)} order by n) from jsonb_array_elements_text(${given}) with ordinality as list(x, n))`);
  switch (q.kind) {
    case "number": return only("number", `(${given})::numeric`);
    case "yesno": return only("boolean", `(${given})::boolean`);
    case "text": return only("string", `nullif(${plain}, '')`);
    case "photos": return list("x", " ");
    case "choice":
      if (!q.options.length) return "null::text";
      return q.fixed.many ? list(words("x"), "; ") : only("string", words(plain));
    case "ranking": return only("object", `(
      select string_agg(
        coalesce(robot.value ->> 'place', '?') || ': ' || robot.key || case when robot.value ->> 'out' = 'true' then ' (out)' else '' end,
        '; ' order by coalesce(robot.value ->> 'place', '9'), robot.key)
      from jsonb_each(${given}) robot)`);
  }
}

interface ColumnRow {
  question: string;
  part: "value" | "extra";
  name: string;
}

/** Numbers are always numeric, an option appears in today's words, and new columns only ever stand at the end. */
function viewSql(slug: string, design: string, asked: Asked[], columns: ColumnRow[]): string {
  const cells = columns.map(column => {
    const q = asked.find(a => a.id === column.question)!;
    // Nothing counts for a robot that did not play, but what the scout wrote about it can be read.
    const given = (q.kind === "text" ? "(r" : "(a") + ".answers -> " + text(q.id) + ")";
    const cell = column.part === "value" ? valueSql(q, given) : `case when ${given} = '"na"' then ${text(q.extra)} end`;
    return cell + " as " + name(column.name);
  });
  return `
    create or replace view public.${name(slug + "_reports")} as
    select
      r.id as report_id,
      r.event,
      r.match,
      r.team,
      rtrim(r.seat, '123') as alliance,
      r.seat,
      r.scout,
      case r.outcome when 'played' then 'played' else 'did not play' end as outcome,
      v.number as form_version,
      ${TIME} as saved_at,
      r.received_at,
      (
        select string_agg(c.name, ' ' order by c.place) from app.columns c
        where c.design = r.form and c.part = 'value' and r.untapped ? c.question
      ) as not_tapped,
      ${cells.join(",\n      ")}
    from app.reports r
    cross join lateral (select case when r.outcome = 'played' then r.answers else '{}' end as answers) a
    left join app.design_versions v on v.id = r.version
    left join app.events e on e.key = r.event
    where r.form = ${text(design)} and r.counted and e.practice is not true`;
}

/** Brings every view up to date that is not. What cannot be done now is noted with its reason, and the next call tries again. */
export async function updateViews(db: Db): Promise<void> {
  const forms = await db.query("select id, slug from app.designs where kind = 'form' order by position");
  for (const { id, slug } of forms) {
    try {
      await db.tx(tx => updateView(tx, id, slug));
    } catch (e) {
      const table = "The table " + slug + "_reports";
      if (!isBusy(e)) logProblem(table + " could not be updated", e);
      const why = isBusy(e) ? " still has the columns from before the last publish, because another program has it open."
        : " could not be updated. The log of the server says why.";
      await db.query("update app.designs set view_problem = $2 where id = $1", [id, table + why + " It is tried again every minute."]);
    }
  }
}

async function updateView(tx: Sql, id: string, slug: string): Promise<void> {
  await lock(tx, "views"); // one at a time, so an older state never replaces a newer one
  const columns = await tx.query<ColumnRow>("select question, part, name from app.columns where design = $1 order by place", [id]);
  if (!columns.length) return;
  const [now] = await tx.query(`
    select asked, view_made, view_problem, to_regclass($2) is not null as is_there
    from app.designs where id = $1`, [id, "public." + name(slug + "_reports")]);
  const sql = viewSql(slug, id, now!.asked, columns), made = fingerprint(sql);
  if (now!.view_made === made && now!.is_there && !now!.view_problem) return; // a restored backup comes without its views
  // Whoever wants to read has to stand in line behind us while we wait, so we do not wait long.
  await tx.query("set local lock_timeout = '2s'");
  await tx.query(sql);
  await tx.query(`do $$ begin
    if exists (select from pg_roles where rolname = 'tools') then
      execute ${text("grant select on public." + name(slug + "_reports") + " to tools")};
    end if;
  end $$`);
  await tx.query("update app.designs set view_made = $2, view_problem = null where id = $1", [id, made]);
}

export async function viewProblem(db: Sql): Promise<string | null> {
  const rows = await db.query("select view_problem from app.designs where view_problem is not null order by position");
  return rows.map(r => r.view_problem).join(" ") || null;
}

/* ---------- the role "tools" ---------- */

/** The role can be there already: made by hand, or by another database on the same server at this very moment. */
export async function prepareTools(db: Db): Promise<void> {
  await db.tx(async tx => {
    await lock(tx, "views"); // PostgreSQL gives an error when two servers that start together grant the same right at once
    await tx.query(`
      do $$ begin
        if not exists (select from pg_roles where rolname = 'tools') then create role tools nologin; end if;
      exception when duplicate_object or unique_violation then null;
      end $$;
      grant usage on schema public to tools`);
  });
}

/**
 * Sets the password of the role. Without one nobody can sign in with it, also when there was one before.
 * What a tool forgets must not hurt the app: a transaction that stays open would block a table for days, so it is ended after a while.
 * Connections that stay open would take all the server has, so there are ten at most.
 */
export async function letToolsIn(db: Db, password: string | null): Promise<void> {
  await db.tx(async tx => {
    await lock(tx, "views"); // as above
    if (password === null && !(await setting(tx, "toolsMayEnter"))) return; // the role may belong to another database on the same server
    if (password === null) await tx.query("alter role tools nologin password null");
    else await tx.query(`
      alter role tools login password '${verifier(password)}' connection limit 10;
      alter role tools set statement_timeout = '60s';
      alter role tools set idle_in_transaction_session_timeout = '15min'`);
    await saveSetting(tx, "toolsMayEnter", password !== null);
  });
}

/** What PostgreSQL itself stores for a password. If the password were sent as it is, it could end up in the log of the database. */
function verifier(password: string): string {
  const salt = randomBytes(16), salted = pbkdf2Sync(password.normalize("NFKC"), salt, 4096, 32, "sha256");
  const sign = (what: string) => createHmac("sha256", salted).update(what).digest();
  const stored = createHash("sha256").update(sign("Client Key")).digest("base64");
  return "SCRAM-SHA-256$4096:" + salt.toString("base64") + "$" + stored + ":" + sign("Server Key").toString("base64");
}
