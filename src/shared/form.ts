// Rules about forms: which questions are in one, how a report starts, does an answer fit. What stops a form from going live is in check.ts.
import { widgets } from "../widgets/index.ts";
import type { Effect, Setting } from "../widgets/widget.ts";
import { isEmpty, isNA, kinds, type Given } from "./answers.ts";
import type { Answer, Answers, Asked, Doc, FormDoc, FormPage, Item, Kind, Version } from "./types.ts";

export const itemsOf = (doc: FormDoc): Item[] => doc.pages.flatMap(p => p.items);
export const kindOf = (item: Item): Kind | null => widgets.get(item.type)?.kind ?? null;
export const questionsOf = (doc: FormDoc): Item[] => itemsOf(doc).filter(i => kindOf(i) !== null);
/** What can be set about an item of this type. Nothing when this app does not know it. */
export const settingsList = (type: string): Setting[] => widgets.get(type)?.settings ?? [];
/** The settings of an item, all of them or those with one effect. A form leaves out what nobody touched, and then the start value counts. */
export function settingsOf({ type, set }: Item, effect?: Effect): Record<string, any> {
  const those = settingsList(type).filter(s => !effect || s.effect === effect);
  return Object.fromEntries(those.map(s => [s.id, set[s.id] ?? s.start]));
}
/**
 * What people call it. A tile without words of its own has those of the question it shows, also after those have changed.
 * ids: a ranking has one for each alliance, and a tile may know it by either.
 */
export function nameOf({ label, type, set }: Item, asked: { id: string; ids?: string[]; label: string }[]): string {
  const widget = widgets.get(type), shows = widget?.settings.find(setting => setting.is === "question" && set[setting.id]);
  const question = shows && asked.find(({ id, ids = [id] }) => ids.includes(set[shows.id]))?.label;
  return label.trim() || (question && (widget?.title?.(question) ?? question)) || widget?.name || type;
}
/** Widget types an app must know to draw this. */
export function needs(doc: Doc): string[] {
  const items = doc.kind === "form" ? itemsOf(doc) : doc.kind === "page" ? doc.items : [];
  return [...new Set(items.map(i => i.type))].sort();
}

/* ---------- filling in ---------- */

const CHECK: FormPage = { id: "check", title: "Check", items: [] };
/** The pages a scout goes through. Big buttons are always followed by a look at the counts, also when the form ends with them. */
export const pagesToFill = ({ pages }: FormDoc): FormPage[] => (pages.at(-1)?.big ? [...pages, CHECK] : pages);

/**
 * The answers of a report that was just started: every question is there, so "not asked" and "left empty" stay different.
 * A robot that scored nothing is a real 0. The scout sees these zeros on the last page before saving.
 */
export function startAnswers(doc: FormDoc): Answers {
  const out: Answers = {};
  for (const page of doc.pages)
    for (const item of page.items) {
      const kind = kindOf(item);
      if (!kind) continue;
      out[item.id] = item.type === "counter" && item.set.untapped !== "No answer" ? 0 : page.big && kind === "yesno" ? false : null;
    }
  return out;
}

/** With all of its settings, also those nobody has changed. A widget never sees another item, neither in its .ts file nor in its drawing. */
export const complete = (item: Item): Item => ({ ...item, set: settingsOf(item) });

/** One answer: null when it is fine, else a sentence. An empty answer is always fine. */
export function checkAnswer(item: Item, v: Answer | undefined): string | null {
  const widget = widgets.get(item.type), whole = complete(item);
  if (!widget?.kind || isEmpty(v)) return null;
  if (isNA(v, widget.kind) && item.set.extra) return null;
  return kinds[widget.kind].ok(v as Given, whole) ?? widget.check?.(v as never, whole) ?? null;
}

/** Answers that do not fit, by question id. They stay in the report and out of the averages. */
export function checkAnswers(doc: FormDoc, answers: Answers): Record<string, string> {
  const known = new Map(questionsOf(doc).map(i => [i.id, i])), out = new Map<string, string>();
  for (const [id, v] of Object.entries(answers)) {
    const item = known.get(id), problem = item ? checkAnswer(item, v) : "This question is not on that version of the form";
    if (problem) out.set(id, problem);
  }
  return Object.fromEntries(out); // a plain object from the start would lose an answer called "__proto__"
}

/** Required questions without an answer. The app asks about them once and never blocks a save. */
export const missing = (doc: FormDoc, answers: Answers): Item[] => questionsOf(doc).filter(i => i.required && isEmpty(answers[i.id]));

/* ---------- names that stay ---------- */

/** Every question ever published, oldest first. Versions must be given in the order they were published. */
export function askedIn(versions: Version<FormDoc>[]): Asked[] {
  const rows = new Map<string, Asked>();
  for (const v of versions) {
    const now = new Map(questionsOf(v.doc).map(i => [i.id, i]));
    for (const row of rows.values()) if (now.has(row.id)) row.until = null; else row.until ??= v.number - 1;
    for (const item of now.values()) {
      const widget = widgets.get(item.type)!, row = rows.get(item.id), options = [...(item.options ?? [])];
      // What is no longer offered keeps its place behind the one it stood behind, because a table sorts by it.
      for (const [n, old] of (row?.options ?? []).entries())
        if (!options.some(({ id }) => id === old.id)) options.splice(options.findIndex(({ id }) => id === row!.options[n - 1]?.id) + 1, 0, old);
      rows.set(item.id, {
        id: item.id, type: item.type, kind: widget.kind!, column: row?.column ?? item.column ?? item.id,
        label: item.label, extra: item.set.extra || row?.extra || "", words: settingsOf(item, "words"),
        options,
        fixed: row?.fixed ?? settingsOf(item, "fixed"), since: row?.since ?? v.number, until: null,
      });
    }
  }
  return [...rows.values()];
}

/** Names that already mean something in the tables. */
const RESERVED = [
  "report", "report_id", "event", "match", "team", "alliance", "seat", "scout", "outcome", "form", "form_version", "saved_at",
  "received_at", "not_tapped",
];
/** "Auto cycles" becomes auto_cycles, and "Équipe" equipe. */
export const slug = (label: string, otherwise = "question") => label.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
  .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(?=[0-9])/, "q").slice(0, 40).replace(/_+$/, "") || otherwise;

/** Gives every new question its permanent column name. PostgreSQL cuts names at 63 characters, so they are kept much shorter. */
export function nameColumns(doc: FormDoc, asked: Asked[]): FormDoc {
  const taken = new Set([...RESERVED, ...asked.flatMap(a => [a.column, a.column + "_extra"])]), old = new Map(asked.map(a => [a.id, a.column]));
  const isTaken = (column: string) => taken.has(column) || taken.has(column + "_extra");
  const name = (item: Item): Item => {
    if (kindOf(item) === null) return item;
    let column = old.get(item.id);
    if (!column) {
      const given = slug(item.column || item.label);
      // A question that was copied in the file still has the column of the other one. Its own words make a better name than a number.
      const base = isTaken(given) ? slug(item.label) : given;
      column = base;
      for (let n = 2; isTaken(column); n++) column = base + "_" + n;
      taken.add(column).add(column + "_extra");
    }
    return { ...item, column };
  };
  return { ...doc, pages: doc.pages.map(p => ({ ...p, items: p.items.map(name) })) };
}
