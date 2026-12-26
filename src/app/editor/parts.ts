// What the buttons of the editor make: new parts, and the changes that put them in their place. Everything new gets an id of its own.
import { checkSetting, MOST_BIG } from "../../shared/check.ts";
import { anew, partIn, type Edit, type Place } from "../../shared/draft.ts";
import { shownOn, type Question } from "../../shared/results.ts";
import { newId } from "../../shared/text.ts";
import type { About, Asked, Doc, FormDoc, FormPage, Item, Option, PageDoc } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import type { Setting } from "../../widgets/widget.ts";

/** What one button does: changes that belong together, and the part that is picked after them. */
export interface Action {
  edits: Edit[];
  id: string;
}

/* ---------- new parts ---------- */

/** It has no words yet, and says so until somebody has typed them. A tile has its name, or the words of the question it shows. */
export function newItem(type: string, doc: Doc, questions: Question[], isBig = false): Item {
  const widget = widgets.get(type)!, isTile = doc.kind === "page", set: Item["set"] = {};
  const shows = widget.settings.find(setting => setting.is === "question" && !setting.all);
  if (isTile && shows?.is === "question") {
    const used = shownOn(doc, questions), fitting = questions.filter(q => q.until === null && shows.kinds.includes(q.kind));
    set[shows.id] = (fitting.find(q => !used.has(q.id)) ?? fitting[0])?.id ?? null;
  }
  return {
    id: newId(isTile ? "t" : "q"), type, label: isTile && !shows && !widget.bare ? widget.name : "",
    width: isBig || widget.minWidth > 200 ? "full" : "half", set, ...(widget.options && { options: [] }),
  };
}
/** What stands on the canvas and in the empty box as long as nobody has typed a label. */
export const placeholderOf = ({ type }: Item): string => "New " + (widgets.get(type)?.name ?? type).toLowerCase();
export const newPage = (title = ""): FormPage => ({ id: newId("p"), title, items: [] });
export const newOption = (label: string): Option => ({ id: newId("o"), label });

const REPORTS: Record<About, string> = { robot: "One robot in a match", team: "One team in the pits", match: "A whole match" };
const SCREENS: Record<PageDoc["about"], string> = { team: "One team", event: "All teams" };
/** What a form and a result screen can be about. After the first publish nobody can change it any more. */
export const ABOUT = { form: { asks: "One report is about", answers: REPORTS }, page: { asks: "It shows", answers: SCREENS } };
/** It begins with one page, because a question needs a place to stand. */
export const newForm = (title: string, about: About): FormDoc => ({ kind: "form", title, about, pages: [newPage(title)] });
export const newScreen = (title: string, about: PageDoc["about"]): PageDoc => ({ kind: "page", title, about, items: [] });

/* ---------- where things can stand ---------- */

/** What the panel calls a page, also while it has no name yet. */
export const pageName = ({ pages }: FormDoc, page: FormPage): string => page.title.trim() || "Page " + (pages.indexOf(page) + 1);
/** The page of a form with this id, else its first one. */
export const pageOf = (doc: FormDoc, id: string | null): FormPage | undefined => doc.pages.find(page => page.id === id) ?? doc.pages[0];

/** A page with big buttons takes counters and yes or no, eight at most. */
export const canTake = (page: FormPage, types: string[]): boolean =>
  !page.big || (page.items.length + types.length <= MOST_BIG && types.every(type => widgets.get(type)?.big));

/** Why this page cannot have big buttons. Empty when it can. */
export function whyNotBig({ items }: FormPage): string {
  const isMixed = items.some(({ type }) => !widgets.get(type)?.big);
  if (isMixed) return "Big buttons are only for counters and yes or no. Move everything else to another page first.";
  return items.length <= MOST_BIG ? "" : "Only " + MOST_BIG + " big buttons fit on a phone, and this page has " + items.length + " questions.";
}

/** Below the picked item, or at the end of the open page. */
export function placeFor(doc: Doc, below: string | null, page: string): Place {
  const found = below ? partIn(doc, below) : null;
  if (found) return { home: found.home, after: found.part.id };
  const items = doc.kind === "form" ? pageOf(doc, page)?.items ?? [] : doc.kind === "page" ? doc.items : [];
  return { home: doc.kind === "form" ? page : "", after: items.at(-1)?.id ?? null };
}

/* ---------- changes ---------- */

export const add = (value: Item | FormPage | Option, place: Place): Action => ({ edits: [{ do: "add", value, ...place }], id: value.id });

/** One place up or down in its list. Nothing when it stands at the end already. */
export function moveBy(doc: Doc, id: string, by: 1 | -1): Edit[] {
  const { parts, at, home } = partIn(doc, id) ?? { parts: [], at: 0, home: "" };
  if (!parts[at + by]) return [];
  return [{ do: "move", part: id, home, after: (by > 0 ? parts[at + 1] : parts[at - 2])?.id ?? null }];
}
export const toPage = (page: FormPage, id: string): Edit[] => [{ do: "move", part: id, home: page.id, after: page.items.at(-1)?.id ?? null }];

