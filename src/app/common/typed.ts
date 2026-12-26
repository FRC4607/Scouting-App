// Reads what people type or paste for a team, for an event, for a match and for a number.

/** Off-season robots are called 9980B, and nobody types the space or the small letter on purpose. */
export const teamFrom = (typed: string): string => typed.replace(/\s+/g, "").toUpperCase();

const EVENT = /(?<![a-z0-9])\d{4}[a-z][a-z0-9]{1,15}(?![a-z0-9])/; // the server knows them by the same pattern, see tba.ts
/** "2027ilch", also out of the whole address of an event. Null when there is none in it. */
export const eventKeyIn = (typed: string): string | null => EVENT.exec(typed.toLowerCase())?.[0] ?? null;

/* ---------- matches, the way back from matchName() in src/shared/schedule.ts ---------- */

/** The words people use for a level. Without one they mean a qualification match. */
const LEVELS = new Map([
  ["", "qm"], ["q", "qm"], ["qm", "qm"], ["qual", "qm"], ["qualification", "qm"], ["match", "qm"], ["p", "p"], ["practice", "p"],
  ["e", "ef"], ["ef", "ef"], ["eighthfinal", "ef"], ["qf", "qf"], ["quarterfinal", "qf"],
  ["sf", "sf"], ["semifinal", "sf"], ["playoff", "sf"], ["f", "f"], ["final", "f"],
]);

/** "SF", 3 and 2 are "sf3m2". Null when no match is called that. */
export function keyOf(word: string, number: number, game: number | null): string | null {
  const level = LEVELS.get(word.toLowerCase());
  if (!level || !number) return null;
  if (level === "p" || level === "qm") return game ? null : level + number;
  if (level === "f" && !game) return "f1m" + number; // "Final 2" is the second game of the only final
  return level + number + "m" + (game ?? 1);
}

/** "14" and "Q14" are "qm14", "SF3" is "sf3m1", "SF3-2" is "sf3m2" and "F2" is "f1m2". Null when it is not a match. */
export function matchKey(typed: string): string | null {
  const plain = typed.toLowerCase().replace(/\s+/g, "");
  const [all, word = "", number, game] = /^([a-z]*)([1-9]\d{0,2})(?:(?:-|m|,game)([1-9]\d?))?$/.exec(plain) ?? [];
  return all ? keyOf(word, Number(number), game ? Number(game) : null) : null;
}

/* ---------- numbers ---------- */

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)$/; // 12, 2.5, -3 and .5
const THOUSANDS = /^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/; // 1,200
const STARTED = /^[-+]?[.,]?$/; // what a number can begin with

/**
 * A comma is a point for people whose phone has no other key, except between thousands. Null while there is only the start of a number.
 * "About 20" stays what it is, so that whoever looks at it can still see what was meant.
 */
export function numberFrom(typed: string): number | string | null {
  const words = typed.trim();
  if (STARTED.test(words)) return null;
  const plain = THOUSANDS.test(words) ? words.replaceAll(",", "") : words.replace(",", ".");
  return NUMBER.test(plain) ? Number(plain) : words;
}
