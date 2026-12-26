// Everything that keeps a form, a result screen or the look from going live, in sentences. The editor shows it while somebody works,
// and the server checks it again before it publishes.
import { widgets } from "../widgets/index.ts";
import type { Setting, Widget } from "../widgets/widget.ts";
import { contrast, READABLE } from "./contrast.ts";
import { checkAnswer, complete, nameOf, questionsOf, slug } from "./form.ts";
import type { Answer, Asked, Doc, FormDoc, FormPage, Item, LookDoc, PageDoc } from "./types.ts";

export const MOST_BIG = 8; // big buttons that fit on a phone without scrolling
const MOST_EVER = 700; // questions one form may ask over the years: a table has room for 1600 columns, and a question can need two

/** One sentence, and what it is about: the id of a page, a question or a tile, or "" for the document itself. */
export interface Stop {
  part: string;
  says: string;
}
const about = (part: string, all: string[]): Stop[] => all.map(says => ({ part, says }));
/** As long as the boxes in the editor let it be. A file can bring more, and no phone has room for that. */
const tooLong = (what: string, words: string, most: number): string[] => (words.length > most ? [what + " is longer than " + most + " letters"] : []);
const cut = (words: string) => words.slice(0, 40) + "…";

/**
 * Empty when it can go live. before is the version it follows.
 * asked: for a form every question it has ever asked, for a result screen those of all forms, because its tiles show them.
 */
export function checkDoc(doc: Doc, asked: Asked[], before: Doc | null = null): Stop[] {
  if (before && before.kind !== doc.kind)
    return about("", ["A " + NAMES[before.kind] + " cannot turn into a " + NAMES[doc.kind] + ". Give it a short name of its own."]);
  if (doc.kind === "look") return about("", checkLook(doc));
  const isAbout = before && "about" in before ? before.about : null;
  return doc.kind === "form" ? checkForm(doc, asked, isAbout) : checkScreen(doc, asked, isAbout);
}
export const NAMES: Record<Doc["kind"], string> = { form: "form", page: "result screen", look: "look" };

/* ---------- forms ---------- */

function checkForm(doc: FormDoc, asked: Asked[], wasAbout: string | null): Stop[] {
  const whole: string[] = [], out: Stop[] = [], ids = new Set<string>(), questions = questionsOf(doc);
  if (!doc.title.trim()) whole.push("The form has no title");
  whole.push(...tooLong("The title", doc.title, 80));
  if (!["robot", "team", "match"].includes(doc.about)) whole.push("The form does not say what a report is about");
  if (wasAbout && doc.about !== wasAbout) whole.push("What a report is about cannot change after the first publish. Make a new form instead.");
  if (!doc.pages.length) whole.push("The form has no page");
  else if (!questions.length) whole.push("The form asks nothing");
  if (new Set([...asked, ...questions].map(q => q.id)).size > MOST_EVER)
    whole.push("This form has asked more than " + MOST_EVER + " different questions over time. Start a new form instead.");
  for (const page of doc.pages) {
    const says = checkId(page.id, "Page " + (page.title || "without a name"), "p_" + slug(page.title), ids, "form");
    if (!page.title.trim()) says.push("A page has no name");
    says.push(...tooLong("The name of the page " + cut(page.title), page.title, 80));
    out.push(...about(page.id, [...says, ...(page.big ? checkBig(page) : [])]));
    for (const item of page.items) out.push(...about(item.id, checkItem(item, "form", ids, asked)));
  }
  return [...about("", whole), ...out];
}

function checkBig(page: FormPage): string[] {
  const out = page.items.filter(i => !widgets.get(i.type)?.big)
    .map(item => nameOf(item, []) + " cannot stand on " + page.title + ", because that page has big buttons");
  if (page.items.length > MOST_BIG) out.push(page.title + " has " + page.items.length + " big buttons. Only " + MOST_BIG + " fit on a phone.");
  return out;
}

/* ---------- result screens ---------- */

