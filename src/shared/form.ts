// Rules about forms: which questions are in one, is it fit to publish, does an answer fit.
import { widgets } from "../widgets/index.ts";
import type { Effect } from "../widgets/widget.ts";
import { isEmpty, isNA, kinds, type Given } from "./answers.ts";
import type { Answer, Answers, Asked, Doc, FormDoc, FormPage, Item, Kind, Version } from "./types.ts";

const MOST_BIG = 8; // big buttons that fit on a phone without scrolling
const MOST_EVER = 700; // questions one form may ask over the years: a table has room for 1600 columns, and a question can need two

export const itemsOf = (doc: FormDoc): Item[] => doc.pages.flatMap(p => p.items);
export const kindOf = (item: Item): Kind | null => widgets.get(item.type)?.kind ?? null;
export const questionsOf = (doc: FormDoc): Item[] => itemsOf(doc).filter(i => kindOf(i) !== null);
/** The settings of an item, all of them or those with one effect. A form leaves out what nobody touched, and then the start value counts. */
export function settingsOf(item: Item, effect?: Effect): Record<string, any> {
  const those = (widgets.get(item.type)?.settings ?? []).filter(s => !effect || s.effect === effect);
  return Object.fromEntries(those.map(s => [s.id, item.set[s.id] ?? s.start]));
}
/** Widget types an app must know to draw this. */
export function needs(doc: Doc): string[] {
  const items = doc.kind === "form" ? itemsOf(doc) : doc.kind === "page" ? doc.items : [];
  return [...new Set(items.map(i => i.type))].sort();
}

/* ---------- filling in ---------- */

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

/* ---------- publishing ---------- */

/** Every question ever published, oldest first. Versions must be given in the order they were published. */
export function askedIn(versions: Version<FormDoc>[]): Asked[] {
  const rows = new Map<string, Asked>();
  for (const v of versions) {
    const now = new Map(questionsOf(v.doc).map(i => [i.id, i]));
    for (const row of rows.values()) if (now.has(row.id)) row.until = null; else row.until ??= v.number - 1;
    for (const item of now.values()) {
      const widget = widgets.get(item.type)!, row = rows.get(item.id), old = row?.options ?? [];
      rows.set(item.id, {
        id: item.id, type: item.type, kind: widget.kind!, column: row?.column ?? item.column ?? item.id,
        label: item.label, extra: item.set.extra || row?.extra || "", words: settingsOf(item, "words"),
        options: [...old.map(o => item.options?.find(x => x.id === o.id) ?? o), ...(item.options ?? []).filter(o => !old.some(x => x.id === o.id))],
        fixed: row?.fixed ?? settingsOf(item, "fixed"), since: row?.since ?? v.number, until: null,
      });
    }
  }
  return [...rows.values()];
}

/** Names that already mean something in the tables. */
const RESERVED = ["report", "report_id", "event", "match", "team", "alliance", "seat", "scout", "outcome", "form", "form_version", "saved_at", "received_at", "not_tapped"];
const slug = (label: string) => label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(?=[0-9])/, "q").slice(0, 40).replace(/_+$/, "") || "question";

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

const ID = /^[a-z][a-z0-9_-]{2,60}$/i;
/** "constructor" and the like: every object has something under these names, so an answer nobody gave would seem to be there. */
const inEveryObject = new Set(Object.getOwnPropertyNames(Object.prototype));

