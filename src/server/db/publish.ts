// Trying and publishing a form, a result screen or the look, and taking back versions that got lost with a restored backup.
import type { Publish } from "../../shared/api.ts";
import { checkDoc, NAMES } from "../../shared/check.ts";
import { readDoc, titleOf } from "../../shared/doc.ts";
import { nameColumns, needs, questionsOf } from "../../shared/form.ts";
import { previewOf, type Preview } from "../../shared/preview.ts";
import { clean, count, hashOf, isSame, newId, sentence } from "../../shared/text.ts";
import type { Asked, Doc, Version } from "../../shared/types.ts";
import { refuse } from "../errors.ts";
import { sensibleTime } from "../read.ts";
import { sameText, sealOf } from "../signin.ts";
import { addDesign, allAsked, designBy, freeSlug, latestDoc, savedAnswers, takeQuestions, versionById, type DesignRow } from "./designs.ts";
import { dropEdits } from "./drafts.ts";
import { lock, type Db, type Sql } from "./open.ts";
import { workOutReports } from "./reports.ts";
import { setting, writeLog } from "./settings.ts";

/** What publishing would do. */
interface Tried extends Omit<Preview, "stops"> {
  stops: string[];
  number: number; // the version it would become
}
interface Looked extends Tried {
  design: DesignRow | null; // null for a new one
  live: Version | null;
  doc: Doc | null; // null when it cannot be read
}

/** Versions of one form in a day. Nobody can ever delete one, and the server reads all of them whenever it starts. */
const MOST_A_DAY = 200;

/** Looks at everything a publish depends on. Trying and publishing both go through here, so they cannot disagree. */
async function look(tx: Sql, slug: string, wish: Publish): Promise<Looked> {
  const design = await designBy(tx, "slug", slug, true), live = design?.live ? await versionById(tx, design.live) : null;
  if (design && wish.design && wish.design !== design.id) refuse(404, "This form or screen is not there any more. Another one has its place now.");
  const [last] = await tx.query(`
    select max(number) as number, count(*) filter (where at > now() - interval '1 day') as today from app.design_versions where design = $1`,
    [design?.id ?? ""]);
  const out: Looked = { design, live, doc: null, number: (last!.number ?? 0) + 1, stops: [], asks: [], changes: [] };

  const read = readDoc(wish.doc);
  if (typeof read === "string") return { ...out, stops: [read] };
  const doc = (out.doc = read.kind === "form" ? nameColumns(read, design?.asked ?? []) : read);

  if (!/^[a-z][a-z0-9_]{0,39}$/.test(slug))
    out.stops.push("The short name may only have small letters, digits and _, and it starts with a letter");
  if (last!.today >= MOST_A_DAY) out.stops.push("This was published " + MOST_A_DAY + " times since yesterday, and more do not work. Go on tomorrow");
  if (live && wish.base !== live.id) out.stops.push("Version " + live.number + " was published in between, by " + live.by + ". Look at it first.");
  const asked = await askedFor(tx, design, doc.kind), saved = await savedAnswers(tx, design);
  const { stops, asks, changes } = previewOf(doc, await latestDoc(tx, design), live !== null, asked, saved);
  out.stops.push(...stops.map(({ says }) => says), ...(await clashes(tx, design, live, doc)));
  if (out.stops.length) return out;
  return { ...out, changes, asks: asks.filter(ask => !wish.same.some(({ key, now }) => key === ask.key && now === ask.now)) };
}

/** A form is compared with its own questions. A result screen shows those of all forms. */
const askedFor = async (tx: Sql, design: DesignRow | null, kind: Doc["kind"]): Promise<Asked[]> =>
  (kind === "page" ? allAsked(tx) : design?.asked ?? []);

