// What a widget says about itself. One widget is two files with the name of its type: the .ts file says what it is and what can be set,
// the .vue file draws it. The .ts files never import Vue, because the server reads them too.
// The parts of a form lie beside this file, and the tiles of result screens in the folder results.
import { WAYS } from "../shared/answers.ts";
import type { AnswerOf, Item, Kind, PageDoc } from "../shared/types.ts";

/**
 * What changing a setting does to reports that are already saved.
 * look: changes screens only. new: counts from the next report on.
 * words: Setup asks "Is it still the same question?" before a publish. fixed: locked once published.
 * Every setting must have one. Without it the code does not compile, so nobody can forget it.
 */
export type Effect = "look" | "new" | "words" | "fixed";

/**
 * One line in the settings panel. The panel, the start values and the server check are all made from this list.
 * notBig: it means nothing on a page with big buttons.
 * says: how its words read beside an answer, such as "5 is Strong". set has all settings of the question. Result screens show the last one
 * of a widget, so the good end stands last. Without it they show nothing.
 */
export type Setting = {
  id: string; label: string; help?: string; effect: Effect; notBig?: boolean; says?: (word: string, set: Item["set"]) => string;
} & (
  // Most of them count something, so 2.5 does not fit. decimals: here it does
  | { is: "number"; start: number | null; min?: number; max?: number; decimals?: true }
  | { is: "text"; start: string }
  | { is: "yesno"; start: boolean }
  | { is: "pick"; start: string; from: string[] }
  // A result tile shows questions of the forms. all: what is shown while none is picked, in words, such as "All comments"
  | { is: "question"; start: null; kinds: Kind[]; all?: string }
  | { is: "questions"; start: null; kinds: Kind[]; all?: string; most: number }
);

export interface Widget<K extends Kind | null = Kind | null> {
  type: string; // stored in forms, so it never changes
  name: string; // in the Add menu
  hint: string; // one line under the name
  icon: string; // a name from src/app/style/icons.ts
  kind: K; // what it stores; null for headings, notes and result tiles
  minWidth: number; // px; the layout wraps before it gets narrower. 156 lets two fit on a 360 px phone
  on: ("form" | PageDoc["about"])[]; // where it can stand: on forms, on screens about one team, on screens about the whole event
  big?: boolean; // may stand on a page with big buttons
  bare?: boolean; // it draws its own label, as a heading does; all others stand in a card below their label
  line?: boolean; // label and control share one line when there is room
  options?: boolean; // has a list of options
  /** What a tile without words of its own is called. Without it that is the question it shows. */
  title?(question: string): string;
  settings: Setting[];
  /** A typical answer. Every publish is tried with it first. item has all settings here, and in check too, also those nobody has changed. */
  sample?(item: Item): K extends Kind ? AnswerOf[K] : never;
  /** Only for rules beyond the kind's own check. A sentence for the scout, or null. */
  check?(answer: K extends Kind ? AnswerOf[K] : never, item: Item): string | null;
}

/** What a tile makes of the numbers of all matches. */
export const HOW = {
  id: "how", label: "Show", help: "Only for numbers. In a ranking 1 is the highest", is: "pick", start: "Average", from: Object.keys(WAYS),
  effect: "look",
} as const satisfies Setting;

export const defineWidget = <const K extends Kind | null>(widget: Widget<K>): Widget<K> => widget;