/** Everything that stops a publish, in sentences. Empty means the form can go live. */
export function checkDoc(doc: FormDoc, asked: Asked[], about: FormDoc["about"] | null = null): string[] {
  const out: string[] = [], ids = new Set<string>();
  const fresh = (id: unknown, what: string, example: string) => {
    if (typeof id !== "string" || !ID.test(id) || inEveryObject.has(id)) out.push(what + " has no proper id");
    else if (ids.has(id))
      out.push(what + " uses the same id as something else on this form. What is copied needs an id of its own, for example " + example);
    else ids.add(id);
  };
  if (!doc.title?.trim()) out.push("The form has no title");
  if (!["robot", "team", "match"].includes(doc.about)) out.push("The form does not say what a report is about");
  if (about && doc.about !== about) out.push("What a report is about cannot change after the first publish. Make a new form instead.");
  if (!doc.pages?.length) out.push("The form has no page");
  for (const page of doc.pages ?? []) {
    fresh(page.id, "Page " + (page.title || "without a name"), "p_" + slug(page.title));
    if (!page.title?.trim()) out.push("A page has no name");
    if (page.big) out.push(...checkBig(page));
    for (const item of page.items) out.push(...checkItem(item, fresh, asked.find(a => a.id === item.id)));
  }
  const questions = doc.pages ? questionsOf(doc) : [];
  if (doc.pages?.length && !questions.length) out.push("The form asks nothing");
  if (new Set([...asked, ...questions].map(q => q.id)).size > MOST_EVER)
    out.push("This form has asked more than " + MOST_EVER + " different questions over time. Start a new form instead.");
  return out;
}

function checkBig(page: FormPage): string[] {
  const out = page.items.filter(i => !widgets.get(i.type)?.big).map(i => i.label + " cannot stand on " + page.title + ", because that page has big buttons");
  if (page.items.length > MOST_BIG) out.push(page.title + " has " + page.items.length + " big buttons. Only " + MOST_BIG + " fit on a phone.");
  return out;
}

function checkItem(item: Item, fresh: (id: unknown, what: string, example: string) => void, old: Asked | undefined): string[] {
  const widget = widgets.get(item.type), out: string[] = [], name = item.label?.trim() || "A question without a label";
  fresh(item.id, name, "q_" + slug(item.label));
  if (!widget) return [...out, name + " uses the widget " + item.type + ", which this app does not know"];
  if (!item.label?.trim()) out.push("A " + widget.name.toLowerCase() + " has no label");
  else if (item.label.length > 120) out.push(name.slice(0, 40) + "… is too long. Use the help text for the rest.");
  if (!["full", "half", "third", "quarter"].includes(item.width)) out.push(name + " has no width");
  for (const s of widget.settings) {
    const v = item.set?.[s.id] ?? null, bad = (why: string) => out.push(name + ": " + s.label + " " + why);
    if (v !== null) {
      if (s.is === "number" && (typeof v !== "number" || !Number.isFinite(v))) bad("must be a number");
      else if (s.is === "number" && ((s.min ?? v) > v || (s.max ?? v) < v)) bad("must be " + (s.min ?? "") + (s.max == null ? " or more" : " to " + s.max));
      else if (s.is === "text" && (typeof v !== "string" || v.length > 80)) bad("must be a short text");
      else if (s.is === "yesno" && typeof v !== "boolean") bad("must be on or off");
      else if (s.is === "pick" && !s.from.includes(v)) bad("must be " + s.from.join(" or "));
    }
    if (old && s.effect === "fixed" && (v ?? s.start) !== old.fixed[s.id]) bad("cannot change any more, because reports may already use it. Start a new question instead.");
  }
  for (const id of Object.keys(item.set ?? {})) if (!widget.settings.some(s => s.id === id)) out.push(name + " has a setting nobody knows: " + id);
  if (old && old.type !== item.type) out.push(name + " cannot turn from " + old.type + " into " + item.type + ". Start a new question instead.");
  if (widget.options) {
    const words = (item.options ?? []).map(o => o.label?.trim().toLowerCase() ?? "");
    for (const o of item.options ?? []) fresh(o.id, name + ": option " + (o.label || "without a name"), "o_" + slug(o.label));
    if (words.length < 2) out.push(name + " needs at least two options");
    if (words.includes("")) out.push(name + " has an option without a name");
    if (new Set(words).size < words.length) out.push(name + " has the same option twice");
  }
  if (!out.length && widget.kind) {
    const problem = checkAnswer(item, widget.sample!(complete(item)) as Answer);
    if (problem) out.push(name + " would refuse a normal answer: " + problem);
  }
  return out;
}
