// What a publish would do, in sentences, and which new words need an answer from a person first.
import type { Effect } from "../widgets/widget.ts";
import { itemsOf, kindOf, nameOf, settingsOf } from "./form.ts";
import { canonical, count } from "./text.ts";
import type { Asked, Doc, FormDoc, FormPage, Item, LookDoc, Option, PageDoc } from "./types.ts";

export interface Change {
  what: string; // "Renamed"
  about: string; // "Driver rank is now Driver skill"
  data: string; // "Same column, with its 74 saved answers."
  retired?: string; // id of a question that is no longer asked, because a result screen may still show it
}

/** New words on something that was published before. Only a person can say whether it still means the same. */
export interface Reworded {
  key: string; // question id, or question id + "/" + option id
  option: boolean;
  was: string;
  now: string;
  answers: number; // so many saved ones hang on it
}

/** Number of saved answers, by question id or by "question/option". */
type Saved = Readonly<Record<string, number>>;

/** "3 saved answers", or with a verb "1 saved answer stays" */
const answers = (n: number, verb = "") => count(n, "saved answer") + (verb && " " + verb + (n === 1 ? "s" : ""));
const same = (a: unknown, b: unknown) => canonical(a ?? "") === canonical(b ?? "");
type WithId = Pick<Option, "id">;
/** What both lists have, in the order of the first one. */
const inBoth = (a: WithId[], b: WithId[]) => a.filter(o => b.some(x => x.id === o.id)).map(o => o.id).join();

/** "in", "1 Weak, 5 Strong, No defense" */
const ends = (set: Record<string, any>) =>
  [set.unit, set.low && "1 " + set.low, set.high && "5 " + set.high, set.extra].filter(Boolean).join(", ") || "nothing added";

export function reworded(next: FormDoc, asked: Asked[], saved: Saved = {}): Reworded[] {
  const out: Reworded[] = [];
  for (const item of itemsOf(next)) {
    const old = asked.find(a => a.id === item.id);
    if (!old) continue;
    const now = settingsOf(item, "words"), changed = !same(now, old.words);
    if (changed || item.label !== old.label) {
      const more = (words: Record<string, any>) => (changed ? " (" + ends(words) + ")" : "");
      out.push({ key: item.id, option: false, was: old.label + more(old.words), now: item.label + more(now), answers: saved[item.id] ?? 0 });
    }
    for (const o of item.options ?? []) {
      const was = old.options.find(x => x.id === o.id), key = item.id + "/" + o.id;
      if (was && was.label !== o.label) out.push({ key, option: true, was: was.label, now: o.label, answers: saved[key] ?? 0 });
    }
  }
  return out;
}

/**
 * Worked out from the two documents, not from a list of edits, so nothing can be forgotten. live is of the same kind, or null.
 * asked: for a result screen the questions of all forms.
 */
export function changesOf(live: Doc | null, next: Doc, asked: Asked[], saved: Saved): Change[] {
  if (next.kind === "form") return formChanges(live as FormDoc | null, next, asked, saved);
  return (next.kind === "page" ? pageChanges(live as PageDoc | null, next, asked) : lookChanges(live as LookDoc | null, next))
    .map(([what, about]) => ({ what, about, data: "Screens only." }));
}

/* ---------- result screens and the look ---------- */

type Line = [what: string, about: string];

function pageChanges(live: PageDoc | null, next: PageDoc, asked: Asked[]): Line[] {
  if (!live) return [["First version", next.title]];
  const out: Line[] = live.title === next.title ? [] : [["Renamed the screen", live.title + " is now " + next.title]];
  for (const item of next.items) {
    const was = live.items.find(({ id }) => id === item.id), name = nameOf(item, asked);
    if (!was) { out.push(["Added", name]); continue; }
    if (nameOf(was, asked) !== name) out.push(["Renamed", nameOf(was, asked) + " is now " + name]);
    if (was.width !== item.width) out.push(["Resized", name]);
    if (!same(settingsOf(was), settingsOf(item)) || (was.help ?? "") !== (item.help ?? "")) out.push(["Changed settings", name]);
  }
  for (const item of live.items) if (!next.items.some(({ id }) => id === item.id)) out.push(["Removed", nameOf(item, asked)]);
  if (inBoth(live.items, next.items) !== inBoth(next.items, live.items)) out.push(["Reordered", "Tiles"]);
  return out;
}

