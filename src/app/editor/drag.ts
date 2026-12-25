// Dragging an item to another place, with the mouse or with a finger. While it moves, the others make room for it. That is only style:
// nothing is taken out of the page under the finger, and nothing has changed before the item is dropped.
import { nextTick } from "vue";
import { GAP } from "../form/grid.ts";

const SLACK = 8; // px the pointer moves until it is a drag and no tap
const EDGE = 60; // px from the upper and the lower end of the canvas, where it begins to scroll
const SPEED = 0.2; // px in each frame, for every px beyond that
const SLIDE = 160; // ms in which the others make room

/* ---------- where it goes ---------- */

interface Size {
  width: number;
  height: number;
}
/** Puts items into rows, the way the grid of a page does it. */
function rowsOf(sizes: Size[], room: number) {
  const slots: { left: number; top: number }[] = [];
  let left = 0, top = 0, high = 0; // of the row that is being filled
  for (const { width, height } of sizes) {
    if (left && left + width > room + 2) [left, top, high] = [0, top + high + GAP, 0]; // rounded widths can be 1 px too much
    slots.push({ left, top });
    left += width + GAP;
    high = Math.max(high, height);
  }
  return { slots, bottom: top + high };
}
/**
 * The number in the list at which an item stands nearest to where it floats now. sizes: of all items in their order, from: its own number.
 * The right row counts more than the right side, and of two equal places the one that leaves no holes is better.
 */
export function placeAt(sizes: Size[], from: number, { left, top }: { left: number; top: number }, room: number): number {
  const others = sizes.toSpliced(from, 1), costs = sizes.map((_, n) => {
    const { slots, bottom } = rowsOf(others.toSpliced(n, 0, sizes[from]!), room), slot = slots[n]!;
    return Math.abs(slot.top - top) * 4 + Math.abs(slot.left - left) + bottom / 100;
  });
  return costs.indexOf(Math.min(...costs));
}

/* ---------- moving it ---------- */

/** Call it when the pointer goes down on an item. drop gets the id of the item that stands before it then, or null when it is the first. */
export function drag(start: PointerEvent, cell: HTMLElement, canvas: HTMLElement, drop: (after: string | null) => void): void {
  if (start.button !== 0) return;
  const grid = cell.parentElement!, all = [...grid.children] as HTMLElement[], from = all.indexOf(cell), others = all.toSpliced(from, 1);
  const sizes = all.map(({ offsetWidth: width, offsetHeight: height }) => ({ width, height }));
  const corner = { left: all[0]!.offsetLeft, top: all[0]!.offsetTop }; // of the grid
  const listening = new AbortController(), { signal } = listening;
  let pointer = start, frame = 0, isMoving = false;
  let cells = all; // in the order in which they stand now
  let left = 0, top = 0; // where the item floats now

  /** offsetLeft and offsetTop are measured from here. They know nothing of an item that still slides. */
  const base = () => cell.offsetParent!.getBoundingClientRect();
  const grip = { x: start.clientX - base().left - cell.offsetLeft, y: start.clientY - base().top - cell.offsetTop }; // where it is held

  /** Runs in every frame, because at the end of the canvas the page moves on under a pointer that rests. */
  function step(): void {
    if (!cell.isConnected) return end(false); // somebody else has taken it off
    const { top: upper, bottom: lower } = canvas.getBoundingClientRect(), { clientX: x, clientY: y } = pointer;
    const beyond = Math.min(0, y - upper - EDGE) + Math.max(0, y - lower + EDGE);
    canvas.scrollTop += Math.max(-EDGE, Math.min(EDGE, beyond)) * SPEED;
    left = x - base().left - grip.x;
    top = y - base().top - grip.y;
    const n = placeAt(sizes, from, { left: left - corner.left, top: top - corner.top }, grid.clientWidth);
    if (n !== cells.indexOf(cell)) makeRoom(n);
    cell.style.translate = left - cell.offsetLeft + "px " + (top - cell.offsetTop) + "px";
    frame = requestAnimationFrame(step);
  }
  function makeRoom(n: number): void {
    const before = others.map(one => [one.offsetLeft, one.offsetTop] as const);
    cells = others.toSpliced(n, 0, cell);
    cells.forEach((one, n) => { one.style.order = String(n); });
    others.forEach((one, n) => slide(one, ...before[n]!));
  }
  /** From there to the place where it stands now. */
  function slide(one: HTMLElement, left: number, top: number): void {
    const from = left - one.offsetLeft + "px " + (top - one.offsetTop) + "px";
    one.animate([{ translate: from }, { translate: "0px 0px" }], { duration: SLIDE, easing: "ease-out" });
  }

  /** All the style goes at once, and the change puts everything into the same places before anybody can see the difference. */
  function end(isDropped: boolean): void {
    listening.abort();
    cancelAnimationFrame(frame);
    if (!isMoving) return; // it was a tap
    ignoreClick();
    for (const one of all) one.style.order = "";
    cell.style.translate = "";
    delete cell.dataset.dragged;
    if (isDropped) drop(cells[cells.indexOf(cell) - 1]?.dataset.question ?? null);
    void nextTick(() => slide(cell, left, top));
  }

  const listen = (type: "pointermove" | "pointerup" | "pointercancel", work: (event: PointerEvent) => void) =>
    addEventListener(type, event => { if (event.pointerId === start.pointerId) work(event); }, { signal });
  listen("pointermove", event => {
    pointer = event;
    if (isMoving || Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < SLACK) return;
    isMoving = true;
    cell.dataset.dragged = "";
    step();
  });
  listen("pointerup", () => end(true));
  listen("pointercancel", () => end(false));
  addEventListener("keydown", event => {
    if (event.key !== "Escape" || !isMoving) return;
    event.stopPropagation(); // it ends only the drag and does not close the panel
    end(false);
  }, { signal, capture: true });
}

/** The browser sends a click after a mouse was let go, to whatever lies under it then. */
function ignoreClick(): void {
  const over = new AbortController();
  addEventListener("click", event => event.stopPropagation(), { signal: over.signal, capture: true });
  setTimeout(() => over.abort());
}
