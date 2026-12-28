// A draft: the live version with a list of small changes on top. Nobody ever sends a whole form, so two admins can work on it at once.
// Every change names its parts by their ids. So it still fits after somebody else has moved, renamed or added something.
import { isSound } from "./doc.ts";
import { canonical, newId } from "./text.ts";
import type { Asked, Doc, FormPage, Item, Option } from "./types.ts";

type Part = FormPage | Item | Option;

/**
 * home: where the part stands. The id of a page for a question, of a question for an option, and "" for what stands in the document itself:
 * the pages of a form and the tiles of a result screen. after: the part before it, null for the first place.
 */
export interface Spot {
  home: string;
  after: string | null;
}
export type Edit =
  | { do: "set"; part: string; key: string; to: unknown } // part "" is the document. null takes the value away. Settings are called "set.max"
  | ({ do: "add"; value: Part } & Spot)
  | ({ do: "move"; part: string } & Spot)
  | { do: "remove"; part: string };

/** On its way and on the server. The id is random. What is sent twice counts once. */
export type Sent = Edit & { id: string };

/**
 * A change that does not count, so no draft shows it. The first publish locks what something is about and the settings that saved answers
 * depend on, and a change to them can still arrive after it, hours later from a device without signal. asked and isPublished are those of
 * the form or the screen it belongs to.
 */
export function isVoid(edit: Edit, asked: Asked[], isPublished: boolean): boolean {
  if (!isSound(edit)) return true;
  if (edit.do !== "set") return false;
  if (!edit.part) return isPublished && edit.key === "about";
  return edit.key.startsWith("set.") && Object.hasOwn(asked.find(({ id }) => id === edit.part)?.fixed ?? {}, edit.key.slice(4));
}

/* ---------- where things stand ---------- */

type Level = "page" | "item" | "option";
interface List {
  home: string;
  level: Level;
  parts: Part[];
}

const levelOf = (part: Part): Level => ("items" in part ? "page" : "type" in part ? "item" : "option");

function listsOf(doc: Doc): List[] {
  if (doc.kind === "look") return [];
  const pages: List[] = doc.kind === "form" ? [{ home: "", level: "page", parts: doc.pages }] : [];
  const items: List[] = doc.kind === "form" ? doc.pages.map(page => ({ home: page.id, level: "item", parts: page.items }))
    : [{ home: "", level: "item", parts: doc.items }];
  const options = (items.flatMap(list => list.parts) as Item[]).filter(item => item.options)
    .map((item): List => ({ home: item.id, level: "option", parts: item.options! }));
  return [...pages, ...items, ...options];
}

/** A part with the list it stands in, its number there, and the part before it. */
export function partIn(doc: Doc, id: string) {
  for (const list of listsOf(doc)) {
    const at = list.parts.findIndex(part => part.id === id);
    if (at >= 0) return { ...list, at, part: list.parts[at]!, after: list.parts[at - 1]?.id ?? null };
  }
  return null;
}

/* ---------- making a change ---------- */

/** The document with all changes on top, in their order. */
export function replay(base: Doc, edits: readonly Edit[]): Doc {
  const doc = structuredClone(base);
  for (const edit of edits) change(doc, structuredClone(edit));
  return doc;
}

/** Changes doc itself. A change to something that is not there any more does nothing, and so does one that has been made already. */
function change(doc: Doc, edit: Edit): void {
  if (edit.do === "set") return set(doc, edit.part, edit.key, edit.to);
  if (edit.do === "add") {
    if (!partIn(doc, edit.value.id)) put(doc, edit.value, edit);
    return;
  }
  const found = partIn(doc, edit.part);
  if (!found) return;
  const { parts, at, part, level, home } = found;
  if (edit.do === "remove") {
    if (level !== "page" || makeRoom(parts as FormPage[], at)) parts.splice(at, 1);
  } else if (edit.after !== part.id && (level !== "option" || edit.home === home)) {
    parts.splice(at, 1);
    put(doc, part, edit);
  }
}

/** What parts are made of, and what never changes. Also blocks prototype keys so an edit can never poison Object.prototype lookup. */
const FIXED = new Set(["id", "kind", "type", "pages", "items", "options", "set", "__proto__", "constructor", "prototype"]);

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

function set(doc: Doc, id: string, key: string, to: unknown): void {
  const part = id ? partIn(doc, id)?.part : doc, inside = key.startsWith("set."), name = inside ? key.slice(4) : key;
  const target = (inside ? (part as Item | undefined)?.set : part) as Record<string, unknown> | undefined;
  if (!target || name in Object.prototype || FORBIDDEN.has(name) || (!inside && FIXED.has(name))) return;
  if (to === null) delete target[name];
  else target[name] = to;
}

/** When somebody has taken the page away meanwhile, a question goes to the end of the last page. An option without its question is gone as well. */
function put(doc: Doc, part: Part, { home, after }: Spot): void {
  const level = levelOf(part), lists = listsOf(doc).filter(list => list.level === level), own = lists.find(list => list.home === home);
  const { parts } = own ?? (level === "item" ? lists.at(-1) : undefined) ?? {};
  if (!parts) return;
  const before = own ? parts.findIndex(({ id }) => id === after) : -1;
  parts.splice(own && after === null ? 0 : before < 0 ? parts.length : before + 1, 0, part);
}

