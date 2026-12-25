// Forms, result pages and the look: what is live, which versions there were, and which columns their questions own.
import type { Design, DesignFile, Status } from "../../shared/api.ts";
import { kinds } from "../../shared/answers.ts";
import { askedIn, kindOf, nameColumns, questionsOf } from "../../shared/form.ts";
import type { Asked, Doc, FormDoc, Version } from "../../shared/types.ts";
import { titleOf } from "../doc.ts";
import type { Sql } from "./open.ts";

export interface DesignRow {
  id: string;
  slug: string;
  kind: Doc["kind"];
  position: number;
  live: string | null;
  asked: Asked[];
}
const DESIGN = "id, slug, kind, position, live, asked";
const VERSION = "id, design, number, doc, hash, needs, note, by, at";

/** With lock, nobody else can publish this design until the transaction ends. */
export async function designBy(db: Sql, key: "id" | "slug", value: string, lock = false): Promise<DesignRow | null> {
  const sql = "select " + DESIGN + " from app.designs where " + key + " = $1" + (lock ? " for update" : "");
  return (await db.query<DesignRow>(sql, [value]))[0] ?? null;
}

export async function versionById(db: Sql, id: string): Promise<Version | null> {
  const [row] = await db.query<Version>("select " + VERSION + " from app.design_versions where id = $1", [id]);
  return row ?? null;
}

/** Oldest first and the live one last, so that today's words always come from the live one, also after old versions were handed back. */
export async function versionsOf(db: Sql, design: DesignRow): Promise<Version[]> {
  return db.query<Version>("select " + VERSION + ` from app.design_versions where design = $1
    order by id is not distinct from $2, at, number`, [design.id, design.live]);
}

/** When something was last published. A time that is still to come is from a day when a clock was wrong. */
export async function lastPublish(db: Sql): Promise<string | null> {
  return (await db.query("select max(at) as at from app.design_versions where at <= now()"))[0]!.at;
}

/** What phones get. */
export async function liveDesigns(db: Sql): Promise<Design[]> {
  const rows = await db.query<DesignRow>("select " + DESIGN + ` from app.designs
    where live is not null and not put_away order by position, slug`);
  const ids = rows.map(design => design.live);
  const versions = await db.query<Version>("select " + VERSION + " from app.design_versions where id = any($1::text[])", [ids]);
  return rows.map(({ live, ...design }) => ({ ...design, live: versions.find(v => v.id === live)! }));
}

/** Without a version it is the live one, or the newest when nothing is live. null when there is no such design or no such version. */
export async function designFile(db: Sql, slug: string, version?: string): Promise<DesignFile | null> {
  const design = await designBy(db, "slug", slug);
  if (!design) return null;
  const versions = await versionsOf(db, design), shown = version ? versions.find(({ id }) => id === version) : versions.at(-1);
  if (!shown) return null;
  // A copy that came back under another id is the same for a person. The live one is the last, so it is the one that stays.
  const lines = new Map(versions.map(({ id, number, note, by, at }) => [number + " " + at, { id, number, note, by, at }]));
  return { slug, base: design.live, doc: shown.doc, versions: [...lines.values()].sort((a, b) => b.at.localeCompare(a.at)) };
}

/** For the Setup screen: everything that was ever published, also what no phone offers. */
export async function designList(db: Sql): Promise<Status["designs"]> {
  const rows = await db.query(`
    select d.slug, d.kind, d.put_away or d.live is null as "isAway", shown.doc,
      (select count(distinct (v.number, v.at)) from app.design_versions v where v.design = d.id) as versions,
      d.live is not null and exists (select from app.design_versions v where v.design = d.id and v.at > shown.at) as "hasNewer"
    from app.designs d cross join lateral (
      select doc, at from app.design_versions where design = d.id order by id is not distinct from d.live desc, at desc limit 1
    ) shown order by d.position, d.slug`, []);
  return rows.map(({ slug, kind, isAway, doc, versions, hasNewer }) => ({ slug, kind, title: titleOf(doc), versions, hasNewer, isAway }));
}

/** Takes a form off the phones or puts it back, also one that came back from a phone and was never live here. False when there is none. */
export async function putAway(db: Sql, slug: string, isAway: boolean): Promise<boolean> {
  const rows = await db.query(`
    update app.designs d set put_away = $2,
      live = coalesce(live, (select id from app.design_versions where design = d.id order by at desc limit 1))
    where slug = $1 and kind = 'form' returning id`, [slug, isAway]);
  return rows.length > 0;
}

/**
 * After a new version: every new question gets its columns, for good and at the end, and the list of all questions is worked out again.
 * The extra button gets its own column when it is first published, which can be long after the question.
 */
export async function takeQuestions(tx: Sql, id: string, doc: FormDoc): Promise<void> {
  const design = (await designBy(tx, "id", id))!;
  const columns = await tx.query("select place, question, part, name from app.columns where design = $1 order by place", [id]);
  const add = async (question: string, part: "value" | "extra", name: string, type: string) => {
    if (columns.some(c => c.question === question && c.part === part)) return;
    const place = columns.length + 1;
    columns.push({ place, question, part, name });
    await tx.query("insert into app.columns (design, place, question, part, name, type) values ($1, $2, $3, $4, $5, $6)",
      [id, place, question, part, name, type]);
  };
  // A version that a phone hands back may bring a column name that was given away since. nameColumns finds a free one then.
  for (const item of questionsOf(nameColumns(doc, design.asked))) {
    await add(item.id, "value", item.column!, kinds[kindOf(item)!].type);
    if (item.set.extra) await add(item.id, "extra", item.column + "_extra", "text");
  }
  // A newer release can have published widgets this one does not know. Their questions stay as that release described them.
  const asked = [...askedIn((await versionsOf(tx, design)) as Version<FormDoc>[]), ...design.asked];
  const inOrder = columns.filter(c => c.part === "value").map(c => ({ ...asked.find(q => q.id === c.question)!, column: c.name }));
  await tx.query("update app.designs set asked = $2 where id = $1", [id, JSON.stringify(inOrder)]);
}
