// Builds the app's own tables, in numbered steps. Those for other programs come from views.ts.
// Steps only add: after a bad release, the one before must still work on this database.
// So never edit or remove a step, and never drop, rename or retype anything. Add a new step at the end.
import { isBusy, lock, type Db, type Sql } from "./open.ts";
import { isHalfRestored } from "./replace.ts";
import { saveSetting, setting } from "./settings.ts";

export const STEPS = [
  `
  create schema app; -- outside tools cannot see it; what they may read are the views in public

  create table app.settings (
    key text primary key,
    value jsonb not null
  );

  create table app.log ( -- who changed what
    id bigint generated always as identity primary key,
    at timestamptz not null default now(),
    who text not null,
    what text not null
  );

  create table app.designs ( -- a form, a result page or the look; what it says lies in its versions
    id text primary key,
    slug text not null unique check (slug ~ '^[a-z][a-z0-9_]{0,39}$'),
    kind text not null check (kind in ('form', 'page', 'look')),
    position integer not null,
    live text, -- the version that phones get; empty when nothing is live
    put_away boolean not null default false, -- no longer offered, but its reports stay and new ones are still accepted
    asked json not null default '[]', -- every question ever published, worked out from all versions
    view_made text, -- fingerprint of the view that outside tools see now
    view_problem text -- why that view is not up to date yet
  );

  create table app.design_versions (
    id text primary key,
    design text not null references app.designs,
    number integer not null, -- only a label: after a restored backup it can appear twice
    doc json not null,
    hash text not null,
    needs json not null,
    note text not null,
    by text not null,
    at timestamptz not null default now()
  );
  create index on app.design_versions (design);
  create function app.never() returns trigger language plpgsql as
    'begin raise exception ''A published version never changes''; end';
  create trigger never_change before update or delete or truncate on app.design_versions
    for each statement execute function app.never();

  create table app.draft_edits ( -- unpublished changes, for the editor
    id bigint generated always as identity primary key,
    design text not null references app.designs,
    edit jsonb not null,
    by text not null,
    at timestamptz not null default now()
  );

  create table app.columns ( -- every column that tools and spreadsheets know, in the order of its first publish; rows are only added
    design text not null references app.designs,
    place integer not null,
    question text not null,
    part text not null check (part in ('value', 'extra')),
    name text not null,
    type text not null check (type in ('numeric', 'boolean', 'text')),
    primary key (design, place),
    unique (design, question, part),
    unique (design, name)
  );

  create table app.events (
    key text primary key,
    practice boolean not null default false,
    counter bigint not null default 0, -- the last number given to a report of this event
    loaded jsonb, -- from The Blue Alliance
    typed jsonb, -- typed by hand; it wins
    etags jsonb not null default '{}',
    updated_at timestamptz
  );

  create table app.reports (
    id text primary key,
    installation text not null, -- the phone that made it; no other may replace it
    form text not null,
    version text not null,
    revision integer not null,
    hash text not null, -- of the report as the phone sent it
    sent jsonb not null, -- what the scout said; fixes never touch it
    earlier jsonb not null default '[]', -- the copies this one replaced
    clock_off integer, -- seconds the phone's clock was ahead
    received_at timestamptz not null default now(),
    -- From here on: what results use. Worked out again whenever the report or one of its fixes changes.
    number bigint not null default 0, -- from the counter of the event, so "everything after number n" never misses one
    event text not null,
    match text,
    team text,
    seat text,
    scout text not null,
    outcome text not null,
    counted boolean not null default true, -- false when somebody left it out
    answers jsonb not null default '{}', -- only those that fit
    problems jsonb not null default '{}', -- a sentence for each answer that does not
    asks jsonb not null default '[]', -- fixes the scout has contradicted since, so a person has to choose
    untapped jsonb not null default '[]',
    saved_at timestamptz
  );
  create index on app.reports (event, number);
  create index on app.reports (form, event);
  create index on app.reports (version);

  create table app.fixes ( -- corrections; they lie beside the report and never over it
    id text primary key,
    place bigint generated always as identity, -- order of arrival; the latest counts
    report text not null references app.reports,
    field text not null,
    value jsonb not null,
    was jsonb not null,
    reason text not null,
    by text not null,
    at timestamptz not null default now(),
    undone boolean not null default false
  );
  create index on app.fixes (report);

  create table app.photos ( -- the pictures themselves are files
    id text primary key,
    report text not null,
    question text not null,
    installation text not null,
    sha256 text not null,
    bytes integer not null,
    received_at timestamptz not null default now(),
    copied_at timestamptz -- since when the second machine has it too
  );
  create index on app.photos (report);

  create table app.devices (
    id text primary key,
    name text not null,
    admin boolean not null,
    installation text unique, -- empty until a personal link is opened
    token text, -- fingerprint of the secret in the cookie
    invite text, -- fingerprint of the secret in a personal link
    invite_ends timestamptz,
    joined_at timestamptz,
    seen_at timestamptz,
    app text, -- build of the app it runs
    waiting integer not null default 0,
    holds jsonb not null default '[]'
  );

  create table app.set_aside ( -- uploads the server could not take as they were; a person has to look at them
    id bigint generated always as identity primary key,
    what text not null check (what in ('report', 'version')),
    key text not null, -- the id it was sent under
    hash text not null,
    raw bytea not null,
    why text not null,
    installation text not null,
    at timestamptz not null default now(),
    unique (what, key, hash, installation) -- a damaged copy from one phone says nothing about the copies of the others
  );
  `,
  "alter table app.set_aside add column looked_at timestamptz", // since then it is no longer in the list on the Setup screen
  "alter table app.devices add column unfinished integer not null default 0", // reports that somebody has begun on this phone and not saved
  "alter table app.draft_edits add column published boolean not null default false", // only its id is left then, so that a repeat still counts once
  "alter table app.devices add column admin_until timestamptz", // a shared tablet that has the rights of an admin for a while
  "alter table app.events add column analysis jsonb", // TBA COPR/OPR/prior and Statbotics EPA for Picklist and Match Planner
];

/** Runs what is missing. A database that is already further, because a newer release ran on it, is fine. */
export async function runSteps(db: Db, steps: string[] = STEPS): Promise<void> {
  try {
    await db.tx(tx => runMissing(tx, steps));
  } catch (e) {
    if (!isBusy(e)) throw e;
    throw new Error("Another program keeps the tables open, so they cannot be brought up to date. Close it and start the server again.");
  }
}

/** False for a database that is still empty. */
export const hasTables = async (db: Sql): Promise<boolean> =>
  (await db.query("select to_regclass('app.settings') is not null as is_there"))[0]!.is_there;

async function runMissing(tx: Sql, steps: string[]): Promise<void> {
  await tx.query("set local statement_timeout = 0; set local lock_timeout = '20s'");
  await lock(tx, "steps"); // two servers that start together take turns
  const [{ version } = { version: 0 }] = await tx.query("select current_setting('server_version_num')::int as version");
  if (version < 170000) throw new Error("This server needs PostgreSQL 17 or newer.");
  if (await isHalfRestored(tx)) throw new Error("A backup was being put back and that did not finish. Run the restore again.");

  const done = (await hasTables(tx)) ? ((await setting(tx, "step")) ?? 0) : 0;
  if (done >= steps.length) return;
  for (const sql of steps.slice(done)) await tx.query(sql);
  await saveSetting(tx, "step", steps.length);
}
