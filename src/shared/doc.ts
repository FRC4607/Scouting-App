// Is this a form, a result page or a look at all? What comes from a file can be anything,
// and the rules in check.ts expect that at least the shape is right.
import { clean, isObject } from "./text.ts";
import type { Doc } from "./types.ts";

type Test = (x: unknown) => boolean;
/** One entry for each part. A question mark at the end of the name: it may be missing. A list in brackets: any number of these. */
interface Shape {
  [name: string]: Test | [Shape];
}

const text: Test = x => typeof x === "string";
const number: Test = x => typeof x === "number" && Number.isFinite(x);
const flag: Test = x => typeof x === "boolean";

const ITEM: Shape = {
  "id": text, "type": text, "label": text, "width": text, "set": isObject,
  "help?": text, "required?": flag, "column?": text, "options?": [{ id: text, label: text }],
};
const SHAPES: Record<Doc["kind"], Shape> = {
  form: { kind: text, title: text, about: text, pages: [{ "id": text, "title": text, "big?": flag, "items": [ITEM] }] },
  page: { kind: text, title: text, about: text, items: [ITEM] },
  look: {
    kind: text, app: text, logo: text, preset: text, ground: text, panel: text, ink: text, soft: text, line: text, accent: text,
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

/** The document, or a sentence that says why this is none. */
export function readDoc(x: unknown): Doc | string {
  const kind = isObject(x) ? x.kind : null;
  if (kind !== "form" && kind !== "page" && kind !== "look") return "This is not a form, a result screen or a look";
  const place = misfit(x, SHAPES[kind]);
  return place ? "This part of the file is missing, wrong or unknown: " + place.replace(/, $/, "") : clean(x as unknown as Doc);
}

/** What it is called in the lists of an admin. */
export const titleOf = (doc: Doc): string => (doc.kind === "look" ? "Look" : doc.title);
