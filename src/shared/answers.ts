// What each kind of answer may be, how it reads in a table, and which columns it gets.
import { NA, type Answer, type Asked, type Item, type Kind, type Ranking } from "./types.ts";

export type Given = NonNullable<Answer>;

interface KindRules {
  /** null when the answer fits, else a sentence a scout can act on. NA never gets here. */
  ok(v: Given, item: Item): string | null;
  /** The answer in today's words. */
  show(v: Given, q: Asked): string;
  /** Several reports on one robot in one match become one answer, so that match counts once. */
  join(all: Given[]): Given;
  type: "numeric" | "boolean" | "text"; // of its column in the tables for outside tools
}

const PHOTO = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string");

export const kinds: Record<Kind, KindRules> = {
  number: {
    ok: v => (typeof v === "number" && Number.isFinite(v) ? null : "Must be a number"),
    show: v => String(v),
    join: all => mean(all as number[]),
    type: "numeric",
  },
  yesno: {
    ok: v => (typeof v === "boolean" ? null : "Must be yes or no"),
    show: v => (v ? "Yes" : "No"),
    join: all => all.some(Boolean),
    type: "boolean",
  },
  choice: {
    ok(v, item) {
      const has = (id: string) => item.options?.some(o => o.id === id) ?? false;
      if (item.set.many) return isList(v) && v.every(has) ? null : "Pick from the list";
      return typeof v === "string" && has(v) ? null : "Pick one from the list";
    },
    show: (v, q) => (Array.isArray(v) ? v : [v as string]).map(id => q.options.find(o => o.id === id)?.label ?? "Unknown option").join("; "),
    join(all) { // when two scouts disagree, both words stand there
      const picked = [...new Set((all as (string | string[])[]).flat())];
      return picked.length > 1 || all.some(Array.isArray) ? picked : picked[0]!;
    },
    type: "text",
  },
  text: {
    ok: v => (typeof v !== "string" ? "Must be text" : v.length > 4000 ? "Is too long" : null),
    show: v => v as string,
    join: all => all.join(" / "),
    type: "text",
  },
  photos: {
    ok: v => (isList(v) && v.every(id => PHOTO.test(id)) ? null : "The list of photos is damaged"),
    show: v => (v as string[]).join(" "),
    join: all => (all as string[][]).flat(),
    type: "text",
  },
  ranking: {
    ok(v) {
      const fits = typeof v === "object" && !Array.isArray(v)
        && Object.values(v).every(p => p && typeof p === "object" && [1, 2, 3, null].includes(p.place) && [true, undefined].includes(p.out));
      return fits ? null : "Give every robot a place";
    },
    show: v => Object.entries(v as Ranking)
      .sort(([, a], [, b]) => (a.place ?? 9) - (b.place ?? 9))
      .map(([team, p]) => (p.place ?? "?") + ": " + team + (p.out ? " (out)" : ""))
      .join("; "),
    join: all => all[0]!,
    type: "text",
  },
};

/* ---------- several numbers ---------- */

const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;
function median(all: number[]): number {
  const inOrder = all.toSorted((a, b) => a - b), half = inOrder.length / 2;
  return mean(inOrder.slice(Math.ceil(half) - 1, Math.floor(half) + 1));
}
/** What a result tile can make of the numbers of all matches, which come in the order of the matches. The words are stored in the tile. */
export const WAYS: Record<string, (all: number[]) => number> = {
  "Average": mean,
  "Median": median,
  "Last 3": all => mean(all.slice(-3)),
  "Highest": all => Math.max(...all),
  "Lowest": all => Math.min(...all),
};

/* ---------- one answer ---------- */

/** NA only means something where a widget can have the extra button. A scout may well type "na" into a text box. */
export const isNA = (v: Answer | undefined, kind: Kind) => v === NA && (kind === "number" || kind === "choice");

/** Asked, but nothing in it. */
export const isEmpty = (v: Answer | undefined) =>
  v === undefined || v === null || v === "" || (typeof v === "object" && Object.keys(v).length === 0);

/** One cell in words. Not asked, no answer, the extra button and a real value never look the same. */
export function cell(v: Answer | undefined, q: Asked): string {
  if (v === undefined) return "not asked";
  if (isEmpty(v)) return "no answer";
  return isNA(v, q.kind) ? q.extra || "No answer possible" : kinds[q.kind].show(v as Given, q);
}
