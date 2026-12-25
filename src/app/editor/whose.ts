// What a draft would change, and whose work that is. Nobody publishes or throws away what somebody else has done without reading so.
import type { DesignFile, Made } from "../../shared/api.ts";
import { replay } from "../../shared/draft.ts";
import { previewOf, type Preview } from "../../shared/preview.ts";
import { canonical, list } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";

export interface Work extends Preview {
  doc: Doc; // the draft, with everything that is in it
  theirs: number; // so many of the changes would not be there without somebody else
  who: string; // "Priya and Mia", or empty
  lastAt: string; // when one of them has changed something last
}

/** me is the name of the admin who reads it. */
export function workIn({ doc: before, base, versions, asked, saved, edits }: DesignFile, me: string): Work {
  const docWith = (made: Made[]) => replay(before, made.map(({ edit }) => edit));
  const lookAt = (doc: Doc) => previewOf(doc, versions.length ? before : null, base !== null, asked, saved);
  const doc = docWith(edits), all = lookAt(doc), others = edits.filter(({ by }) => by !== me);
  const mine = new Set(lookAt(docWith(edits.filter(({ by }) => by === me))).changes.map(canonical));
  return {
    ...all, doc, theirs: all.changes.filter(change => !mine.has(canonical(change))).length,
    who: list([...new Set(others.map(({ by }) => by))]), lastAt: others.at(-1)?.at ?? "",
  };
}