function checkScreen(doc: PageDoc, asked: Asked[], wasAbout: string | null): Stop[] {
  const whole: string[] = [], ids = new Set<string>();
  if (!doc.title.trim()) whole.push("The screen has no title");
  whole.push(...tooLong("The title", doc.title, 80));
  if (!["team", "event"].includes(doc.about)) whole.push("The screen does not say what it shows");
  if (wasAbout && doc.about !== wasAbout) whole.push("What a screen is about cannot change after the first publish. Make a new one instead.");
  return [...about("", whole), ...doc.items.flatMap(item => about(item.id, checkItem(item, doc.about, ids, asked)))];
}

/* ---------- questions and tiles ---------- */

const ID = /^[a-z][a-z0-9_-]{2,60}$/i;
/** "constructor" and the like: every object has something under these names, so an answer nobody gave would seem to be there. */
const inEveryObject = new Set(Object.getOwnPropertyNames(Object.prototype));

/** ids: all that were seen before. what and example are for the sentence. */
function checkId(id: unknown, what: string, example: string, ids: Set<string>, where: "form" | "screen"): string[] {
  if (typeof id !== "string" || !ID.test(id) || inEveryObject.has(id)) return [what + " has no proper id"];
  const isTwice = ids.has(id);
  ids.add(id);
  if (!isTwice) return [];
  return [what + " uses the same id as something else on this " + where + ". What is copied needs an id of its own, for example "
    + example];
}

function checkItem(item: Item, place: "form" | PageDoc["about"], ids: Set<string>, asked: Asked[]): string[] {
  const widget = widgets.get(item.type), where = place === "form" ? "form" : "screen", name = nameOf(item, asked);
  const out = checkId(item.id, name, (place === "form" ? "q_" : "t_") + slug(name), ids, where);
  if (!widget) return [...out, name + " uses the widget " + item.type + ", which this app does not know"];
  if (!widget.on.includes(place)) out.push(name + " cannot stand on " + (place === "form" ? "a form" : "this screen"));
  // A tile that shows a question can leave its own label empty. Then it has the words of the question.
  const hasWords = item.label.trim() || widget.settings.some(s => s.is === "question" && item.set[s.id]);
  if (!hasWords) out.push("A " + widget.name.toLowerCase() + " has no label");
  if (item.label.length > 120) out.push(cut(name) + " is too long. Use the help text for the rest.");
  out.push(...tooLong("The help text of " + name, item.help ?? "", 300));
  if (!["full", "half", "third", "quarter"].includes(item.width)) out.push(name + " has no width");
  const old = place === "form" ? asked.find(a => a.id === item.id) : undefined;
  for (const setting of widget.settings) {
    const problem = checkSetting(setting, item.set[setting.id] ?? null, asked, old);
    if (problem) out.push(name + ": " + setting.label + " " + problem);
  }
  for (const id of Object.keys(item.set)) if (!widget.settings.some(s => s.id === id)) out.push(name + " has a setting nobody knows: " + id);
  if (old && old.type !== item.type) out.push(name + " cannot turn from " + old.type + " into " + item.type + ". Start a new question instead.");
  if (widget.options) out.push(...checkOptions(item, name, ids));
  return out.length ? out : checkSample(item, widget, name);
}

/** What is wrong with the value, to follow the name of the setting. null means that nobody has changed it. The panel of the editor asks it too. */
export function checkSetting(s: Setting, v: unknown, asked: Asked[] = [], old?: Asked): string | null {
  if (old && s.effect === "fixed" && (v ?? s.start) !== old.fixed[s.id])
    return "cannot change any more, because reports may already use it. Start a new question instead.";
  if (v === null) return s.is === "question" && !s.all ? "is not picked yet" : null;
  if (s.is === "number") {
    if (typeof v !== "number" || !Number.isFinite(v)) return "must be a number";
    if (!s.decimals && !Number.isInteger(v)) return "must be a whole number";
    return (s.min ?? v) > v || (s.max ?? v) < v ? "must be " + (s.min ?? "") + (s.max == null ? " or more" : " to " + s.max) : null;
  }
  if (s.is === "text") return typeof v === "string" && v.length <= 80 ? null : "must be a short text";
  if (s.is === "yesno") return typeof v === "boolean" ? null : "must be on or off";
  if (s.is === "pick") return s.from.includes(v as string) ? null : "must be " + s.from.join(" or ");
  const picked = s.is === "questions" ? v : [v];
  if (!Array.isArray(picked)) return "must be a list of questions";
  if (s.is === "questions" && picked.length > s.most) return "can show " + s.most + " at most";
  const unfit = picked.find(id => !asked.some(q => q.id === id && s.kinds.includes(q.kind))), other = asked.find(q => q.id === unfit);
  return unfit === undefined ? null : other ? "cannot show " + other.label : "names a question that no form has";
}

