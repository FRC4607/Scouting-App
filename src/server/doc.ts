// Is this a form, a result page or a look at all? What comes from a file can be anything,
// and the rules in src/shared/form.ts expect that at least the shape is right.
import { checkDoc } from "../shared/form.ts";
import { clean } from "../shared/text.ts";
import type { Asked, Doc, LookDoc, PageDoc } from "../shared/types.ts";
import { isObject } from "./read.ts";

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
  if (kind !== "form" && kind !== "page" && kind !== "look") return "This is not a form, a page or a look";
  const place = misfit(x, SHAPES[kind]);
  return place ? "This part of the file is missing, wrong or unknown: " + place.replace(/, $/, "") : clean(x as unknown as Doc);
}

/** Everything that stops a publish, in sentences. before is the version it follows. */
export function checkAny(doc: Doc, asked: Asked[], before: Doc | null): string[] {
  if (before && before.kind !== doc.kind)
    return ["A " + before.kind + " cannot turn into a " + doc.kind + ". Give it a short name of its own."];
  if (doc.kind === "form") return checkDoc(doc, asked, before?.kind === "form" ? before.about : null);
  return doc.kind === "page" ? checkPage(doc) : checkLook(doc);
}

function checkPage(doc: PageDoc): string[] {
  const out: string[] = [], ids = doc.items.map(item => item.id);
  if (!doc.title.trim()) out.push("The page has no title");
  if (!["team", "teams", "match", "event"].includes(doc.about)) out.push("The page does not say what it shows");
  if (ids.some(id => !/^[a-z][a-z0-9_-]{2,60}$/i.test(id))) out.push("A part of the page has no proper id");
  if (new Set(ids).size < ids.length) out.push("Two parts of the page have the same id");
  return out;
}

const PICTURE = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[a-z0-9+/=]+$/i;

function checkLook(doc: LookDoc): string[] {
  const out: string[] = [];
  if (!doc.app.trim() || doc.app.length > 40) out.push("The name of the app must have 1 to 40 letters");
  for (const part of ["ground", "panel", "ink", "soft", "line", "accent"] as const)
    if (!/^#[0-9a-f]{6}$/i.test(doc[part])) out.push("The color " + part + " must look like #f2b45f");
  if (doc.logo && !PICTURE.test(doc.logo)) out.push("The logo must be a PNG, JPEG, WebP or SVG picture");
  if (doc.logo.length > 200_000) out.push("The logo is too large. Use one under 150 KB.");
  if (doc.radius < 0 || doc.radius > 40) out.push("The corners must be 0 to 40 px round");
  if (doc.edge < 0 || doc.edge > 8) out.push("The lines must be 0 to 8 px wide");
  if (!["normal", "large"].includes(doc.size)) out.push("The size of the text must be normal or large");
  return out;
}

export const titleOf = (doc: Doc): string => (doc.kind === "look" ? doc.app : doc.title);
