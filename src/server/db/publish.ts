// Trying and publishing a form, a result screen or the look, and taking back versions that got lost with a restored backup.
import type { Publish } from "../../shared/api.ts";
import { checkDoc } from "../../shared/check.ts";
import { readDoc, titleOf } from "../../shared/doc.ts";
import { nameColumns, needs, questionsOf } from "../../shared/form.ts";
import { previewOf, type Preview } from "../../shared/preview.ts";
import { clean, hashOf, newId } from "../../shared/text.ts";
import type { Asked, Doc, Version } from "../../shared/types.ts";
import { refuse } from "../errors.ts";
import { sensibleTime } from "../read.ts";
import { sameText, sealOf } from "../signin.ts";
import { addDesign, allAsked, designBy, freeSlug, savedAnswers, takeQuestions, versionById, versionsOf, type DesignRow } from "./designs.ts";
import { dropEdits } from "./drafts.ts";
import { lock, type Db, type Sql } from "./open.ts";
import { workOutReports } from "./reports.ts";
import { setting, writeLog } from "./settings.ts";

/** What publishing would do. */
export interface Tried extends Omit<Preview, "stops"> {
  stops: string[];
  number: number; // the version it would become
}
interface Looked extends Tried {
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
  if (live && wish.base !== live.id) out.stops.push("Version " + live.number + " was published in between, by " + live.by + ". Look at it first.");
  const { stops, asks, changes } = previewOf(doc, await before(tx, design), live !== null, await askedFor(tx, design, doc.kind), await savedAnswers(tx, design));
  out.stops.push(...stops.map(({ says }) => says), ...(await stolen(tx, design, doc)));
  if (out.stops.length) return out;
  return { ...out, changes, asks: asks.filter(ask => !wish.same.some(({ key, now }) => key === ask.key && now === ask.now)) };
}

/** The version that a new one follows: the live one, or the newest when nothing is live. */
const before = async (tx: Sql, design: DesignRow | null): Promise<Doc | null> => (design && (await versionsOf(tx, design)).at(-1)?.doc) ?? null;
/** A form is compared with its own questions. A result screen shows those of all forms. */
const askedFor = async (tx: Sql, design: DesignRow | null, kind: Doc["kind"]): Promise<Asked[]> =>
  (kind === "page" ? allAsked(tx) : design?.asked ?? []);

/** Result screens know a question only by its id. If two forms had the same one, the numbers of the first would be gone from every screen. */
async function stolen(tx: Sql, design: DesignRow | null, doc: Doc): Promise<string[]> {
  if (doc.kind !== "form") return [];
  const others = await tx.query<{ id: string }>(`
    select q->>'id' as id from app.designs d, json_array_elements(d.asked) q where d.kind = 'form' and d.id <> $1`, [design?.id ?? ""]);
  const theirs = new Set(others.map(({ id }) => id));
  return questionsOf(doc).filter(({ id }) => theirs.has(id)).map(({ label }) => label + " has the id of a question of another form. A copy needs new ids");
}

/** In a list on the screen they stand without a period at the end, in a text they need one. */
const sentence = (stop: string) => stop.replace(/\.?$/, ".");

/** What publishing would do. Changes nothing. */
export async function tryPublish(db: Db, slug: string, wish: Publish): Promise<Tried> {
  const { stops, asks, changes, number } = await db.tx(tx => look(tx, slug, wish));
  return { stops, asks, changes, number };
}

/** All or nothing, and everything is checked again here. The views for outside tools follow later, see views.ts. */
export async function publish(db: Db, slug: string, wish: Publish, by: string): Promise<Version> {
  return db.tx(async tx => {
    await lock(tx, "versions"); // as in handBack
    const { design, live, doc, number, stops, asks, changes } = await look(tx, slug, wish), hash = await hashOf(doc);
    if (design) await dropEdits(tx, design.id, wish.edits ?? []); // when anything below is refused, they stay
    if (live?.hash === hash) return live; // it is live already, for example because the answer got lost and somebody pressed again
    if (!doc || stops.length) refuse(409, stops.map(sentence).join(" "));
    if (asks.length) refuse(409, "Say first if this still means the same: " + asks.map(a => a.was + " is now " + a.now).join(", ") + ".");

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
    const [stop] = checkDoc(version.doc, await askedFor(tx, design, version.doc.kind), await before(tx, design));
    if (stop) return "This server would not publish it. " + sentence(stop.says);
    if (!design) await addDesign(tx, version.design, await freeSlug(tx, titleOf(version.doc)), version.doc.kind);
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
