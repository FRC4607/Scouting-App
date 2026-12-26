// How saving is going, in words for somebody who has never had to think about it.
import { count, list } from "../../shared/text.ts";

interface Saving {
  changes: number; // what a publish would do, compared with the live version
  isFirst: boolean; // there is no live version, so there is nothing to compare it with
  waiting: number; // changes that the server has not confirmed yet
  isKept: boolean; // they are stored on this device, for the case that somebody closes the window
  isOnline: boolean;
  trouble: string; // the sentence of the server when it does not take them
  refused: number; // so many of them were no good, so they are gone again
  others: string[]; // who else has changed something in the last minutes
}

/** One short line while all is well, and whole sentences when somebody has to know more. */
export function savingInWords({ changes, isFirst, waiting, isKept, isOnline, trouble, refused, others }: Saving): string {
  const said: string[] = [], isStuck = !isOnline || trouble !== "", some = isFirst || !changes ? "" : count(changes, "change");
  if (!isOnline) said.push("No signal"); else if (trouble) said.push(trouble.replace(/\.$/, ""));
  if (refused) said.push(count(refused, "change") + " could not be saved and " + (refused === 1 ? "was" : "were") + " taken back");
  if (!waiting) said.push(!changes ? "Nothing to publish" : some ? some + " saved, not published" : "Saved, not published");
  else if (!isStuck) said.push(some ? some + ", saving" : "Saving");
  else said.push(count(waiting, "change is", "changes are") + " only " + (isKept ? "on this device" : "in this window"));
  if (waiting && isStuck && !isKept) said.push("This device cannot store " + (waiting === 1 ? "it" : "them") + ", so keep the window open");
  else if (waiting && !isOnline) said.push(waiting === 1 ? "It is sent by itself" : "They are sent by themselves");
  if (others.length) said.push(list(others) + (others.length === 1 ? " is" : " are") + " working on it too");
  return said.join(". ") + (said.length > 1 ? "." : "");
}
