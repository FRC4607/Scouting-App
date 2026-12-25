// What comes out of the printer: is anything cut, printed over something else or too close to an edge? And how many pages are in a PDF?
import { inflateSync } from "node:zlib";
import type { Page } from "playwright-core";
import type { Fault } from "../measure.ts";
import { settled } from "./press.ts";

/* ---------- the pages, as the printer gets them ---------- */

/** Everything that is wrong on any page, with the words where it is. */
export async function faultsOnPaper(page: Page): Promise<Fault[]> {
  await page.emulateMedia({ media: "print" });
  await settled(page); // the worst case: everything is laid out for paper already when the pages are made
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await settled(page);
  try {
    return await page.evaluate(faultsOnPages);
  } finally {
    await page.emulateMedia({ media: null });
    await settled(page);
  }
}

/** Give it to page.evaluate. It has to stand on its own, because Chrome only gets the text of this one function. */
function faultsOnPages(): Fault[] {
  const MARGIN = 23; // px on every side of a sheet, about 6 mm; printers cannot print closer to the edge of the paper
  interface Box { left: number; right: number; top: number; bottom: number }
  interface Part extends Box { element: Element; words: string }
  const faults: Fault[] = [];
  const add = (what: string, { words, element }: Part) => faults.push({ what, where: element.className + ' "' + words.slice(0, 40) + '"' });
  const isInside = (a: Box, b: Box, room = 0) =>
    a.left >= b.left + room - 0.6 && a.right <= b.right - room + 0.6 && a.top >= b.top + room - 0.6 && a.bottom <= b.bottom - room + 0.6;
  const isOver = (a: Box, b: Box) => a.left < b.right - 0.6 && a.right > b.left + 0.6 && a.top < b.bottom - 0.6 && a.bottom > b.top + 0.6;

  /** Every line of letters, without the empty space above and below them. */
  function linesIn(sheet: Element): Part[] {
    const lines: Part[] = [], texts = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const element = texts.currentNode.parentElement!, words = texts.currentNode.textContent!.trim(), range = document.createRange();
      if (!words) continue;
      range.selectNodeContents(texts.currentNode);
      const cut = element.closest(".name")?.getBoundingClientRect().right ?? Infinity; // a long name ends in three dots
      for (const { left, right, top, bottom, height } of range.getClientRects())
        lines.push({ element, words, left, right: Math.min(right, cut), top: top + height * 0.2, bottom: bottom - height * 0.15 });
    }
    return lines;
  }
  const drawnIn = (sheet: Element): Part[] => [...sheet.querySelectorAll("i, .tick, .seat")].map(element => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return { element, words: element.textContent!, left, right, top, bottom };
  });

  for (const paper of document.querySelectorAll(".papers > .paper"))
    for (const sheet of paper.querySelectorAll(".sheet")) {
      const frame = sheet.getBoundingClientRect(), lines = linesIn(sheet), drawn = drawnIn(sheet);
      for (const part of [...lines, ...drawn]) if (!isInside(part, frame, MARGIN)) add("is cut or too close to the edge", part);
      lines.forEach((line, n) => {
        const other = lines.slice(n + 1).find(one => one.element !== line.element && isOver(line, one));
        if (other) add('is printed over "' + other.words.slice(0, 40) + '"', line);
        const box = drawn.find(one => !one.element.contains(line.element) && isOver(line, one));
        if (box) add("lies over a " + box.element.className, line);
      });
      drawn.forEach((box, n) => {
        const other = drawn.slice(n + 1).find(one => !box.element.contains(one.element) && isOver(box, one));
        if (other) add("lies over a " + other.element.className, box);
      });
    }
  return faults;
}

/* ---------- a PDF ---------- */

/** The one Chrome makes when somebody prints from its menu, with the lines Chrome likes to add at the top and the bottom still switched on. */
export async function printed(page: Page): Promise<Uint8Array> {
  const chrome = await page.context().newCDPSession(page);
  const { data } = await chrome.send("Page.printToPDF", { preferCSSPageSize: true, displayHeaderFooter: true });
  return Buffer.from(data, "base64");
}

interface PdfPage {
  width: number; // in inches
  height: number;
  first: number; // inches from the upper edge to the first line of letters
}

// Chrome writes the list of pages as plain text, and what stands on them is only compressed.
const PAGE = /\/Type \/Page\b[^]*?\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\][^]*?\/Contents (\d+) 0 R/g;

export function pagesIn(pdf: Uint8Array): PdfPage[] {
  const file = Buffer.from(pdf), text = file.toString("latin1");
  return [...text.matchAll(PAGE)].map(([, width, height, id]) => {
    const drawing = new RegExp("\\n" + id + " 0 obj\\s*<<[^]*?/Length (\\d+)[^]*?>>\\s*stream\\r?\\n").exec(text)!;
    const begins = drawing.index + drawing[0].length, packed = file.subarray(begins, begins + Number(drawing[1]));
    const highest = Math.max(...linesIn(inflateSync(packed).toString("latin1")));
    return { width: Number(width) / 72, height: Number(height) / 72, first: (Number(height) - highest) / 72 };
  });
}

/** How high every piece of text stands, in points from the lower edge. "cm" moves everything after it, and "q" and "Q" remember and go back. */
function linesIn(drawing: string): number[] {
  const lines: number[] = [], before: { scale: number; shift: number }[] = [];
  let now = { scale: 1, shift: 0 };
  for (const [, numbers, order] of drawing.matchAll(/((?:-?[\d.]+ ){6})?\b(q|Q|cm|Tm)\b/g)) {
    const [scale = 1, , shift = 0] = (numbers ?? "").split(" ").map(Number).slice(3); // how much higher, and how far up
    if (order === "q") before.push(now);
    else if (order === "Q") now = before.pop()!;
    else if (order === "cm") now = { scale: now.scale * scale, shift: now.shift + now.scale * shift };
    else lines.push(now.shift + now.scale * shift);
  }
  return lines;
}