/** Questions that somebody has put on a page which goes away now stay on the page before it. */
function makeRoom(pages: FormPage[], at: number): boolean {
  const next = pages[at - 1] ?? pages[at + 1];
  next?.items.push(...pages[at]!.items);
  return next !== undefined; // a form always has a page
}

/* ---------- from one document to another ---------- */

/** A page comes without its questions, because those are parts of their own. */
const alone = (part: Part): Part => ("items" in part ? { ...part, items: [] } : part);
const bare = (part: Part): Part => ("options" in part && part.options ? { ...part, options: [] } : alone(part));
const valuesOf = (x: object): [string, unknown][] => Object.entries(x).filter(([key]) => !FIXED.has(key));

/**
 * The changes that make to out of from: to go back to an earlier version, for a file, or to throw all changes away.
 * They are changes like all others, so what somebody else adds at the same time stays.
 */
export function editsTo(from: Doc, to: Doc): Edit[] {
  const edits: Edit[] = [];
  let now = from;
  const make = (edit: Edit) => {
    edits.push(edit);
    now = replay(now, [edit]);
  };
  // First everything gets its place, page by page. What has turned into something else is a new part, although its id is the same.
  for (const { home, parts } of listsOf(to)) for (const [n, part] of parts.entries()) {
    const after = parts[n - 1]?.id ?? null, here = partIn(now, part.id);
    const hasOptions = "options" in part && Boolean(part.options), hadOptions = here && "options" in here.part && Boolean(here.part.options);
    const isSame = here && here.level === levelOf(part) && (here.part as Item).type === (part as Item).type && hasOptions === hadOptions;
    if (here && !isSame) make({ do: "remove", part: part.id });
    if (!isSame) make({ do: "add", value: bare(part), home, after });
    else if (here.home !== home || here.after !== after) make({ do: "move", part: part.id, home, after });
  }
  for (const { parts } of listsOf(now).toReversed()) for (const { id } of parts) if (!partIn(to, id)) make({ do: "remove", part: id });
  // Then what it says.
  for (const id of ["", ...listsOf(to).flatMap(({ parts }) => parts.map(part => part.id))]) {
    const was = id ? partIn(now, id)?.part : now, will = id ? partIn(to, id)?.part : to;
    if (!was || !will) continue;
    const compare = (inside: string, a: object, b: object) => {
      const old = Object.fromEntries(valuesOf(a)), next = Object.fromEntries(valuesOf(b));
      for (const key of new Set([...Object.keys(old), ...Object.keys(next)]))
        if (canonical(old[key] ?? null) !== canonical(next[key] ?? null)) make({ do: "set", part: id, key: inside + key, to: next[key] ?? null });
    };
    compare("", was, will);
    compare("set.", (was as Item).set ?? {}, (will as Item).set ?? {});
  }
  return edits;
}

/* ---------- taking it back ---------- */

/**
 * The changes that take this one back. doc is what it was made on. Undo makes them like any others,
 * so it never takes away what somebody else has done since.
 */
export function opposite(doc: Doc, edit: Edit): Edit[] {
  if (edit.do === "add") return partIn(doc, edit.value.id) ? [] : [{ do: "remove", part: edit.value.id }];
  const found = edit.part ? partIn(doc, edit.part) : null;
  if (edit.do === "set") {
    const part = (edit.part ? found?.part : doc) as Record<string, any> | undefined, { key } = edit;
    return part ? [{ ...edit, to: structuredClone((key.startsWith("set.") ? part.set?.[key.slice(4)] : part[key]) ?? null) }] : [];
  }
  if (!found) return [];
  const { part, home, after, level } = found;
  if (edit.do === "move") return [{ do: "move", part: part.id, home, after }];
  const back: Edit = { do: "add", value: structuredClone(alone(part)), home, after };
  if (level !== "page") return [back];
  // What stood on the page is on another one now, and comes back from there.
  return [back, ...(part as FormPage).items.map(({ id }, n, all): Edit => ({ do: "move", part: id, home: part.id, after: all[n - 1]?.id ?? null }))];
}

/* ---------- copies ---------- */

const PREFIX: Record<Level, string> = { page: "p", item: "q", option: "o" };

/**
 * The same with new ids for everything in it. An id belongs to one question for ever, because answers hang on it: a copy that kept the ids
 * would take all numbers of the original with it on the result screens. The column goes too, unless it is a whole form with a table of its own.
 */
export function anew<P extends Part>(part: P, keepColumn = false): P {
  const id = newId(PREFIX[levelOf(part)]);
  if ("items" in part) return { ...part, id, items: part.items.map(item => anew(item, keepColumn)) };
  if (!("type" in part)) return { ...part, id };
  const { column, options, ...rest } = part as Item;
  return { ...rest, id, ...(keepColumn && column && { column }), ...(options && { options: options.map(option => anew(option)) }) } as P;
}
export function anewDoc<D extends Doc>(doc: D): D {
  if (doc.kind === "form") return { ...doc, pages: doc.pages.map(page => anew(page, true)) };
  return doc.kind === "page" ? { ...doc, items: doc.items.map(item => anew(item)) } : doc;
}
