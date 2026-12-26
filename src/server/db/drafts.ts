// Drafts: changes that somebody made in the editor and nobody has published yet, one row for each. A draft is the version it was begun on
// with these rows on top, see src/shared/draft.ts.
import type { Draft, Made, NewDesign, SendEdits } from "../../shared/api.ts";
import { readDoc, titleOf } from "../../shared/doc.ts";
import { editsTo, isVoid, replay, type Sent } from "../../shared/draft.ts";
import { canonical, newId } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import { refuse } from "../errors.ts";
import { addDesign, baseOf, designBy, draftOf, EMPTY, freeSlug } from "./designs.ts";
import type { Db, Sql } from "./open.ts";

const editsIn = (draft: Made[]) => draft.map(({ edit }) => edit);
/** Changes and letters in one draft. Every look at Setup works through all of them, and people need a tenth. */
const MOST = 5000, LONGEST = 2_000_000;

/** Adds what the server has never had. Everything is checked together, because one change that nobody can read would break every editor. */
export async function addEdits(db: Db, slug: string, { edits, design: id, known: last }: SendEdits, by: string): Promise<Draft> {
  return db.tx(async tx => {
    // Locked, so that all admins get the changes in the same order.
    const design = await designBy(tx, "slug", slug, true);
    if (!design || (id && id !== design.id)) return refuse(404, "This form or screen is not there any more. Somebody has thrown it away.");
    const old = await tx.query("select edit->>'id' as id from app.draft_edits where design = $1 and edit->>'id' = any($2::text[])", [design.id, edits.map(({ id }) => id)]);
    const known = new Set(old.map(({ id }) => id)), fresh = edits.filter(({ id }) => !known.has(id) && known.add(id));
    let draft = await draftOf(tx, design);
    if (fresh.length) {
      const before = editsIn(draft), all = [...before, ...fresh];
      // What a newer release has left here may be unreadable to this one. That is not the fault of this change.
      const base = await baseOf(tx, design), next = docWith(base, all);
      if (!next && docWith(base, before)) refuse(400, "The server could not read this change.");
      if (all.length <= MOST && JSON.stringify(all).length <= LONGEST) await addAll(tx, design.id, fresh.filter(edit => !isVoid(edit, design.asked, design.isPublished)), by);
      // To throw everything away also makes the list longer. But when nothing is left of it, all of it can go.
      else if (canonical(next) === canonical(base)) await dropEdits(tx, design.id, before.map(({ id }) => id));
      else refuse(400, "There are too many changes in this draft. Publish them, or throw all of them away under History.");
      draft = await draftOf(tx, design);
    }
    return { base: design.live, edits: last && draft.at(-1)?.edit.id === last ? null : draft };
  });
}
async function addAll(tx: Sql, design: string, edits: Sent[], by: string): Promise<void> {
  for (const edit of edits) await tx.query("insert into app.draft_edits (design, edit, by) values ($1, $2, $3)", [design, JSON.stringify(edit), by]);
}

/** null when nobody could read what these changes make of it. */
function docWith(base: Doc, edits: Sent[]): Doc | null {
  try {
    const doc = readDoc(replay(base, edits));
    return typeof doc !== "string" && doc.kind === base.kind ? doc : null;
  } catch {
    return null;
  }
}

/** A new form or result screen begins as a draft, and no phone sees it yet. Gives its short name. */
export async function makeDesign(db: Db, { doc }: NewDesign, by: string): Promise<string> {
  const read = readDoc(doc);
  if (typeof read === "string" || read.kind === "look") return refuse(400, typeof read === "string" ? read + "." : "There is only one look.");
  return db.tx(async tx => {
    const slug = await freeSlug(tx, titleOf(read)), id = await addDesign(tx, newId("d"), slug, read.kind);
    await addAll(tx, id, editsTo(EMPTY[read.kind], read).map(edit => ({ ...edit, id: newId("e") })), by);
    return slug;
  });
}

/** False when it was published once: then it can only be taken off the phones. */
export async function throwAway(db: Db, slug: string): Promise<boolean> {
  return db.tx(async tx => {
    const design = await designBy(tx, "slug", slug, true);
    const [version] = await tx.query("select from app.design_versions where design = $1 limit 1", [design?.id ?? ""]);
    if (!design || version) return false;
    await tx.query("delete from app.draft_edits where design = $1", [design.id]);
    await tx.query("delete from app.designs where id = $1", [design.id]);
    return true;
  });
}

/**
 * What was published leaves the draft. What somebody else has changed since stays, and stands on top of the new version.
 * The ids are kept: a laptop that never got the answer may send the same change again days later, and it must not count a second time.
 */
export const dropEdits = (tx: Sql, design: string, ids: string[]) => tx.query(`
  update app.draft_edits set published = true, edit = jsonb_build_object('id', edit->'id')
  where design = $1 and edit->>'id' = any($2::text[])`, [design, ids]);
