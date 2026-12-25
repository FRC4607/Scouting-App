// How wide each question is. A page has 12 columns, and nothing gets narrower than its widget can be.
import type { Item, Width } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";

export const COLUMNS = 12;
export const GAP = 8; // px between two questions
const WIDTHS: Record<Width, number> = { quarter: 3, third: 4, half: 6, full: 12 };

const LOW = 60; // px; big buttons move side by side before they get lower than this
const SLIM = 130; // px; and stop doing so before they get narrower than this

const pxOf = (span: number, room: number) => ((room + GAP) * span) / COLUMNS - GAP;

/** Columns per question: as the form says, or the next wider step when that is too narrow on this screen. */
export function spansOf(items: Item[], room: number): number[] {
  return items.map(item => {
    const least = widgets.get(item.type)?.minWidth ?? 0;
    const fits = (span: number) => span >= WIDTHS[item.width] && pxOf(span, room) >= least;
    return Object.values(WIDTHS).find(fits) ?? COLUMNS;
  });
}

/** Puts spans into rows, the way the browser fills a grid. */
function rowsOf(spans: number[]): number[][] {
  const rows: number[][] = [];
  let left = 0;
  for (const span of spans) {
    if (span > left) {
      rows.push([]);
      left = COLUMNS;
    }
    rows.at(-1)!.push(span);
    left -= span;
  }
  return rows;
}

/** The last button in a row takes what is left, because a hole cannot be tapped. */
function filled(row: number[]): number[] {
  const others = row.slice(0, -1);
  return [...others, COLUMNS - others.reduce((sum, span) => sum + span, 0)];
}

/** Columns per big button. All of them have to fit without scrolling, so where the screen is low they stand side by side. */
export function tileSpansOf(items: Item[], room: number, height: number): number[] {
  const wanted = spansOf(items, room);
  let rows = rowsOf(wanted);
  for (const most of [6, 4, 3]) {
    const high = (height + GAP) / rows.length - GAP;
    if (high >= LOW || pxOf(most, room) < SLIM) break;
    rows = rowsOf(wanted.map(span => Math.min(span, most)));
  }
  return rows.flatMap(filled);
}
