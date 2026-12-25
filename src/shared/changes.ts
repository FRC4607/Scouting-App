// What a publish would do, in sentences, and which new words need an answer from a person first.
import type { Effect } from "../widgets/widget.ts";
import { itemsOf, kindOf, settingsOf } from "./form.ts";
import { canonical, count } from "./text.ts";
import type { Asked, FormDoc, FormPage, Item, Option } from "./types.ts";

export interface Change {
  what: string; // "Renamed"
  about: string; // "Driver rank is now Driver skill"
  data: string; // "Same column, with its 74 saved answers."
}

/** New words on something that was published before. Only a person can say whether it still means the same. */
export interface Reworded {
  key: string; // question id, or question id + "/" + option id
  option: string | null;
  was: string;
  now: string;
}

/** Number of saved answers to a question. */
type Saved = (question: string) => number;

/** "3 saved answers", or with a verb "1 saved answer stays" */
const answers = (n: number, verb = "") => count(n, "saved answer") + (verb && " " + verb + (n === 1 ? "s" : ""));
const same = (a: unknown, b: unknown) => canonical(a ?? "") === canonical(b ?? "");
const inBoth = (a: Option[], b: Option[]) => a.filter(o => b.some(x => x.id === o.id)).map(o => o.id).join();

/** "in", "1 Weak, 5 Strong, No defense" */
const ends = (set: Record<string, any>) =>
  [set.unit, set.low && "1 " + set.low, set.high && "5 " + set.high, set.extra].filter(Boolean).join(", ") || "nothing added";

export function reworded(next: FormDoc, asked: Asked[]): Reworded[] {
  const out: Reworded[] = [];
  for (const item of itemsOf(next)) {
    const old = asked.find(a => a.id === item.id);
    if (!old) continue;
    const now = settingsOf(item, "words"), changed = !same(now, old.words);
    if (changed || item.label !== old.label) {
      const more = (words: Record<string, any>) => (changed ? " (" + ends(words) + ")" : "");
      out.push({ key: item.id, option: null, was: old.label + more(old.words), now: item.label + more(now) });
    }
    for (const o of item.options ?? []) {
      const was = old.options.find(x => x.id === o.id);
      if (was && was.label !== o.label) out.push({ key: item.id + "/" + o.id, option: o.id, was: was.label, now: o.label });
    }
  }
  return out;
}

/** Worked out from the two forms, not from a list of edits, so nothing can be forgotten. */
export function changesOf(live: FormDoc | null, next: FormDoc, asked: Asked[], saved: Saved): Change[] {
  if (!live) return [{ what: "First version", about: next.title, data: "Nothing is saved yet." }];
  const out: Change[] = [], add = (what: string, about: string, data: string) => out.push({ what, about, data });
  const before = placed(live), after = placed(next);
  const untapped = (item: Item, was: FormPage, now: FormPage) =>
    kindOf(item) !== "yesno" || !was.big === !now.big ? "Layout only."
    : "In new reports an untapped yes or no " + (now.big ? "counts as No." : "stays empty.");

  if (live.title !== next.title) add("Renamed the form", live.title + " is now " + next.title, "Text only.");
  for (const [id, { item, page }] of after) {
    const old = before.get(id), question = kindOf(item) !== null;
    if (!old) {
      add("Added", item.label, !question ? "Shown on screen. Stores nothing."
        : asked.some(a => a.id === id) ? "Back in the form. Its " + answers(saved(id), "line") + " up again."
        : "A new column, " + item.column + ". Reports saved before this show it as not asked.");
      continue;
    }
    const was = old.item;
    if (was.label !== item.label) add("Renamed", was.label + " is now " + item.label, question ? "Same column, with its " + answers(saved(id)) + "." : "Text only.");
    if (old.page.id !== page.id) add("Moved", item.label + " to " + page.title, untapped(item, old.page, page));
    if (was.width !== item.width) add("Resized", item.label, "Layout only.");
    if (!!was.required !== !!item.required) add(item.required ? "Now required" : "No longer required", item.label, "New reports only. Waiting reports are still accepted.");
    optionChanges(was, item, add, asked.find(a => a.id === id));
    settingChanges(was, item, add, saved(id));
  }
  for (const [id, { item }] of before) {
    if (after.has(id)) continue;
    add("Retired", item.label, kindOf(item) !== null ? "No longer asked. Its " + answers(saved(id), "stay") + " in the data." : "Taken off the page.");
  }
  for (const page of next.pages) {
    const old = live.pages.find(p => p.id === page.id);
    if (!old) { add("New page", page.title, "Layout only."); continue; }
    if (old.title !== page.title) add("Renamed page", old.title + " is now " + page.title, "Layout only.");
    if (!old.big !== !page.big) add("Big buttons", (page.big ? "On for " : "Off for ") + page.title, page.items.map(i => untapped(i, old, page)).find(t => t !== "Layout only.") ?? "Layout only.");
  }
  for (const page of live.pages) if (!next.pages.some(p => p.id === page.id)) add("Removed page", page.title, "Layout only.");
  if (order(live, next) !== order(next, live)) add("Reordered", "Questions", "Layout only.");
  return out;
}

const placed = (doc: FormDoc) => new Map(doc.pages.flatMap(page => page.items.map(item => [item.id, { item, page }] as const)));

/** The questions and pages both forms have, in the order of the first one. */
const order = (doc: FormDoc, other: FormDoc) =>
  doc.pages.filter(p => other.pages.some(x => x.id === p.id))
    .map(p => p.id + ":" + p.items.filter(i => other.pages.find(x => x.id === p.id)!.items.some(x => x.id === i.id)).map(i => i.id).join()).join("|");

type Add = (what: string, about: string, data: string) => void;

function optionChanges(was: Item, now: Item, add: Add, old: Asked | undefined) {
  const a = was.options ?? [], b = now.options ?? [];
  for (const o of b) {
    const x = a.find(y => y.id === o.id);
    if (!x) add("New option", o.label + " in " + now.label, old?.options.some(y => y.id === o.id) ? "Its old answers line up again." : "Old answers are not affected.");
    else if (x.label !== o.label) add("Renamed option", x.label + " is now " + o.label + " in " + now.label, "Old answers follow the new name.");
  }
  for (const o of a) if (!b.some(x => x.id === o.id)) add("Retired option", o.label + " in " + now.label, "No longer offered. Old answers keep it.");
  if (inBoth(a, b) !== inBoth(b, a)) add("Reordered options", now.label, "Old answers are not affected.");
}

function settingChanges(was: Item, now: Item, add: Add, n: number) {
  const changed = (effect: Effect) => !same(settingsOf(was, effect), settingsOf(now, effect));
  if (changed("words")) add("Changed words", now.label + " (" + ends(now.set) + ")", "Same column, with its " + answers(n) + ".");
  if (changed("new")) add("Changed settings", now.label, "New reports only.");
  if (changed("look") || (was.help ?? "") !== (now.help ?? "")) add("Changed how it looks", now.label, "Screens only.");
}
