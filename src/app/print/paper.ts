// How a form fits on paper: how many sheets stand on one page, and which question stands where.
// It only works with heights that were measured before, so it needs no browser.
// A page always has two columns. A sheet is a quarter of a page (one column), half a page or the whole page (two columns).

export interface Paper {
  name: string;
  size: string; // for the browser
  width: number; // in px, of which 96 are one inch on every printer
  height: number; // a hair less than the paper, because a browser adds an empty page when something is a hair too high
}
export const PAPERS = {
  letter: { name: "US Letter", size: "8.5in 11in", width: 816, height: 1055 },
  a4: { name: "A4", size: "210mm 297mm", width: 793, height: 1121 },
} satisfies Record<string, Paper>;

export const COLUMN = 348; // px; the same on both papers, so a question has the same height on both
export const EDGE = 24; // px above and below a sheet; many printers cannot print closer to the edge
export const LINE = 26; // px from one line for writing to the next, as in a school notebook

/** One question, heading or note, as it was measured in a column. */
export interface Block {
  height: number;
  leads: boolean; // a heading or a note: it must not stand alone at the end of a column
  grows: boolean; // a longer text: it gets more lines when there is room left
}
interface Column {
  blocks: number[]; // which ones, counted from 0
  lines: number; // more lines for every text that grows
  zoom: number; // less than 1 only when a single question is higher than the page
}
export interface Plan {
  perPage: 1 | 2 | 4;
  parts: Column[][]; // the pages of one sheet; more than one only when a sheet needs more than a whole page
}

const LAYOUTS = [
  { perPage: 4, columns: 1, rows: 2 },
  { perPage: 2, columns: 2, rows: 2 },
  { perPage: 1, columns: 2, rows: 1 },
] as const;

/** How high the top of a sheet is, over one column and over two. */
export interface HeadHeight {
  narrow: number;
  wide: number;
}

/** As many sheets on a page as fit. The letters never get smaller for it. */
export function planOf(blocks: Block[], head: HeadHeight, paper: Paper): Plan {
  const plans = LAYOUTS.map(layout => planFor(layout, blocks, head, paper));
  const fits = ({ parts }: Plan) => parts.length === 1 && parts[0]!.every(column => column.zoom === 1);
  return plans.find(fits) ?? plans.at(-1)!;
}

function planFor({ perPage, columns, rows }: (typeof LAYOUTS)[number], blocks: Block[], head: HeadHeight, paper: Paper): Plan {
  const room = paper.height / rows - 2 * EDGE - (columns === 1 ? head.narrow : head.wide);
  const all = fillEvenly(blocks, room, columns).map(those => columnOf(those, blocks, room));
  const pages = Math.ceil(all.length / columns);
  return { perPage, parts: Array.from({ length: pages }, (_, page) => all.slice(page * columns, (page + 1) * columns)) };
}

/** Every column gets about the same, so that there is room for writing in all of them. It never takes more pages than needed. */
function fillEvenly(blocks: Block[], room: number, columns: number): number[][] {
  const needs = blocks.map((_, n) => needed(blocks, n, room)), least = Math.max(LINE, ...needs);
  let best = fill(blocks, needs, room);
  const most = Math.ceil(best.length / columns) * columns;
  for (let less = room - LINE; less >= least; less -= LINE) {
    const next = fill(blocks, needs, less);
    if (next.length > most) break;
    best = next;
  }
  return best;
}

/** Puts the blocks into columns from top to bottom. */
function fill(blocks: Block[], needs: number[], room: number): number[][] {
  const columns: number[][] = [];
  let left = 0;
  blocks.forEach((block, n) => {
    if (!columns.length || needs[n]! > left) {
      columns.push([]);
      left = room;
    }
    columns.at(-1)!.push(n);
    left -= block.height;
  });
  return columns;
}

/** The room a block needs. A heading needs room for the question below it as well, unless that is more than there ever is. */
function needed(blocks: Block[], first: number, room: number): number {
  let last = first;
  while (blocks[last]!.leads && last < blocks.length - 1) last++;
  const together = heightOf(blocks.slice(first, last + 1));
  return together <= room ? together : blocks[first]!.height;
}

function columnOf(those: number[], blocks: Block[], room: number): Column {
  const used = heightOf(those.map(n => blocks[n]!)), growing = those.filter(n => blocks[n]!.grows).length;
  const lines = growing ? Math.floor((room - used) / LINE / growing) : 0;
  return { blocks: those, lines: Math.max(0, lines), zoom: Math.min(1, room / used) };
}

const heightOf = (blocks: Block[]) => blocks.reduce((sum, block) => sum + block.height, 0);
