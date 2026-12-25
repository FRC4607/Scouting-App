// Forms that are hard to print, and an event to fill them in with. Teams are made up.
import type { EventInfo, FormDoc, Item, Option } from "../../../src/shared/types.ts";
import { question } from "../samples.ts";

/** 120 letters, the most a label may have. */
const LONG = "Did the robot drop any game pieces while it was crossing the middle of the field "
  + "in the first fifteen seconds of a match";
const WORDS_80 = LONG.slice(0, 80);
const UNBROKEN = "W".repeat(120); // the widest letter, and nowhere to break

const options = (count: number, id: string, label: string): Option[] =>
  Array.from({ length: count }, (_, n) => ({ id: "o_" + id + "_" + n, label: (n + 1 + " " + label).slice(0, 120) }));

/** One question of every kind, with everything an admin can write as long as it may be. n makes the ids different. */
export const everything = (n: number, label: string, words: string): Item[] => {
  const ask = (type: string, set: Item["set"], more: Partial<Item> = {}): Item =>
    question(type, label, set, { id: "q_" + type + "_" + n, help: label, required: true, ...more });
  return [
    ask("heading", {}), ask("note", {}), ask("counter", { jump: 5 }), ask("counter", { max: 3 }, { id: "q_few_" + n }),
    ask("rating", { low: words, high: words, extra: words }), ask("yesno", {}),
    ask("choice", { many: true, extra: words }, { options: options(12, String(n), label) }),
    ask("number", { unit: words }), ask("text", { lines: true, example: words }),
    ask("text", { lines: false, example: words }, { id: "q_line_" + n }), ask("photo", {}), ask("ranking", { side: n % 2 ? "red" : "blue" }),
  ];
};

const formOf = (title: string, about: FormDoc["about"], ...pages: Item[][]): FormDoc =>
  ({ kind: "form", title, about, pages: pages.map((items, n) => ({ id: "p_" + n, title: "Page " + (n + 1), items })) });

/** Named for what is hard about them. */
export const hard: Record<string, FormDoc> = {
  "long words": formOf("Long words", "robot", everything(1, LONG, WORDS_80)),
  "words without a space": formOf(UNBROKEN, "robot", everything(1, UNBROKEN, UNBROKEN.slice(0, 80))),
  "many pages": formOf("Many pages", "team", everything(1, LONG, WORDS_80), everything(2, "Short", "Few"), everything(3, LONG, WORDS_80),
    everything(4, "Short", "Few"), everything(5, LONG, WORDS_80)),
  "a question higher than a page": formOf("Too high", "match", [
    question("counter", "Before"),
    question("choice", "Where does it start?", { extra: "Not sure" }, { options: options(60, "start", LONG) }),
    question("note", "Read this", {}, { help: Array.from({ length: 60 }, () => LONG).join(". ") }),
    question("counter", "After"),
  ]),
  "headings without end": formOf("Headings", "robot", [
    ...Array.from({ length: 70 }, (_, n) => question("heading", "Heading " + n)), question("yesno", "Last"),
  ]),
};

const NAMES = ["The Bolt Brigade of the Upper Mississippi River Valley and its Friends", "Žluťoučký kůň", "Iron Moose", ""];
/** Some numbers are as wide as they get, and the last two matches have no teams yet. */
export function eventWith(count: number, many = 36): EventInfo {
  const teams = Array.from({ length: many }, (_, n) => ({ number: n % 5 ? String(9971 + n) : 10230 + n + "B", name: NAMES[n % NAMES.length]! }));
  const three = (from: number) => [0, 1, 2].map(n => teams[((from + n) * 5) % teams.length]!.number);
  const played = Array.from({ length: count }, (_, n) => ({ key: "qm" + (n + 1), time: null, red: three(n * 6), blue: three(n * 6 + 3) }));
  const later = ["sf12m2", "f1m3"].map(key => ({ key, time: null, red: [], blue: [] }));
  const day = new Date().toISOString().slice(0, 10);
  return { key: "2027test", name: "Test event", starts: day, ends: day, practice: false, teams, matches: [...played, ...later], updatedAt: null };
}