const PARTS: Partial<Record<keyof LookDoc, string>> = {
  ground: "Background", panel: "Color of the cards", ink: "Color of the text", soft: "Color of small text", line: "Color of the lines",
  accent: "Button color", radius: "Corners", size: "Text size", edge: "Lines",
};
function lookChanges(live: LookDoc | null, next: LookDoc): Line[] {
  if (!live) return [["First version", next.app]];
  const out: Line[] = [];
  if (live.app !== next.app) out.push(["Renamed the app", live.app + " is now " + next.app]);
  if (live.logo !== next.logo) out.push([next.logo ? "New logo" : "Removed the logo", next.app]);
  for (const [part, words] of Object.entries(PARTS)) if (live[part as keyof LookDoc] !== next[part as keyof LookDoc]) out.push(["Changed", words]);
  return out;
}

/* ---------- forms ---------- */

function formChanges(live: FormDoc | null, next: FormDoc, asked: Asked[], saved: Saved): Change[] {
  if (!live) return [{ what: "First version", about: next.title, data: "It has no answers yet." }];
  const out: Change[] = [], add = (what: string, about: string, data: string) => out.push({ what, about, data });
  const kept = (id: string, verb = "") => answers(saved[id] ?? 0, verb);
  const before = placed(live), after = placed(next);
  const untapped = (item: Item, was: FormPage, now: FormPage) =>
    kindOf(item) !== "yesno" || !was.big === !now.big ? "Layout only."
    : "In new reports an untapped yes or no " + (now.big ? "counts as No." : "stays empty.");

  if (live.title !== next.title) add("Renamed the form", live.title + " is now " + next.title, "Text only.");
  for (const [id, { item, page }] of after) {
    const old = before.get(id), question = kindOf(item) !== null;
    if (!old) {
      add("Added", item.label, !question ? "Shown on screen. Stores nothing."
        : asked.some(a => a.id === id) ? "Back in the form. Its " + kept(id, "line") + " up again."
        : "A new column, " + item.column + ". Reports saved before this show it as not asked.");
      continue;
    }
    const was = old.item;
    if (was.label !== item.label) add("Renamed", was.label + " is now " + item.label, question ? "Same column, with its " + kept(id) + "." : "Text only.");
    if (old.page.id !== page.id) add("Moved", item.label + " to " + page.title, untapped(item, old.page, page));
    if (was.width !== item.width) add("Resized", item.label, "Layout only.");
    if (!!was.required !== !!item.required) add(item.required ? "Now required" : "No longer required", item.label, "New reports only. Waiting reports are still accepted.");
    optionChanges(was, item, add, asked.find(a => a.id === id));
    settingChanges(was, item, add, kept(id));
  }
  for (const [id, { item }] of before) {
    if (after.has(id)) continue;
    if (kindOf(item) === null) add("Retired", item.label, "Taken off the page.");
    else out.push({ what: "Retired", about: item.label, data: "No longer asked. Its " + kept(id, "stay") + " in the data.", retired: id });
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

function settingChanges(was: Item, now: Item, add: Add, kept: string) {
  const changed = (effect: Effect) => !same(settingsOf(was, effect), settingsOf(now, effect));
  if (changed("words")) add("Changed words", now.label + " (" + ends(now.set) + ")", "Same column, with its " + kept + ".");
  if (changed("new")) add("Changed settings", now.label, "New reports only.");
  if (changed("look") || (was.help ?? "") !== (now.help ?? "")) add("Changed how it looks", now.label, "Screens only.");
}
