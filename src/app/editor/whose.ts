// What a draft would change, and whose work that is. Nobody publishes or throws away what somebody else has done without reading so.
import type { DesignFile, Made } from "../../shared/api.ts";
import type { Change } from "../../shared/changes.ts";
import { replay, type Sent } from "../../shared/draft.ts";
import { previewIn, type Preview } from "../../shared/preview.ts";
import { canonical, count, list, sentence } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import { ago } from "../common/times.ts";

export interface Work extends Preview {
  doc: Doc; // the draft, with everything that is in it
  theirs: number; // so many of the changes would not be there without somebody else
  who: string; // "Priya and Mia", or empty
  lastAt: string; // when one of them has changed something last
}

/** The draft with what the server has not confirmed yet. That was changed on this device, so it is the work of whoever reads it. */
export const withWaiting = (file: DesignFile, waiting: Sent[], me: string): DesignFile =>
  ({ ...file, edits: [...file.edits, ...waiting.map((edit): Made => ({ edit, by: me, at: "" }))] });

/** me is the name of the admin who reads it. */
export function workIn(file: DesignFile, me: string): Work {
  const { edits } = file, docWith = (made: Made[]) => replay(file.doc, made.map(({ edit }) => edit));
  const doc = docWith(edits), all = previewIn(file, doc), others = edits.filter(({ by }) => by !== me);
  const mine = new Set(previewIn(file, docWith(edits.filter(({ by }) => by === me))).changes.map(canonical));
  return {
    ...all, doc, theirs: all.changes.filter(change => !mine.has(canonical(change))).length,
    who: list([...new Set(others.map(({ by }) => by))]), lastAt: others.at(-1)?.at ?? "",
  };
}

/** Whose work it is, in a sentence. isFirst: nothing is live yet, so nobody can count what has changed. */
export function whoseWork({ changes: { length }, theirs, who, lastAt }: Work, isFirst: boolean, now: number): string {
  const when = ago(lastAt, now);
  if (!who || !length) return "";
  if (!theirs || isFirst) return who + " worked on it too, the last time " + when + ".";
  const which = theirs < length ? theirs + " of " + length + " changes " + (theirs > 1 ? "are" : "is") : "All of this is";
  return which + " by " + who + ", the last one " + when + ".";
}

/** What scouts read when nobody writes a note: "Added Climb. Teleop cycles is now Teleop fuel. Now required: Climb. And 2 more changes." */
export function noteFrom({ changes }: Work): string {
  const inWords = ({ what, about }: Change) => (about.includes(" is now ") ? about : what + (what.includes(" ") ? ": " : " ") + about);
  const more = changes.length > 3 ? ["And " + count(changes.length - 3, "more change")] : [];
  return [...changes.slice(0, 3).map(inWords), ...more].map(sentence).join(" ");
}
