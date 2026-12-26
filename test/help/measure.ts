// Measures a page in Chrome: is everything big enough, readable, inside the screen and not in the way of anything else?
import type { Page } from "playwright-core";

export interface Fault {
  what: string;
  where: string;
}
/** Everything that is wrong with what this page shows now. */
export const faultsOn = async (page: Page): Promise<Fault[]> => [...(await page.evaluate(faultsOnPage)), ...(await page.evaluate(overlapsOnPage))];

/** Another size of the screen, or of the letters for people who set them larger. Waits until the page is laid out again. */
export async function resize(page: Page, width: number, height: number, letters = "100%"): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(async size => {
    document.documentElement.style.fontSize = size;
    for (let n = 0; n < 3; n++) await new Promise(requestAnimationFrame); // it is measured, laid out and drawn
  }, letters);
}

// Both functions below run in the page. Each has to stand on its own, because Chrome only gets the text of that one function.

/** Sizes, colors and edges. */
function faultsOnPage(): Fault[] {
  const faults: Fault[] = [];
  const nameOf = (element: Element) => {
    const kind = element.tagName.toLowerCase(), look = element.getAttribute("class") ?? "", words = element.textContent!.trim().slice(0, 40);
    return kind + (look && "." + look.split(" ").join(".")) + ' "' + words + '"';
  };
  const add = (what: string, element: Element) => faults.push({ what, where: nameOf(element) });
  const visible = (element: Element) => element.checkVisibility({ visibilityProperty: true }) && !element.closest(".hidden-text, .icon");
  /** Buttons that are off may be pale. A form that is only read may not. */
  const isOff = (element: Element) =>
    !!element.closest('[aria-disabled="true"]') || (!!element.closest("button:disabled") && !element.closest("fieldset:disabled"));

  /* ---------- colors ---------- */

  type Color = [red: number, green: number, blue: number, alpha: number];
  const read = (text: string): Color => {
    const [red, green, blue, alpha = 1] = text.match(/[\d.]+/g)!.map(Number), most = text.startsWith("color(") ? 255 : 1; // a mixed color counts from 0 to 1
    return [red! * most, green! * most, blue! * most, alpha];
  };
  const over = (top: Color, below: Color): Color => {
    const mix = (n: 0 | 1 | 2) => top[n] * top[3] + below[n] * (1 - top[3]);
    return [mix(0), mix(1), mix(2), 1];
  };
  const brightness = (color: Color) => {
    const [red, green, blue] = [color[0], color[1], color[2]].map(part => {
      const share = part / 255;
      return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const groundOf = (element: Element | null): Color =>
    element ? over(read(getComputedStyle(element).backgroundColor), groundOf(element.parentElement)) : [255, 255, 255, 1];
  const contrastOf = (text: string, element: Element, ground: Color) => {
    const color = read(text);
    let opacity = 1;
    for (let at: Element | null = element; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
    const [a, b] = [brightness(over([color[0], color[1], color[2], color[3] * opacity], ground)) + 0.05, brightness(ground) + 0.05];
    return Math.max(a, b) / Math.min(a, b);
  };
  const checkContrast = (words: string, element: Element) => {
    const contrast = contrastOf(words, element, groundOf(element));
    if (contrast < 4.5) add("contrast " + contrast.toFixed(2), element);
  };
  /** Lines need less than letters. The frame of a box and that of the keyboard lie on what is around them. */
  const checkLine = (what: string, color: string, element: Element) => {
    const contrast = contrastOf(color, element, groundOf(element.parentElement));
    if (contrast < 3) add(what + " of contrast " + contrast.toFixed(2), element);
  };

  /* ---------- words ---------- */

  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const element = words.currentNode.parentElement!;
    if (!words.currentNode.textContent!.trim() || !visible(element)) continue;
    if (parseFloat(getComputedStyle(element).fontSize) < 13) add("text smaller than 13 px", element);
    if (!isOff(element)) checkContrast(getComputedStyle(element).color, element);
  }
  for (const box of document.querySelectorAll<HTMLInputElement>("input:not([type=file]), textarea, select")) {
    if (!visible(box)) continue;
    if (parseFloat(getComputedStyle(box).fontSize) < 16) add("input smaller than 16 px", box);
    checkContrast(getComputedStyle(box).color, box);
    if (box.placeholder) checkContrast(getComputedStyle(box, "::placeholder").color, box);
  }
  for (const box of document.querySelectorAll(".field")) if (visible(box)) checkLine("frame", getComputedStyle(box).borderTopColor, box);
  const focused = document.querySelector(":focus-visible");
  if (focused && getComputedStyle(focused).outlineStyle !== "none") checkLine("keyboard frame", getComputedStyle(focused).outlineColor, focused);

  /* ---------- places to press ---------- */

  for (const target of document.querySelectorAll("button, a, input:not([type=file]), textarea, select, summary, label:has(input)")) {
    const { width, height } = target.getBoundingClientRect();
    if (visible(target) && (width < 43.9 || height < 43.9)) add("target of " + width.toFixed(1) + " by " + height.toFixed(1) + " px", target);
  }

  /* ---------- edges ---------- */

  const wide = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > wide) add("scrolls sideways", document.documentElement);
  const mayBeCut = ".name, .label, .big-key-label, .sideways"; // these end in three dots, or scroll sideways by themselves
  for (const element of document.querySelectorAll<HTMLElement>("body *")) {
    if (!visible(element) || element.closest("svg")) continue;
    const { left, right } = element.getBoundingClientRect();
    if ((left < -0.5 || right > wide + 0.5) && !element.closest(mayBeCut)) add("sticks out of the screen", element);
    const cut = getComputedStyle(element).overflowX !== "visible" && element.scrollWidth > element.clientWidth + 1;
    if (cut && !element.matches(mayBeCut)) add("is cut off sideways", element);
  }
  return faults;
}

/** Words that are hard to read: printed over other words, covered by a button, cut in half, broken or pushed out of sight. */
function overlapsOnPage(): Fault[] {
  interface Line {
    element: Element;
    left: number;
    right: number;
    top: number; // of the letters; the line itself is much higher
    bottom: number;
  }
  const faults: Fault[] = [];
  const wordsOf = (element: Element) => element.textContent!.trim().slice(0, 40);
  const add = (what: string, { element }: { element: Element }) =>
    faults.push({ what, where: element.tagName.toLowerCase() + "." + element.className + ' "' + wordsOf(element) + '"' });
  const visible = (element: Element) => element.checkVisibility({ visibilityProperty: true }) && !element.closest(".hidden-text, .icon");

  const lines: Line[] = [], inSight: Line[] = [];
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (texts.nextNode()) {
    const text = texts.currentNode, element = text.parentElement!;
    if (!text.textContent!.trim() || !visible(element)) continue;
    range.selectNodeContents(text);
    const boxes = [...range.getClientRects()];
    for (const { left, right, top, bottom, height } of boxes) lines.push({ element, left, right, top: top + height * 0.3, bottom: bottom - height * 0.25 });
    if (boxes.length === 1) continue;
    for (const { 0: word, index } of text.textContent!.matchAll(/[\p{L}\d]+/gu)) {
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      const parts = [...range.getClientRects()].filter(part => part.width > 1);
      const isBroken = parts.length > 1 && parts.at(-1)!.top > parts[0]!.bottom - 4;
      // A word that is longer than its place may be broken. A short one like Remove never has to be.
      if (isBroken && parts.reduce((sum, part) => sum + part.width, 0) < 70) add("is broken: " + word, { element });
    }
  }

  /** What the elements around a line leave of it. What only has to be scrolled to is not cut. */
  function cut({ element, left, right, top, bottom }: Line): Line {
    for (let at: Element | null = element; at; at = at.parentElement) {
      if (!["hidden", "clip"].includes(getComputedStyle(at).overflowY)) continue;
      const box = at.getBoundingClientRect();
      [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
      [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
    }
    return { element, left, right, top, bottom };
  }
  for (const line of lines) {
    const rest = cut(line), share = (rest.bottom - rest.top) / (line.bottom - line.top);
    if (rest.right <= rest.left || share < 0.1) continue;
    if (share < 0.9) add("is cut in half", line);
    inSight.push(rest);
  }
  for (const line of lines) if (!inSight.some(other => other.element === line.element)) add("is out of sight", line);

  const isClear = (element: Element) => getComputedStyle(element).backgroundColor === "rgba(0, 0, 0, 0)"; // what lies below it can be read
  // What scrolls lies under the header and the buttons at the bottom, so only things that move together are compared. The same holds for the
  // titles and the first column of a table, which stay in sight while all others go by below them. And a long table scrolls by itself: the lines
  // that are out of its sight lie below whatever comes after it.
  const isOnTop = (element: Element) => getComputedStyle(element).position === "sticky" && !isClear(element);
  const layers = new Map<Element, Element | null>();
  function layerOf(element: Element): Element | null {
    if (!layers.has(element)) {
      const isLayer = element.matches(".screen-body, .sideways") || isOnTop(element);
      layers.set(element, isLayer ? element : element.parentElement && layerOf(element.parentElement));
    }
    return layers.get(element)!;
  }
  const isOver = (a: Line, b: { left: number; right: number; top: number; bottom: number }) =>
    a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
  const buttons = [...document.querySelectorAll("button, label:has(input)")]
    .filter(button => visible(button) && !isClear(button) && !button.closest("[inert]")); // what lies below the handles of the editor covers nothing
  inSight.forEach((line, n) => {
    const others = inSight.slice(n + 1).filter(other => other.element !== line.element && layerOf(other.element) === layerOf(line.element));
    const over = others.find(other => isOver(line, other));
    if (over) add('is printed over "' + wordsOf(over.element) + '"', line);
    const near = buttons.filter(button => !button.contains(line.element) && layerOf(button) === layerOf(line.element));
    const button = near.find(one => isOver(line, one.getBoundingClientRect()));
    if (button) add("is covered by the button " + (button.getAttribute("aria-label") ?? wordsOf(button)), line);
  });
  return faults;
}
