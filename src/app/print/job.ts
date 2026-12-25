// From the live form and what somebody chose to the pages that are printed.
import { kindOf, settingsOf } from "../../shared/form.ts";
import { count } from "../../shared/text.ts";
import type { EventInfo, FormDoc, Item, Version } from "../../shared/types.ts";
import { PAPERS, planOf, type Block, type HeadHeight, type Paper, type Plan } from "./paper.ts";
import { BLANK, pagesOf, stacksOf, type Page, type Wish } from "./stack.ts";

/* ---------- the questions ---------- */

/** The names of the pages become headings, so whoever types a sheet into the app finds the place. The name of the form is on top anyway. */
export const itemsOnPaper = (doc: FormDoc): Item[] => doc.pages.flatMap(({ id, title, items }) => {
  const heading: Item = { id, type: "heading", label: title, width: "full", set: {} };
  const complete = items.map(item => ({ ...item, set: settingsOf(item) }));
  return [...(doc.pages.length > 1 && title !== doc.title ? [heading] : []), ...complete];
});

export const isLongText = (item: Item): boolean => kindOf(item) === "text" && item.set.lines;

const blockOf = (item: Item, height: number): Block => ({ height, leads: kindOf(item) === null, grows: isLongText(item) });

/* ---------- the pages ---------- */

export interface Choice extends Wish {
  size: keyof typeof PAPERS;
  isFilled: boolean; // match, team and seat are printed already
  forCutting: boolean; // see pagesOf() in stack.ts
}
export const FIRST_CHOICE: Choice = { size: "letter", isFilled: false, seat: null, from: null, to: null, forCutting: false };

/** As they were measured on this device, in px. */
export interface Heights {
  items: number[];
  blank: HeadHeight;
  filled: HeadHeight;
}

export interface Job {
  form: Version<FormDoc>;
  items: Item[];
  paper: Paper;
  plan: Plan;
  isFilled: boolean;
  sheets: number;
  pages: Page[];
}

export function jobOf(form: Version<FormDoc>, heights: Heights, event: EventInfo | null, choice: Choice): Job {
  const items = itemsOnPaper(form.doc), paper = PAPERS[choice.size];
  const isFilled = choice.isFilled && isKnown(form.doc, event);
  const blocks = items.map((item, n) => blockOf(item, heights.items[n]!));
  const plan = planOf(blocks, isFilled ? heights.filled : heights.blank, paper);

  const onePage = Array.from({ length: plan.perPage }, () => BLANK); // the print window asks for the number of copies
  const stacks = isFilled ? stacksOf(form.doc.about, event!, choice) : [onePage];
  const pages = pagesOf(stacks, { perPage: plan.perPage, parts: plan.parts.length }, isFilled && choice.forCutting);
  return { form, items, paper, plan, isFilled, sheets: stacks.flat().length, pages };
}

/** Whether this phone has the teams or the matches with which the sheets are filled in. */
export const isKnown = ({ about }: FormDoc, event: EventInfo | null): boolean => !!(about === "team" ? event?.teams : event?.matches)?.length;

/** "162 sheets on 42 pages, 4 on each page." */
export function inWords({ sheets, pages, plan, isFilled }: Job): string {
  const all = count(sheets, isFilled ? "sheet" : "blank sheet") + " on " + count(pages.length, "page");
  if (plan.perPage > 1 && pages.length > 1) return all + ", " + plan.perPage + " on each page.";
  if (plan.parts.length > 1 && sheets > 1) return all + ", " + plan.parts.length + " for each sheet.";
  return all + ".";
}
