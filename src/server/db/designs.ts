// Forms, result pages and the look: what is live, which versions there were, and which columns their questions own.
import type { Design, DesignFile, Made, Status } from "../../shared/api.ts";
import { kinds } from "../../shared/answers.ts";
import { changesOf } from "../../shared/changes.ts";
import { titleOf } from "../../shared/doc.ts";
import { replay, type Sent } from "../../shared/draft.ts";
import { askedIn, kindOf, nameColumns, questionsOf } from "../../shared/form.ts";
import type { Asked, Doc, FormDoc, LookDoc, Version } from "../../shared/types.ts";
import { refuse } from "../errors.ts";
import type { Db, Sql } from "./open.ts";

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

/** Every question of every form, for result screens. */
export const allAsked = async (db: Sql): Promise<Asked[]> =>
  (await db.query<DesignRow>("select asked from app.designs where kind = 'form' order by position, slug")).flatMap(form => form.asked);

/** When something was last published. A time that is still to come is from a day when a clock was wrong. */
export async function lastPublish(db: Sql): Promise<string | null> {
  return (await db.query("select max(at) as at from app.design_versions where at <= now()"))[0]!.at;
}

/** What phones offer. With isAway those that were taken off, because result screens still show their answers. */
export async function liveDesigns(db: Sql, isAway = false): Promise<Design[]> {
  const rows = await db.query<DesignRow>("select " + DESIGN + ` from app.designs
    where live is not null and put_away = $1 order by position, slug`, [isAway]);
  const ids = rows.map(design => design.live);
  const versions = await db.query<Version>("select " + VERSION + " from app.design_versions where id = any($1::text[])", [ids]);
  return rows.map(({ live, ...design }) => ({ ...design, live: versions.find(v => v.id === live)! }));
}

/** Without a version it is the live one, or the newest when nothing is live. null when there is no such design or no such version. */
export const designFile = (all: Db, slug: string, version?: string): Promise<DesignFile | null> => all.tx(async db => {
  const design = await designBy(db, "slug", slug, true); // locked, or somebody could publish between the version and its draft
  if (!design) return null;
  const versions = await versionsOf(db, design), shown = versions.find(({ id }) => id === version);
  if (version && !shown) return null;
  // A copy that came back under another id is the same for a person. The live one is the last, so it is the one that stays.
  const lines = new Map(versions.map(({ id, number, note, by, at }) => [number + " " + at, { id, number, note, by, at }]));
  return {
    slug, base: design.live, doc: shown?.doc ?? versions.at(-1)?.doc ?? EMPTY[design.kind],
    versions: [...lines.values()].sort((a, b) => b.at.localeCompare(a.at)),
    edits: await draftOf(db, design.id),
    asked: design.kind === "page" ? await allAsked(db) : design.asked,
    known: [...new Map(versions.flatMap(({ doc }) => (doc.kind === "form" ? questionsOf(doc) : [])).map(item => [item.id, item])).values()],
    saved: await savedAnswers(db, design),
  };
});

/** How many reports answered a question, by its id, and how many picked an option, by "question/option". */
export async function savedAnswers(db: Sql, design: DesignRow | null): Promise<Record<string, number>> {
  const choices = (design?.asked ?? []).filter(q => q.kind === "choice").map(q => q.id);
  const rows = await db.query(`
    with given as (
      select a.key as question, a.value as answer from app.reports r, jsonb_each(r.answers) a
      where r.form = $1 and a.value not in ('null', '""', '[]', '{}')
    )
    select question as key, count(*) as answers from given group by question
    union all
    select question || '/' || option, count(*)
    from given, jsonb_array_elements_text(case jsonb_typeof(answer) when 'array' then answer else jsonb_build_array(answer) end) option
    where question = any($2::text[]) group by question, option`, [design?.id ?? "", choices]);
  return Object.fromEntries(rows.map(r => [r.key, r.answers]));
}

/** The changes nobody has published yet, in the order that counts. drafts.ts adds them. */
export const draftOf = (db: Sql, design: string): Promise<Made[]> =>
  db.query<Made>("select edit, by, at from app.draft_edits where design = $1 and not published order by id", [design]);

/** What the draft of something that was never published stands on. Its first changes bring all the rest. */
export const EMPTY: Record<Doc["kind"], Doc> = {
  form: { kind: "form", title: "", about: "robot", pages: [] },
  page: { kind: "page", title: "", about: "team", items: [] },
  look: { kind: "look" } as LookDoc,
};
/** What the changes of a draft stand on. */
export const baseOf = async (db: Sql, design: DesignRow): Promise<Doc> => (await versionsOf(db, design)).at(-1)?.doc ?? EMPTY[design.kind];

/** Reserves the name. The new one stands behind all others. */
export async function addDesign(tx: Sql, id: string, slug: string, kind: Doc["kind"]): Promise<string> {
  const [added] = await tx.query(`
    insert into app.designs (id, slug, kind, position) select $1, $2, $3, coalesce(max(position), 0) + 1 from app.designs
    on conflict (slug) do nothing returning id`, [id, slug, kind]);
  return added ? id : refuse(409, "Somebody else made " + slug + " at the same moment. Try again.");
}

/** "Pit scouting" becomes pit_scouting, or pit_scouting_2 when that is taken. */
export async function freeSlug(tx: Sql, title: string): Promise<string> {
  const plain = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 30) || "form";
  const taken = new Set((await tx.query("select slug from app.designs")).map(d => d.slug));
  let slug = plain;
  for (let n = 2; taken.has(slug); n++) slug = plain + "_" + n;
  return slug;
}

/** For the Setup screen: everything there is, also what no phone offers and what was never published. */
export async function designList(db: Sql): Promise<Status["designs"]> {
  const rows = await db.query(`
    select d.id, d.slug, d.kind, d.put_away or d.live is null as "isAway", d.live is not null as "isLive", shown.doc, shown.number, shown.by, shown.at,
      (select count(distinct (v.number, v.at)) from app.design_versions v where v.design = d.id) as versions,
      d.live is not null and exists (select from app.design_versions v where v.design = d.id and v.at > shown.at) as "hasNewer"
    from app.designs d left join lateral (
      select doc, number, by, at from app.design_versions where design = d.id order by id is not distinct from d.live desc, at desc limit 1
    ) shown on true order by d.position, d.slug`, []);
  const edits = await db.query<{ design: string; edit: Sent }>("select design, edit from app.draft_edits where not published order by id", []);
  const asked = await allAsked(db);
  return rows.map(({ id, slug, kind, isAway, isLive, doc, number, by, at, versions, hasNewer }) => {
    const mine = edits.filter(({ design }) => design === id).map(({ edit }) => edit), draft = replay(doc ?? EMPTY[kind as Doc["kind"]], mine);
    const changes = mine.length ? changesOf(doc, draft, asked, {}).length : 0;
    return { slug, kind, title: titleOf(doc ?? draft), live: isLive ? { number, by, at } : null, versions, hasNewer, isAway, changes };
  });
}

/** Takes a form or a result screen off the phones or puts it back, also one that came back from a phone and was never live here. False when there is none. */
export async function putAway(db: Sql, slug: string, isAway: boolean): Promise<boolean> {
  const rows = await db.query(`
    update app.designs d set put_away = $2,
      live = coalesce(live, (select id from app.design_versions where design = d.id order by at desc limit 1))
    where slug = $1 and kind <> 'look' and exists (select from app.design_versions where design = d.id) returning id`, [slug, isAway]);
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
