// What happens when a finger, a glove, a mouse, a key or a screen reader presses a button of a form.
import type { Answer, Item } from "../shared/types.ts";

/* ---------- counting ---------- */

/** The count in an answer. A damaged report can hold anything here, and nobody can add one to a word. */
export const countIn = (answer: Answer | undefined): number | null => (typeof answer === "number" ? answer : null);

/** The next count. It never goes below 0 or above the highest value, and one more never makes it smaller. */
export function step(item: Item, count: number | null, by: number): number {
  const now = Math.floor(count ?? 0), most = Math.max(now, item.set.max ?? Infinity);
  return Math.min(most, Math.max(0, now + by));
}

/** Keys and some screen readers click without a finger or a mouse. Only such a click has the detail 0. */
const byKey = (act: () => void) => (event: MouseEvent) => {
  if (event.detail === 0) act();
};

/**
 * Listeners for a big button. It counts when the finger goes down: a click comes only when the finger goes up again,
 * and not at all when it slid a little, so fast taps would be lost.
 */
export const onTouch = (act: () => void) => ({
  pointerdown(event: PointerEvent) {
    if (event.button === 0) act();
  },
  click: byKey(act),
});

/** The button that was pressed last, until that press has counted. It stands out here, because the listeners are new after every count. */
let pressed: EventTarget | null = null;

/**
 * Listeners for a button on a page that scrolls. It counts when the finger goes up, because until then the finger may only
 * want to scroll. In that case the browser sends a pointercancel and no pointerup.
 * Other screen readers and voice control press like a mouse that is not there, and nothing can be captured. Then the click counts.
 */
export const onLift = (act: () => void) => ({
  pointerdown(event: PointerEvent) {
    pressed = event.currentTarget;
    if (event.button === 0) (event.currentTarget as Element).setPointerCapture(event.pointerId);
  },
  pointerup(event: PointerEvent) {
    // Without this check a mouse that went down somewhere else would count too.
    if (!(event.currentTarget as Element).hasPointerCapture(event.pointerId)) return;
    pressed = null;
    act();
  },
  click(event: MouseEvent) {
    if (event.detail === 0 || event.currentTarget === pressed) act();
    pressed = null;
  },
});

/* ---------- one press is one press ---------- */

/** For a listener on or around buttons: Enter clicks again and again while it is held down. */
export function ignoreHeldKey(event: KeyboardEvent) {
  if (event.repeat && event.target instanceof HTMLButtonElement) event.preventDefault();
}

const ECHO = 400; // ms
const latest: Record<string, { button: Element; at: number }> = {}; // the last press of an answer, by the type of its event

/**
 * For a listener around answers, before the event reaches them. With gloves one tap easily becomes two, and the second one
 * would take the answer away again. Buttons that count are left alone, because there every tap is meant.
 */
export function ignoreEcho(event: Event) {
  const button = (event.target as Element).closest("[aria-pressed], [role=switch]"), before = latest[event.type];
  if (!button) return;
  if (before?.button === button && event.timeStamp - before.at < ECHO) event.stopPropagation();
  else latest[event.type] = { button, at: event.timeStamp };
}