/** What belongs to another form or screen already. Only what is new here is looked at, because an older release has let two of them share it. */
async function clashes(tx: Sql, design: DesignRow | null, live: Version | null, doc: Doc): Promise<string[]> {
  if (doc.kind === "look") return [];
  const others = await tx.query<{ title: string; asked: Asked[]; isOffered: boolean }>(`
    select d.asked, d.live is not null and not d.put_away as "isOffered", v.doc->>'title' as title from app.designs d
    cross join lateral (select doc from app.design_versions where design = d.id order by id is not distinct from d.live desc, at desc limit 1) v
    where d.kind = $1 and d.id <> $2 order by d.position`, [doc.kind, design?.id ?? ""]);
  // Result screens know a question only by its id. If two forms had the same one, the numbers of the first would be gone from every screen.
  const own = new Set(design?.asked.map(({ id }) => id)), fresh = doc.kind === "form" ? questionsOf(doc).filter(({ id }) => !own.has(id)) : [];
  for (const { title, asked } of others) {
    const [first, ...more] = fresh.filter(({ id }) => asked.some(q => q.id === id));
    if (first) return [first.label + (more.length ? " and " + count(more.length, "more question") + " belong" : " belongs") + " to the form " + title
      + ". Open " + title + " in the editor, then History and Open a file, and publish it there. A second form like it begins as a copy, in Setup"];
  }
  const isNew = !live || !isSame(titleOf(live.doc), doc.title), isTaken = others.some(({ isOffered, title }) => isOffered && isSame(title, doc.title));
  return isNew && isTaken ? ["There is a " + NAMES[doc.kind] + " called " + doc.title.trim() + " already. Give this one another title"] : [];
}

/** What publishing would do. Changes nothing. */
export const tryPublish = (db: Db, slug: string, wish: Publish): Promise<Tried> => db.tx(tx => look(tx, slug, wish));

/** All or nothing, and everything is checked again here. The views for outside tools follow later, see views.ts. */
export async function publish(db: Db, slug: string, wish: Publish, by: string): Promise<Version> {
  return db.tx(async tx => {
    await lock(tx, "versions"); // as in handBack
    const { design, live, doc, number, stops, asks, changes } = await look(tx, slug, wish), hash = await hashOf(doc);
    if (live?.hash === hash) {
      if (design && wish.base === live.id) await dropEdits(tx, design.id, wish.edits ?? []);
      return live; // it is live already, for example because the answer got lost and somebody pressed again
    }
    if (!doc || stops.length) refuse(409, stops.map(sentence).join(" "));
    if (asks.length) refuse(409, "Say first if this still means the same: " + asks.map(a => a.was + " is now " + a.now).join(", ") + ".");
    if (design) await dropEdits(tx, design.id, wish.edits ?? []);

    const id = design?.id ?? (await addDesign(tx, newId("d"), slug, doc.kind)), version = newId("v"), note = clean(wish.note).slice(0, 500);
    await addVersion(tx, { id: version, design: id, number, doc, hash, note, by });
    // One that was taken off the phones stays off them. One that was never live begins on them.
    await tx.query("update app.designs set live = $2, put_away = put_away and live is not null where id = $1", [id, version]);
    if (doc.kind === "form") await takeQuestions(tx, id, doc);
    await writeLog(tx, by, "Published " + slug + " version " + number + ": " + changes.map(c => c.what + " " + c.about).join(", "));
    const published = (await versionById(tx, version))!;
    await takeCopiesSetAside(tx, published);
    return published;
  });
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
    const [stop] = checkDoc(version.doc, await askedFor(tx, design, version.doc.kind), await latestDoc(tx, design));
    if (stop) return "This server would not publish it. " + sentence(stop.says);
    if (!design) await addDesign(tx, version.design, await freeSlug(tx, titleOf(version.doc)), version.doc.kind);
    // A scout's phone does not know who has published a screen. And the clock of the server may have been wrong that day.
    await addVersion(tx, { ...version, by: version.by || "Unknown", at: sensibleTime(version.at) ?? undefined });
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
async function takeCopy(tx: Sql, { id, hash, number, doc }: Version): Promise<string | null> {
  const [ours, ...copies] = await tx.query("select id from app.design_versions where hash = $1 order by at limit 21", [hash]);
  if (!ours) return sentence("This server has not published version " + number + " of " + titleOf(doc)); // an admin has to do it with each of them
  if (copies.length >= 20) return "This server has too many copies of it already."; // nobody can ever delete one, and no team has lost so many servers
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
