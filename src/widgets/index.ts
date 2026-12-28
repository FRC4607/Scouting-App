// The list of widgets, in the order of the Add menu. A new one needs its two files, and here an import and its name.
import type { Widget } from "./widget.ts";
import choice from "./choice.ts";
import counter from "./counter.ts";
import heading from "./heading.ts";
import note from "./note.ts";
import number from "./number.ts";
import photo from "./photo.ts";
import ranking from "./ranking.ts";
import rating from "./rating.ts";
import text from "./text.ts";
import yesno from "./yesno.ts";
import bars from "./results/bars.ts";
import comments from "./results/comments.ts";
import coverage from "./results/coverage.ts";
import gallery from "./results/gallery.ts";
import missing from "./results/missing.ts";
import phones from "./results/phones.ts";
import picklist from "./results/picklist.ts";
import planner from "./results/planner.ts";
import rest from "./results/rest.ts";
import stat from "./results/stat.ts";
import table from "./results/table.ts";
import trend from "./results/trend.ts";

const all = [
  counter, rating, yesno, choice, number, text, photo, ranking,
  stat, trend, bars, table, picklist, planner, comments, gallery, rest, coverage, missing, phones,
  heading, note,
];

export const widgets: ReadonlyMap<string, Widget> = new Map(all.map(w => [w.type, w as unknown as Widget]));
