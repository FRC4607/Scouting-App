// Is this a form, a result page or a look at all? What comes from a file can be anything,
// and the rules in check.ts expect that at least the shape is right.
import type { Edit } from "./draft.ts";
import { clean, isObject } from "./text.ts";
import type { Doc, Item } from "./types.ts";

type Test = (x: unknown) => boolean;
/** One entry for each part. A question mark at the end of the name: it may be missing. A list in brackets: any number of these. */
interface Shape {
  [name: string]: Test | [Shape];
}

// Far more than the boxes of the editor take. What is too long for them is said by check.ts, and this only keeps out what nobody has typed.
const text: Test = x => typeof x === "string" && x.length <= 2000;
const picture: Test = x => typeof x === "string" && x.length <= 200_000;
const number: Test = x => typeof x === "number" && Number.isFinite(x);
const flag: Test = x => typeof x === "boolean";
/** What a setting can hold. The words about it are put together from that, and with anything else no admin could open Setup or the editor. */
const setting: Test = x => x === null || text(x) || number(x) || flag(x) || (Array.isArray(x) && x.every(text));
/** None is called "constructor", "prototype", "__proto__" or the like. */
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
const settings: Test = x => isObject(x) && Object.entries(x).every(([name, value]) => !(name in Object.prototype) && !FORBIDDEN.has(name) && setting(value));

const ITEM: Shape = {
  "id": text, "type": text, "label": text, "width": text, "set": settings,
  "help?": text, "required?": flag, "column?": text, "options?": [{ id: text, label: text }],
};
const SHAPES: Record<Doc["kind"], Shape> = {
  form: { kind: text, title: text, about: text, pages: [{ "id": text, "title": text, "big?": flag, "items": [ITEM] }] },
  page: { kind: text, title: text, about: text, items: [ITEM] },
  look: {
    kind: text, app: text, logo: picture, preset: text, ground: text, panel: text, ink: text, soft: text, line: text, accent: text,
    radius: number, size: text, edge: number,
  },
};

/** The first place that does not fit, such as "pages 1, items 3, label", or null. */
function misfit(x: unknown, shape: Shape, at = ""): string | null {
  if (!isObject(x)) return at || "everything";
  const strange = Object.keys(x).find(key => !Object.hasOwn(shape, key) && !Object.hasOwn(shape, key + "?"));
  if (strange) return at + strange;
  for (const [name, rule] of Object.entries(shape)) {
    const key = name.replace("?", ""), value = x[key];
    if (value === undefined && name.endsWith("?")) continue;
    if (typeof rule === "function") {
      if (!rule(value)) return at + key;
      continue;
    }
    if (!Array.isArray(value)) return at + key;
    for (const [n, one] of value.entries()) {
      const bad = misfit(one, rule[0], at + key + " " + (n + 1) + ", ");
      if (bad) return bad;
    }
  }
  return null;
}

const MOST = 600; // pages, questions and options together, more than twice as many as in the longest form anybody has made

/** The document, or a sentence that says why this is none. */
export function readDoc(x: unknown): Doc | string {
  const kind = isObject(x) ? x.kind : null;
  if (kind !== "form" && kind !== "page" && kind !== "look") return "This is not a form, a result screen or a look";
  const place = misfit(x, SHAPES[kind]);
  if (place) return "This part of the file is missing, wrong or unknown: " + place.replace(/, $/, "");
  const doc = clean(x as unknown as Doc), pages = doc.kind === "form" ? doc.pages : [];
  const items = doc.kind === "page" ? doc.items : pages.flatMap(page => page.items);
  const parts = pages.length + items.length + items.flatMap(({ options = [] }) => options).length;
  return parts > MOST ? "This has " + parts + " pages, questions and options, and more than " + MOST + " do not work" : doc;
}

/** False for a change that brings what no setting can hold, or tries to touch prototype keys. */
export const isSound = (edit: Edit): boolean => {
  if (edit.do === "set") {
    if (edit.key in Object.prototype || FORBIDDEN.has(edit.key)) return false;
    return !edit.key.startsWith("set.") || settings({ [edit.key.slice(4)]: edit.to });
  }
  return edit.do !== "add" || settings((edit.value as Item | null)?.set ?? {});
};

/** What it is called in the lists of an admin. */
export const titleOf = (doc: Doc): string => (doc.kind === "look" ? "Look" : doc.title);
