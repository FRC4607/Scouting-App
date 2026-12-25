// Trying and publishing a form, a page or the look, and taking back versions that got lost with a restored backup.
import type { Publish, PublishPreview } from "../../shared/api.ts";
import { changesOf, reworded, type Change, type Reworded } from "../../shared/changes.ts";
import { nameColumns, needs } from "../../shared/form.ts";
import { clean, hashOf, newId } from "../../shared/text.ts";
import type { Doc, Version } from "../../shared/types.ts";
import { checkAny, readDoc, titleOf } from "../doc.ts";
import { refuse } from "../errors.ts";
import { sensibleTime } from "../read.ts";
import { sameText, sealOf } from "../signin.ts";
import { designBy, takeQuestions, versionById, versionsOf, type DesignRow } from "./designs.ts";
import { lock, type Db, type Sql } from "./open.ts";
import { workOutReports } from "./reports.ts";
import { setting, writeLog } from "./settings.ts";

interface Looked extends PublishPreview {
  design: DesignRow | null; // null for a new one
  live: Version | null;
  doc: Doc | null; // null when it cannot be read
}

/** Looks at everything a publish depends on. Trying and publishing both go through here, so they cannot disagree. */
async function look(tx: Sql, slug: string, wish: Publish): Promise<Looked> {
  const design = await designBy(tx, "slug", slug, true), live = design?.live ? await versionById(tx, design.live) : null;
  const [last] = await tx.query("select max(number) as number from app.design_versions where design = $1", [design?.id ?? ""]);
  const out: Looked = { design, live, doc: null, number: (last!.number ?? 0) + 1, stops: [], asks: [], changes: [] };

  const read = readDoc(wish.doc);
  if (typeof read === "string") return { ...out, stops: [read] };
  const doc = (out.doc = read.kind === "form" ? nameColumns(read, design?.asked ?? []) : read);

  if (!/^[a-z][a-z0-9_]{0,39}$/.test(slug))
    out.stops.push("The short name may only have small letters, digits and _, and it starts with a letter");
  if (live && wish.base !== live.id)
    out.stops.push("Version " + live.number + " was published in between, by " + live.by + ". Load it and make your changes again.");
  out.stops.push(...(await stopsFor(tx, design, doc)));
  if (out.stops.length) return out;

  const saved = await savedAnswers(tx, design);
  out.changes = changes(live, doc, design, saved);
  if (doc.kind === "form") {
    const open = (r: Reworded) => !wish.same.some(s => s.key === r.key && s.now === r.now);
    out.asks = reworded(doc, design?.asked ?? []).filter(open)
      .map(r => ({ key: r.key, was: r.was, now: r.now, option: r.option !== null, answers: saved.get(r.key) ?? 0 }));
  }
  return out;
}

/** Everything that keeps doc from becoming a version of this design, in sentences. */
async function stopsFor(tx: Sql, design: DesignRow | null, doc: Doc): Promise<string[]> {
  const before = design && (await versionsOf(tx, design)).at(-1)!.doc; // the live one, or the newest when nothing is live
  return checkAny(doc, design?.asked ?? [], before);
}
/** In a list on the screen they stand without a period at the end, in a text they need one. */
const sentence = (stop: string) => stop.replace(/\.?$/, ".");

function changes(live: Version | null, doc: Doc, design: DesignRow | null, saved: Map<string, number>): Change[] {
  const before = live?.doc.kind === "form" ? live.doc : null;
  if (doc.kind === "form") return changesOf(before, doc, design?.asked ?? [], question => saved.get(question) ?? 0);
  return [{ what: live ? "Changed" : "First version", about: titleOf(doc), data: "Screens only." }];
}

/** How many reports answered a question, by its id, and how many picked an option, by "question/option". */
async function savedAnswers(tx: Sql, design: DesignRow | null): Promise<Map<string, number>> {
  const choices = (design?.asked ?? []).filter(q => q.kind === "choice").map(q => q.id);
  const rows = await tx.query(`
    with given as (
      select a.key as question, a.value as answer from app.reports r, jsonb_each(r.answers) a
      where r.form = $1 and a.value not in ('null', '""', '[]', '{}')
    )
    select question as key, count(*) as answers from given group by question
    union all
    select question || '/' || option, count(*)
    from given, jsonb_array_elements_text(case jsonb_typeof(answer) when 'array' then answer else jsonb_build_array(answer) end) option
    where question = any($2::text[]) group by question, option`, [design?.id ?? "", choices]);
  return new Map(rows.map(r => [r.key, r.answers]));
}

/** What publishing would do. Changes nothing. */
export async function tryPublish(db: Db, slug: string, wish: Publish): Promise<PublishPreview> {
  const { stops, asks, changes, number } = await db.tx(tx => look(tx, slug, wish));
  return { stops, asks, changes, number };
}