function checkOptions({ options = [] }: Item, name: string, ids: Set<string>): string[] {
  const words = options.map(o => o.label.trim().toLowerCase());
  const out = options.flatMap(o => checkId(o.id, name + ": option " + (o.label || "without a name"), "o_" + slug(o.label), ids, "form"));
  if (words.length < 2) out.push(name + " needs at least two options");
  if (words.includes("")) out.push(name + " has an option without a name");
  if (new Set(words).size < words.length) out.push(name + " has the same option twice");
  out.push(...options.flatMap(o => tooLong(name + ": option " + cut(o.label), o.label, 80)));
  return out;
}

function checkSample(item: Item, widget: Widget, name: string): string[] {
  const problem = widget.kind && checkAnswer(item, widget.sample!(complete(item)) as Answer);
  return problem ? [name + " would refuse a normal answer: " + problem] : [];
}

/* ---------- the look ---------- */

// What each of them begins with, so that nothing else calls itself a picture. No SVG: two thousand letters of it can keep a browser busy
// for minutes, and the logo stands on every screen.
const PICTURE = /^data:image\/(png;base64,iVBORw0KGgo[a-zA-Z0-9+/]{21}|jpeg;base64,\/9j\/|webp;base64,UklGR[a-zA-Z0-9+/]{6}XRUJQ)[a-zA-Z0-9+/]*=*$/;
/** Every phone gets the logo again with every download of the forms, also over a very slow connection. */
export const LARGEST_LOGO = 30_000; // letters, about 22 KB
/** Even so few letters can hold a PNG that fills the memory of a phone. Its width and its height stand at the beginning. */
function isHuge(logo: string): boolean {
  const start = logo.startsWith("data:image/png") ? atob(logo.slice(22, 54)) : "";
  const side = (at: number) => [...start.slice(at, at + 4)].reduce((sum, byte) => sum * 256 + byte.charCodeAt(0), 0);
  return Math.max(side(16), side(20)) > 1024;
}

function checkLook(doc: LookDoc): string[] {
  const out: string[] = [];
  if (!doc.app.trim() || doc.app.length > 40) out.push("The name of the app must have 1 to 40 letters");
  const colors = ["ground", "panel", "ink", "soft", "line", "accent"] as const, odd = colors.filter(part => !/^#[0-9a-f]{6}$/i.test(doc[part]));
  out.push(...odd.map(part => "The color " + part + " must look like #f2b45f"));
  const canRead = [doc.ground, doc.panel].every(color => Math.min(contrast(doc.ink, color), contrast(doc.soft, color)) >= READABLE);
  if (!odd.length && !canRead) out.push("Some words cannot be read on the background or on the cards. Pick one of the three looks again.");
  if (doc.logo && !PICTURE.test(doc.logo)) out.push("The logo must be a PNG, JPEG or WebP picture");
  else if (isHuge(doc.logo)) out.push("The logo is too large. Use one with 1024 px on a side at most.");
  if (doc.logo.length > LARGEST_LOGO) out.push("The logo is too large. Use one under 20 KB.");
  if (doc.radius < 0 || doc.radius > 40) out.push("The corners must be 0 to 40 px round");
  if (doc.edge < 0 || doc.edge > 8) out.push("The lines must be 0 to 8 px wide");
  if (!["normal", "large"].includes(doc.size)) out.push("The size of the text must be normal or large");
  return out;
}
