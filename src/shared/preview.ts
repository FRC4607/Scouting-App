// What a person has to see before a publish. The editor shows it while somebody works, and the server works it out again.
import { changesOf, reworded, type Change, type Reworded } from "./changes.ts";
import { checkDoc, type Stop } from "./check.ts";
import { nameColumns } from "./form.ts";
import type { DesignFile } from "./api.ts";
import type { Asked, Doc } from "./types.ts";

export interface Preview {
  stops: Stop[]; // empty when it can go live
  asks: Reworded[]; // a person has to say whether it still means the same
  changes: Change[]; // empty when it is the same as the live version
}

/** before is the version it follows: the live one, or the newest when nothing is live. asked and saved are those of DesignFile. */
export function previewOf(next: Doc, before: Doc | null, isLive: boolean, asked: Asked[], saved: Record<string, number>): Preview {
  const doc = next.kind === "form" ? nameColumns(next, asked) : next, isFit = !before || before.kind === doc.kind;
  return {
    stops: checkDoc(doc, asked, before),
    asks: doc.kind === "form" ? reworded(doc, asked, saved) : [],
    changes: isFit ? changesOf(isLive ? before : null, doc, asked, saved) : [],
  };
}
/** The same for the editor, from what the server has given it. */
export const previewIn = ({ doc: before, base, versions, asked, saved }: DesignFile, next: Doc): Preview =>
  previewOf(next, versions.length ? before : null, base !== null, asked, saved);
