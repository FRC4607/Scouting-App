// What a widget says about itself. One widget is two files with the name of its type: the .ts file says what it is and what can be set,
// the .vue file draws it. The .ts files never import Vue, because the server reads them too.
import type { AnswerOf, Item, Kind } from "../shared/types.ts";

/**
 * What changing a setting does to reports that are already saved.
 * look: changes screens only. new: counts from the next report on.
 * words: Setup asks "Is it still the same question?" before a publish. fixed: locked once published.
 * Every setting must have one. Without it the code does not compile, so nobody can forget it.
 */
export type Effect = "look" | "new" | "words" | "fixed";

/** One line in the settings panel. The panel, the start values and the server check are all made from this list. */
export type Setting = { id: string; label: string; help?: string; effect: Effect } & (
  | { is: "number"; start: number | null; min?: number; max?: number }
  | { is: "text"; start: string }
  | { is: "yesno"; start: boolean }
  | { is: "pick"; start: string; from: string[] }
);

export interface Widget<K extends Kind | null = Kind | null> {
  type: string; // stored in forms, so it never changes
  name: string; // in the Add menu
  hint: string; // one line under the name
  icon: string; // a name from src/app/style/icons.ts
  kind: K; // what it stores; null for headings and notes
  minWidth: number; // px; the layout wraps before it gets narrower. 156 lets two fit on a 360 px phone
  big?: boolean; // may stand on a page with big buttons
  line?: boolean; // label and control share one line when there is room
  options?: boolean; // has a list of options
  settings: Setting[];
  /** A typical answer. Every publish is tried with it first. item has all settings here, and in check too, also those nobody has changed. */
  sample?(item: Item): K extends Kind ? AnswerOf[K] : never;
  /** Only for rules beyond the kind's own check. A sentence for the scout, or null. */
  check?(answer: K extends Kind ? AnswerOf[K] : never, item: Item): string | null;
}

export const defineWidget = <const K extends Kind | null>(widget: Widget<K>): Widget<K> => widget;