/** All or nothing, and everything is checked again here. The views for outside tools follow later, see views.ts. */
export async function publish(db: Db, slug: string, wish: Publish, by: string): Promise<Version> {
  return db.tx(async tx => {
    await lock(tx, "versions"); // as in handBack
    const { design, live, doc, number, stops, asks, changes } = await look(tx, slug, wish), hash = await hashOf(doc);
    if (live?.hash === hash) return live; // it is live already, for example because the answer got lost and somebody pressed again
    if (!doc || stops.length) refuse(409, stops.map(sentence).join(" "));
    if (asks.length) refuse(409, "Say first if this still means the same: " + asks.map(a => a.was + " is now " + a.now).join(", ") + ".");

    const id = design?.id ?? (await addDesign(tx, newId("d"), slug, doc)), version = newId("v"), note = clean(wish.note).slice(0, 500);
    await addVersion(tx, { id: version, design: id, number, doc, hash, note, by });
    await tx.query("update app.designs set live = $2, put_away = false where id = $1", [id, version]);
    if (doc.kind === "form") await takeQuestions(tx, id, doc);
    await writeLog(tx, by, "Published " + slug + " version " + number + ": " + changes.map(c => c.what + " " + c.about).join(", "));
    const published = (await versionById(tx, version))!;
    await takeCopiesSetAside(tx, published);
    return published;
  });
}

async function addDesign(tx: Sql, id: string, slug: string, doc: Doc): Promise<string> {
  const [added] = await tx.query(`
    insert into app.designs (id, slug, kind, position) select $1, $2, $3, coalesce(max(position), 0) + 1 from app.designs
    on conflict (slug) do nothing returning id`, [id, slug, doc.kind]);
  return added ? id : refuse(409, "Somebody else published " + slug + " at the same moment. Load it and make your changes again.");
}

/** For good: the database lets nobody change it any more. One without a time is new. */
async function addVersion(tx: Sql, version: Omit<Version, "needs" | "at"> & { at?: string }): Promise<void> {
  const { id, design, number, doc, hash, note, by, at = null } = version;
  await tx.query(`insert into app.design_versions (id, design, number, doc, hash, needs, note, by, at)
    values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, now()))`,
    [id, design, number, JSON.stringify(doc), hash, JSON.stringify(needs(doc)), note, by, at]);
}

/* ---------- versions that got lost with a restored backup ---------- */

/**
 * Phones still have these versions, because their reports need them. A version is kept so that its reports can be read again.
 * It never goes live by itself. And it needs the seal of this server, because one that somebody has made up would be here for good.
 * Gives null when all is well, else a sentence that says why a person has to look at it.
 */
export async function handBack(db: Db, version: Version, by: string): Promise<string | null> {
  return db.tx(async tx => {
    await lock(tx, "versions"); // after a restored backup, many phones bring the same version at once
    const known = await versionById(tx, version.id);
    if (known) return known.hash === version.hash ? null : "Another version has the same id.";
    if (!sameText(version.seal ?? "", sealOf((await setting(tx, "sealKey"))!, version))) return takeCopy(tx, version);

    const design = await designBy(tx, "id", version.design, true);
    const [stop] = await stopsFor(tx, design, version.doc);
    if (stop) return "This server would not publish it. " + sentence(stop);
    if (!design) await addDesign(tx, version.design, await freeSlug(tx, titleOf(version.doc)), version.doc);
    await addVersion(tx, { ...version, at: sensibleTime(version.at) ?? undefined }); // the clock of the server may have been wrong that day
    if (version.doc.kind === "form") await takeQuestions(tx, version.design, version.doc);
    await workOutReports(tx, version.id); // reports that came before it could not be checked until now
    await writeLog(tx, by, "Handed back " + titleOf(version.doc) + " version " + version.number + ", which this server had lost");
    return null;
  });
}

/**
 * A version from another server, which is gone without a backup. Every server begins with the same forms, so most of the time this one has
 * published exactly the same. Then it is known here under both ids, and the reports that name it count.
 */
async function takeCopy(tx: Sql, { id, hash }: Version): Promise<string | null> {
  const [ours] = await tx.query("select id from app.design_versions where hash = $1 limit 1", [hash]);
  if (!ours) return "This server has not published it.";
  await addVersion(tx, { ...(await versionById(tx, ours.id))!, id });
  await workOutReports(tx, id);
  return null;
}

/** The other way round: phones have brought it first, and now somebody has published exactly the same. */
async function takeCopiesSetAside(tx: Sql, version: Version): Promise<void> {
  const copies = await tx.query(`
    update app.set_aside s set looked_at = now() where what = 'version' and hash = $1
      and not exists (select from app.design_versions v where v.id = s.key) returning key`, [version.hash]);
  for (const id of new Set(copies.map(copy => copy.key))) await takeCopy(tx, { ...version, id });
}

/** For a design the server knows nothing about any more: "Pit scouting" becomes pit_scouting, or pit_scouting_2 when that is taken. */
async function freeSlug(tx: Sql, title: string): Promise<string> {
  const plain = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 30) || "form";
  const taken = new Set((await tx.query("select slug from app.designs")).map(d => d.slug));
  let slug = plain;
  for (let n = 2; taken.has(slug); n++) slug = plain + "_" + n;
  return slug;
}