/** Puts value in the place of a part, and takes the part itself off. */
function instead(doc: Doc, id: string, value: Item | Option): Action {
  const { home } = partIn(doc, id)!;
  return { edits: [{ do: "add", value, home, after: id }, { do: "remove", part: id }], id: value.id };
}
export function copy(doc: Doc, id: string): Action {
  const { part, home } = partIn(doc, id)!, value = anew(part as Item);
  return add(value.label ? { ...value, label: value.label + " copy" } : value, { home, after: id });
}
/**
 * The same words as a new question. The old one is retired with its answers. For a setting that is locked, and for new words that mean
 * something else now. It does the same for an option.
 */
export const startAnew = (doc: Doc, id: string): Action => instead(doc, id, anew(partIn(doc, id)!.part as Item | Option));
/** The answers of the old type cannot turn into another one, so this is a new question as well. What both widgets can be told stays. */
export function changeType(doc: Doc, id: string, type: string, questions: Question[]): Action {
  const old = partIn(doc, id)!.part as Item, { width, help, required } = old;
  const fresh = newItem(type, doc, questions), { bare, settings } = widgets.get(type)!;
  const isKnown = ({ id, is }: Setting) => widgets.get(old.type)!.settings.some(setting => setting.id === id && setting.is === is);
  for (const setting of settings) {
    const value = old.set[setting.id] ?? null;
    if (value !== null && isKnown(setting) && !checkSetting(setting, value, questions)) fresh.set[setting.id] = value;
  }
  // The words of a tile are about the question it shows. Above another one they would be wrong.
  const hasSame = settings.some(({ id, is }) => is === "question" && fresh.set[id] && fresh.set[id] === old.set[id]);
  const label = ((doc.kind === "form" || bare || hasSame) && old.label) || fresh.label;
  return instead(doc, id, { ...fresh, label, width, ...(help && { help }), ...(required && { required }) });
}
/** A tile shows another question. Its own words go in the same step. With all questions at once it needs a name of its own. */
export const showQuestion = ({ id, type }: Item, setting: string, question: string | null): Edit[] => [
  { do: "set", part: id, key: "set." + setting, to: question },
  { do: "set", part: id, key: "label", to: question ? "" : widgets.get(type)!.name },
];

/** Where an option goes: one that was offered before back to its place, because tables sort by this list, and a new one to the end. */
export function placeIn({ id, options = [] }: Item, option: Option, asked: Asked[]): Place {
  const all = asked.find(q => q.id === id)?.options ?? [], at = all.findIndex(old => old.id === option.id);
  const before = at < 0 ? options.at(-1) : all.slice(0, at).findLast(old => options.some(one => one.id === old.id));
  return { home: id, after: before?.id ?? null };
}
/** Options that reports may still hold and the question does not offer any more. */
export const optionsGone = ({ id, options = [] }: Item, asked: Asked[]): Option[] =>
  (asked.find(q => q.id === id)?.options ?? []).filter(old => !options.some(option => option.id === old.id));
/** Somebody types an option. When it was offered before under the same words it is that one again, so its old answers line up. */
export const optionFrom = (label: string, gone: Option[]): Option =>
  gone.find(old => old.label.trim().toLowerCase() === label.toLowerCase()) ?? newOption(label);

/** The page that would take the questions of a page that is removed: the one before it. null when they do not fit there. */
export function heirOf(doc: FormDoc, id: string): FormPage | null {
  const at = doc.pages.findIndex(page => page.id === id), next = doc.pages[at - 1] ?? doc.pages[at + 1];
  return next && canTake(next, doc.pages[at]!.items.map(({ type }) => type)) ? next : null;
}
/** With an heir its questions move there, else they are taken off as well. */
export function removePage(doc: FormDoc, id: string, heir: FormPage | null): Edit[] {
  const items = doc.pages.find(page => page.id === id)!.items, last = heir?.items.at(-1)?.id ?? null;
  const each = items.map(({ id }, n): Edit => (heir ? { do: "move", part: id, home: heir.id, after: items[n - 1]?.id ?? last } : { do: "remove", part: id }));
  return [...each, { do: "remove", part: id }];
}

/** Questions that the form once had and the draft has not. They come back with their old id, so their answers line up again. */
export const missingFrom = (doc: FormDoc, known: Item[]): Item[] => known.filter(({ id }) => !partIn(doc, id));
/** Onto the open page, or onto the first one that can take it. */
export function bringBack(doc: FormDoc, item: Item, page: string): Action {
  const open = pageOf(doc, page)!, home = canTake(open, [item.type]) ? open : doc.pages.find(one => canTake(one, [item.type])) ?? open;
  return add(item, { home: home.id, after: home.items.at(-1)?.id ?? null });
}
